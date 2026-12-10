/*---------------------------------------------------------------------------------------------
 *  BrightScript Engine (https://github.com/lvcabral/brs-engine)
 *
 *  Copyright (c) 2019-2026 Marcelo Lv Cabral. All Rights Reserved.
 *
 *  Licensed under the MIT License. See LICENSE in the repository root for license information.
 *--------------------------------------------------------------------------------------------*/
import chalk from "chalk";
import stripAnsi from "strip-ansi";

/**
 * Applies color formatting to console messages using chalk.
 * Highlights keywords, numbers, emails, URLs, and quoted strings with different colors.
 * Every pass runs in linear time, so a long line does not stall the output: no pattern lets two
 * quantifiers compete for the same characters, and the delimiter and quote scans stop at the next delimiter.
 * @param log - The log message to colorize
 * @returns The colorized string with ANSI color codes
 */
export function colorize(log: string) {
    let result = log
        .replaceAll(/\b(down|error|errors|failure|fail|fatal|false)(:|\b)/gi, chalk.red("$1$2"))
        .replaceAll(/\b(warning|warn|test|null|undefined|invalid)(:|\b)/gi, chalk.yellow("$1$2"))
        .replaceAll(/\b(help|hint|info|information|true|log)(:|\b)/gi, chalk.cyan("$1$2"))
        .replaceAll(/\b(running|success|successfully|valid)(:|\b)/gi, chalk.green("$1$2"))
        .replaceAll(/\b(debug|roku|brs|brightscript)(:|\b)/gi, chalk.magenta("$1$2"))
        .replaceAll(/(\b\d+(?:\.(?=\w)|\b))/g, chalk.ansi256(122)(`$1`)); // Numeric
    // E-Mail: inside a token without whitespace, \S+@\S+\.\S+ matches the whole token when an "@" follows
    // the first character and a "." sits two or more characters after it, but not at the end of the token.
    result = result.replaceAll(/\S+/g, (tok: string) => {
        const at = tok.indexOf("@", 1);
        const dot = tok.lastIndexOf(".", tok.length - 2);
        return at > 0 && dot >= at + 2 ? chalk.blueBright(stripAnsi(tok)) : tok;
    });
    // The URL pass is linear; the ":/" check only skips it for lines that cannot hold a URL.
    if (result.includes(":/")) {
        result = result.replaceAll(/\b([a-z]+):\/{1,2}[^\/].*/gi, (match: string) => {
            return chalk.blue.underline(stripAnsi(match)); // URL
        });
    }
    return result
        .replaceAll(/<[^<>\n]*>/g, (match: string) => {
            return chalk.greenBright(stripAnsi(match)); // Delimiters < >
        })
        .replaceAll(/"[^"\n]*"/g, (match: string) => {
            return chalk.ansi256(222)(stripAnsi(match)); // Quotes
        });
}
