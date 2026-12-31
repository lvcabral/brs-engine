import http from "node:http";
import { execFileSync } from "node:child_process";
import { XMLHttpRequest } from "../../src/core/polyfill/XMLHttpRequest.ts";
const { pollUntil } = require("../testUtils/pollUntil");
const { reserveFreePort } = require("../cli/cli-test-utils");

vi.mock("node:child_process", async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, execFileSync: vi.fn(actual.execFileSync) };
});

// The Node XMLHttpRequest polyfill parses request URLs with the WHATWG URL API: `url.parse()` is
// deprecated (DEP0169), and on Node 24 its warning, printed from the background worker, hung the
// CLI. Node 22 only reports it with --pending-deprecation, so this asserts on Node 24 (CI).
describe("XMLHttpRequest polyfill", () => {
    let server;
    let port;
    // A second server on another port: another origin
    let other;
    let otherPort;
    const warnings = [];
    const onWarning = (warning) => warnings.push(warning.code ?? warning.name);

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            if (req.url === "/cookies") {
                res.writeHead(200, { "Content-Type": "text/plain", "Set-Cookie": ["a=1; Path=/", "b=2; HttpOnly"] });
                res.end(req.headers.cookie ?? "");
            } else if (req.url === "/redirect") {
                res.writeHead(302, { Location: "/text?x=1" });
                res.end();
            } else if (req.url === "/same-origin") {
                res.writeHead(302, { Location: "/credentials" });
                res.end();
            } else if (req.url === "/other-origin") {
                res.writeHead(302, { Location: `http://127.0.0.1:${otherPort}/credentials` });
                res.end();
            } else if (req.url === "/other-origin-twice") {
                res.writeHead(302, { Location: `http://127.0.0.1:${otherPort}/again` });
                res.end();
            } else if (req.url === "/credentials") {
                res.writeHead(200, { "Content-Type": "text/plain" });
                res.end(credentials(req));
            } else {
                res.writeHead(200, { "Content-Type": "text/plain" });
                res.end(`${req.headers.host} ${req.url}`);
            }
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
        other = http.createServer((req, res) => {
            if (req.url === "/again") {
                res.writeHead(302, { Location: "/credentials" });
                res.end();
            } else {
                res.writeHead(200, { "Content-Type": "text/plain" });
                res.end(credentials(req));
            }
        });
        await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
        otherPort = other.address().port;
        process.on("warning", onWarning);
    });

    afterAll(async () => {
        process.off("warning", onWarning);
        for (const each of [server, other]) {
            each.closeAllConnections();
            await new Promise((resolve) => each.close(resolve));
        }
    });

    function credentials(req) {
        const h = req.headers;
        return [
            `cookie=${h.cookie ?? "none"}`,
            `auth=${h.authorization ?? "none"}`,
            `proxy=${h["proxy-authorization"] ?? "none"}`,
            `custom=${h["x-custom"] ?? "none"}`,
        ].join(" ");
    }

    const sensitive = {
        Cookie: "sid=one",
        Authorization: "Bearer two",
        "Proxy-Authorization": "Bearer three",
        "X-Custom": "kept",
    };

    async function get(url, headers = {}) {
        const xhr = new XMLHttpRequest();
        let done = false;
        xhr.addEventListener("loadend", () => {
            done = true;
        });
        xhr.open("GET", url, true);
        for (const [name, value] of Object.entries(headers)) {
            xhr.setRequestHeader(name, value);
        }
        xhr.send();
        expect(await pollUntil(() => done)).toBe(true);
        return xhr;
    }

    it("requests a URL's host, port, path and query", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/text?a=b`);
        expect(xhr.status).toBe(200);
        expect(xhr.responseText).toBe(`127.0.0.1:${port} /text?a=b`);
    });

    it("follows a redirect", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/redirect`);
        expect(xhr.responseText).toBe(`127.0.0.1:${port} /text?x=1`);
    });

    // A Roku app keeps a session by reading Set-Cookie (roUrlEvent.GetResponseHeadersArray) and
    // sending it back with ifHttpAgent.AddHeader("Cookie", ...), which a device sends as is.
    it("sends a Cookie header the app sets", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/cookies`, { Cookie: "session=xyz" });
        expect(xhr.responseText).toBe("session=xyz");
    });

    it("returns every Set-Cookie header, one line each", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/cookies`);
        const lines = xhr.getAllResponseHeaders().split("\r\n");
        expect(lines).toContain("set-cookie: a=1; Path=/");
        expect(lines).toContain("set-cookie: b=2; HttpOnly");
    });

    it("keeps credentials on a redirect to the same origin", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/same-origin`, sensitive);
        expect(xhr.responseText).toBe("cookie=sid=one auth=Bearer two proxy=Bearer three custom=kept");
    });

    it("drops credentials on a redirect to another origin", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/other-origin`, sensitive);
        expect(xhr.responseText).toBe("cookie=none auth=none proxy=none custom=kept");
    });

    it("keeps credentials dropped on later redirects within the new origin", async () => {
        const xhr = await get(`http://127.0.0.1:${port}/other-origin-twice`, { cookie: "sid=one" });
        expect(xhr.responseText).toBe("cookie=none auth=none proxy=none custom=none");
    });

    it("keeps a synchronous request's URL, headers and body off the child process command line", async () => {
        // A closed port: the child fails fast, and no server runs in this (blocked) process
        const closedPort = await reserveFreePort();
        execFileSync.mockClear();

        const xhr = new XMLHttpRequest();
        xhr.open("POST", `http://127.0.0.1:${closedPort}/login?token=in-query`, false, "user", "in-password");
        xhr.setRequestHeader("Cookie", "sid=in-cookie");
        xhr.send("field=in-body");

        expect(xhr.status).toBe(503);
        expect(xhr.statusText).toBe("ECONNREFUSED");
        expect(execFileSync).toHaveBeenCalledTimes(1);
        const [, argv, { input }] = execFileSync.mock.calls[0];
        const basic = Buffer.from("user:in-password").toString("base64");
        const body = Buffer.from("field=in-body").toString("base64");
        for (const value of ["in-query", "in-cookie", "in-body", basic, body]) {
            expect(argv.join(" ")).not.toContain(value);
        }
        // They go on the child's stdin instead
        for (const value of ["in-query", "in-cookie", basic, body]) {
            expect(input).toContain(value);
        }
    });

    it("rejects an unsupported protocol", () => {
        const xhr = new XMLHttpRequest();
        xhr.open("GET", "ftp://127.0.0.1/file", true);
        expect(() => xhr.send()).toThrow("Protocol not supported.");
    });

    it("emits no url.parse() deprecation warning", async () => {
        await new Promise((resolve) => setImmediate(resolve));
        expect(warnings).not.toContain("DEP0169");
    });
});
