import http from "node:http";
import { XMLHttpRequest } from "../../src/core/polyfill/XMLHttpRequest.ts";
const { pollUntil } = require("../testUtils/pollUntil");

// The Node XMLHttpRequest polyfill parses request URLs with the WHATWG URL API: `url.parse()` is
// deprecated (DEP0169), and on Node 24 its warning, printed from the background worker, hung the
// CLI. Node 22 only reports it with --pending-deprecation, so this asserts on Node 24 (CI).
describe("XMLHttpRequest polyfill", () => {
    let server;
    let port;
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
            } else {
                res.writeHead(200, { "Content-Type": "text/plain" });
                res.end(`${req.headers.host} ${req.url}`);
            }
        });
        await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
        port = server.address().port;
        process.on("warning", onWarning);
    });

    afterAll(async () => {
        process.off("warning", onWarning);
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    });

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
