const { execute, createMockStreams, resourceFile, allArgs } = require("./E2ETests");

describe("end to end iterables", () => {
    let outputStreams;

    beforeAll(() => {
        outputStreams = createMockStreams();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    test("arrays.brs", async () => {
        await execute([resourceFile("arrays.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            " 1",
            " 4",
            " 9", // squared values, via for-each
            " 27", // two-dimensional index
            " 16", // 2 ^ 4
            "foo bar", // oneDimensional[0] += " bar"
            "f",
            "f",
            "f",
            "f",
            "invalid",
            "true",
        ]);
    });

    test("associative-arrays.brs", async () => {
        await execute([resourceFile("associative-arrays.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            // iterate through keys
            "has-second-layer",
            "level",
            "secondlayer",

            // twoDimensional.secondLayer.level
            " 2",

            // after adding a third layer, twoDimensional.secondLayer.thirdLayer.level
            " 3",

            // modify twoDimensional.secondLayer.level to sanity-check *= and friends
            " 6",

            // add `false` via expression to `empty`
            "false",
        ]);
    });

    test("aa-literal-key-casing.brs", async () => {
        await execute([resourceFile("aa-literal-key-casing.brs")], outputStreams);

        expect(allArgs(outputStreams.stdout.write).map((arg) => arg.trimEnd())).toEqual([
            "unquoted keys: all_caps,camelcase,pascalcase",
            "unquoted foreach: camelcase,all_caps,pascalcase",
            "unquoted eq exact: false",
            "unquoted eq lower: true",
            'unquoted json: {"all_caps":2,"camelcase":1,"pascalcase":3}',
            "quoted keys: ALL_CAPS,PascalCase,camelCase",
            "quoted foreach: camelCase,ALL_CAPS,PascalCase",
            "quoted eq exact: true",
            'quoted json: {"ALL_CAPS":2,"PascalCase":3,"camelCase":1}',
            "mixed keys: QuotedKey,unquotedkey",
            'mixed json: {"QuotedKey":2,"unquotedkey":1}',
            "dup unquoted: itemkey=2",
            "dup mixed: ItemKey=2",
            "recase init: alphakey",
            "recase bracket: AlphaKey=2",
            "recase dot: alphakey=3",
        ]);
    });
});
