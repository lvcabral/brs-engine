const fs = require("fs");
const path = require("path");
const Module = require("module");
const ts = require("typescript");
const chalk = require("chalk");

function loadColorize() {
    const filePath = path.join(__dirname, "../../src/cli/colorize.ts");
    const source = fs.readFileSync(filePath, "utf8");
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2021,
            esModuleInterop: true,
        },
        fileName: filePath,
    });
    const moduleExports = { exports: {} };
    const compiled = new Function("exports", "require", "module", "__filename", "__dirname", outputText);
    compiled(moduleExports.exports, Module.createRequire(filePath), moduleExports, filePath, path.dirname(filePath));
    return moduleExports.exports.colorize;
}

const colorize = loadColorize();

describe("colorize", () => {
    let level;

    beforeAll(() => {
        level = chalk.level;
        chalk.level = 3;
    });

    afterAll(() => {
        chalk.level = level;
    });

    it("keeps the colors of regular lines", () => {
        expect(colorize("plain text")).toBe("plain text");
        expect(colorize("error: bad")).toContain(chalk.red("error:"));
        expect(colorize("value 42")).toContain(chalk.ansi256(122)("42"));
        expect(colorize('say "hi"')).toBe(`say ${chalk.ansi256(222)('"hi"')}`);
        expect(colorize("ip 10.0.0.1")).toBe(
            `ip ${["10.", "0.", "0.", "1"].map((n) => chalk.ansi256(122)(n)).join("")}`
        );
        expect(colorize("<Node>")).toBe(chalk.greenBright("<Node>"));
        expect(colorize("a <b <Node>")).toBe(`a <b ${chalk.greenBright("<Node>")}`);
        expect(colorize("mail bob@example.com now")).toBe(`mail ${chalk.blueBright("bob@example.com")} now`);
        expect(colorize("see https://example.com/a")).toBe(`see ${chalk.blue.underline("https://example.com/a")}`);
    });

    it("colors a long line without spaces in a bounded time", () => {
        const line = "a".repeat(65000);
        const start = Date.now();
        const result = colorize(line);
        const elapsed = Date.now() - start;
        expect(result).toBe(line);
        // quadratic matching takes several seconds here, linear takes a few milliseconds
        expect(elapsed).toBeLessThan(1000);
    });

    it("colors a long line with an @ and no dot in a bounded time", () => {
        for (const line of ["a".repeat(65000) + "@", "a@".repeat(32500)]) {
            const start = Date.now();
            const result = colorize(line);
            const elapsed = Date.now() - start;
            expect(result).toBe(line);
            expect(elapsed).toBeLessThan(1000);
        }
    });

    it("colors a long run of digits followed by a letter in a bounded time", () => {
        for (const line of ["1".repeat(65000) + "a", "1.".repeat(32500) + "a"]) {
            const start = Date.now();
            colorize(line);
            expect(Date.now() - start).toBeLessThan(1000);
        }
    });

    it("colors a long line of unclosed delimiters and quotes in a bounded time", () => {
        for (const line of ["<".repeat(130000), '"' + "<a ".repeat(60000), '"\n'.repeat(65000) + '"']) {
            const start = Date.now();
            const result = colorize(line);
            const elapsed = Date.now() - start;
            expect(result).toBe(line);
            expect(elapsed).toBeLessThan(1000);
        }
    });
});
