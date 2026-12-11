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
 * Every pass runs in linear time, so long lines do not stall the output.
 * @param log - The log message to colorize
 * @returns The colorized string with ANSI color codes
 */
export function colorize(log: string) {
    return log
        .replaceAll(/\b(?:down|error|errors|failure|fail|fatal|false)(?::|\b)/gi, chalk.red("$&"))
        .replaceAll(/\b(?:warning|warn|test|null|undefined|invalid)(?::|\b)/gi, chalk.yellow("$&"))
        .replaceAll(/\b(?:help|hint|info|information|true|log)(?::|\b)/gi, chalk.cyan("$&"))
        .replaceAll(/\b(?:running|success|successfully|valid)(?::|\b)/gi, chalk.green("$&"))
        .replaceAll(/\b(?:debug|roku|brs|brightscript)(?::|\b)/gi, chalk.magenta("$&"))
        .replaceAll(/\b\d+(?:\.(?=\w)|\b)/g, chalk.ansi256(122)("$&")) // Numeric
        .replaceAll(/(?<!\S)[^\s@]*@\S*/g, (tok) => {
            // E-Mail: same as \S+@\S+\.\S+ on a whole token: an "@" after the first character
            // and a "." two or more characters after it, but not at the end of the token.
            const at = tok.indexOf("@", 1);
            const dot = tok.lastIndexOf(".", tok.length - 2);
            return at > 0 && dot >= at + 2 ? chalk.blueBright(stripAnsi(tok)) : tok;
        })
        .replaceAll(/\b[a-z]+:\/{1,2}[^/].*/gi, (m) => chalk.blue.underline(stripAnsi(m))) // URL
        .replaceAll(/<[^<>\n]*>/g, (m) => chalk.greenBright(stripAnsi(m))) // Delimiters < >
        .replaceAll(/"[^"\n]*"/g, (m) => chalk.ansi256(222)(stripAnsi(m))); // Quotes
}
