import {
    AAMember,
    BrsDevice,
    BrsBoolean,
    BrsString,
    BrsType,
    Int32,
    isBrsString,
    RoFont,
    getFontRegistry,
    RoFontRegistry,
    BrsInvalid,
} from "brs-engine";
import { sgRoot } from "../SGRoot";
import { Node } from "./Node";
import { FieldKind, FieldModel, isFont } from "../SGTypes";
import { SGNodeType } from ".";

export class Font extends Node {
    readonly defaultFields: FieldModel[] = [
        { name: "uri", type: "uri" },
        { name: "size", type: "integer", value: "24" },
        { name: "fallbackGlyph", type: "string" },
    ];

    static readonly DrawFontCache: Map<string, RoFont> = new Map();

    private readonly defaultSize: number;
    private readonly resolution: string;
    private readonly fontRegistry: RoFontRegistry;
    private systemFont: string;

    constructor(members: AAMember[] = [], readonly name: string = SGNodeType.Font) {
        super([], name);
        this.setExtendsType(SGNodeType.Font, SGNodeType.Node);
        this.resolution = sgRoot.scene?.ui?.resolution ?? "HD";
        this.defaultSize = this.resolution === "HD" ? 24 : 36;

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(members);

        this.setValueSilent("size", new Int32(this.defaultSize));
        this.systemFont = "MediumSystemFont";
        this.fontRegistry = getFontRegistry();
        initSystemFonts(this.fontRegistry);
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        if (fieldName === "uri" && isBrsString(value) && !hasSystemFontPrefix(value.getValue())) {
            this.fontRegistry.registerFont(value.getValue(), true);
        }
        super.setValue(index, value, alwaysNotify, kind);
    }

    getUri() {
        return (this.getValueJS("uri") as string) ?? "";
    }

    getSize() {
        return (this.getValueJS("size") as number) ?? this.defaultSize;
    }

    setSize(size: number) {
        this.setValueSilent("size", new Int32(size));
    }

    setSystemFont(font: string) {
        const systemFont = systemFonts.get(font.toLowerCase());
        if (systemFont) {
            this.systemFont = font;
            this.setSize(this.resolution === "HD" ? systemFont.hd : systemFont.fhd);
            return true;
        }
        return false;
    }

    /**
     * Resolves a font field's value to a draw font. A font field holds invalid once it is set to
     * invalid, to a name that does not resolve, or to anything that is not a Font node; a device then
     * draws no text and measures it as 0x0, so callers take their no-font path on BrsInvalid.
     */
    static drawFontOf(font: BrsType | undefined): RoFont | BrsInvalid {
        return isFont(font) ? font.createDrawFont() : BrsInvalid.Instance;
    }

    /**
     * Resolves the font family and size to draw with. A `uri` with the lowercase `font:` prefix names
     * a system font (the name is case-insensitive): `SystemFontFile` and `BoldSystemFontFile` draw the
     * system family at this node's `size`, a fixed system font name draws that font at its own size and
     * ignores `size`, and any other name, or the prefix in another case, resolves to nothing.
     */
    private resolveFace(): { family: string; size: number } | undefined {
        const uri = this.getUri();
        if (uri === "") {
            return { family: systemFonts.get(this.systemFont.toLowerCase())?.family ?? "", size: this.getSize() };
        } else if (!hasSystemFontPrefix(uri)) {
            return { family: this.fontRegistry.getFontFamily(uri) ?? "", size: this.getSize() };
        } else if (!uri.startsWith(SystemFontPrefix)) {
            return undefined;
        }
        const name = uri.slice(SystemFontPrefix.length).toLowerCase();
        const fileFamily = systemFontFiles.get(name);
        if (fileFamily !== undefined) {
            return { family: fileFamily, size: this.getSize() };
        }
        const systemFont = systemFonts.get(name);
        if (systemFont) {
            return { family: systemFont.family, size: this.resolution === "HD" ? systemFont.hd : systemFont.fhd };
        }
        return undefined;
    }

    createDrawFont() {
        const face = this.resolveFace();
        if (face === undefined) {
            return BrsInvalid.Instance;
        }
        const fontFamily = face.family;
        const fontId = `${fontFamily}-${face.size}`;
        let drawFont = Font.DrawFontCache.get(fontId);
        if (!drawFont) {
            const maybeFont = this.fontRegistry.createFont(
                new BrsString(fontFamily),
                new Int32(face.size),
                BrsBoolean.False,
                BrsBoolean.False
            );
            if (maybeFont instanceof RoFont) {
                drawFont = maybeFont;
            } else {
                if (BrsDevice.isDevMode) {
                    BrsDevice.stderr.write(`warning, Failed to create RoFont for family "${fontFamily}".`);
                }
                return BrsInvalid.Instance;
            }
            Font.DrawFontCache.set(fontId, drawFont);
        }
        return drawFont;
    }
}

// Singleton map of System Fonts
interface FontsConfig {
    sceneGraph: {
        regular: string;
        bold: string;
    };
    systemFonts: {
        name: string;
        bold: boolean;
        fhd: number;
        hd: number;
    }[];
}
type FontDef = {
    family: string;
    fhd: number;
    hd: number;
};
const systemFonts: Map<string, FontDef> = new Map();
/** Variable-size system font files (`font:SystemFontFile`), lowercase name to family. */
const systemFontFiles: Map<string, string> = new Map();
/** System font names in their exact case, as `SimpleLabel` and `MultiStyleLabel` match them. */
const exactSystemFontNames: Set<string> = new Set();
/** The prefix of a system font name. */
const SystemFontPrefix = "font:";

function hasSystemFontPrefix(uri: string) {
    return uri.slice(0, SystemFontPrefix.length).toLowerCase() === SystemFontPrefix;
}

/**
 * Resolves the `fontUri` of a `SimpleLabel` or a `MultiStyleLabel` style to a Font node `uri`. There the
 * `font:` prefix matches in any case and a system font name only in its exact case, the reverse of a
 * Font node's own `uri`.
 * @param fontUri The `fontUri` value, not empty.
 * @returns The `uri` for a Font node, or undefined for a `font:` name that is not a system font.
 */
export function resolveFontUri(fontUri: string): string | undefined {
    if (!hasSystemFontPrefix(fontUri)) {
        return fontUri;
    }
    initSystemFonts(getFontRegistry());
    const name = fontUri.slice(SystemFontPrefix.length);
    return exactSystemFontNames.has(name) ? SystemFontPrefix + name : undefined;
}

function initSystemFonts(fontRegistry: RoFontRegistry) {
    if (systemFonts.size > 0) {
        // Already initialized
        return;
    }
    // Load fonts from common file system
    const fsys = BrsDevice.fileSystem;
    const fontsJson = fsys.readFileSync("common:/fonts/system-fonts.json", "utf-8");
    const config: FontsConfig = JSON.parse(fontsJson);
    // Register SceneGraph system fonts
    const fontRegular = fontRegistry.registerFont(`common:/Fonts/${config.sceneGraph.regular}`, true);
    const fontBold = fontRegistry.registerFont(`common:/Fonts/${config.sceneGraph.bold}`, true);
    systemFontFiles.set("systemfontfile", fontRegular);
    systemFontFiles.set("boldsystemfontfile", fontBold);
    exactSystemFontNames.add("SystemFontFile");
    exactSystemFontNames.add("BoldSystemFontFile");
    for (const font of config.systemFonts) {
        exactSystemFontNames.add(font.name);
        systemFonts.set(font.name.toLowerCase(), {
            family: font.bold ? fontBold : fontRegular,
            fhd: font.fhd,
            hd: font.hd,
        });
    }
}
