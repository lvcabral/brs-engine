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
        if (
            fieldName === "uri" &&
            isBrsString(value) &&
            !hasSystemFontPrefix(value.getValue()) &&
            this.canAcceptValue(fieldName, value)
        ) {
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
        if (systemFont?.sizes) {
            this.systemFont = font;
            this.setSize(this.fixedSize(systemFont.sizes));
            return true;
        }
        return false;
    }

    private fixedSize(sizes: FixedSizes) {
        return this.resolution === "HD" ? sizes.hd : sizes.fhd;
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
        } else if (!uri.startsWith(SystemFontPrefix)) {
            return hasSystemFontPrefix(uri)
                ? undefined
                : { family: this.fontRegistry.getFontFamily(uri) ?? "", size: this.getSize() };
        }
        const systemFont = systemFonts.get(uri.slice(SystemFontPrefix.length).toLowerCase());
        if (systemFont === undefined) {
            return undefined;
        }
        return {
            family: systemFont.family,
            size: systemFont.sizes ? this.fixedSize(systemFont.sizes) : this.getSize(),
        };
    }

    createDrawFont() {
        const face = this.resolveFace();
        if (face === undefined) {
            return BrsInvalid.Instance;
        }
        const { family, size } = face;
        const fontId = `${family}-${size}`;
        let drawFont = Font.DrawFontCache.get(fontId);
        if (!drawFont) {
            const maybeFont = this.fontRegistry.createFont(
                new BrsString(family),
                new Int32(size),
                BrsBoolean.False,
                BrsBoolean.False
            );
            if (maybeFont instanceof RoFont) {
                drawFont = maybeFont;
            } else {
                if (BrsDevice.isDevMode) {
                    BrsDevice.stderr.write(`warning, Failed to create RoFont for family "${family}".`);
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
type FixedSizes = { fhd: number; hd: number };
type FontDef = {
    /** The name in its exact case, as `SimpleLabel` and `MultiStyleLabel` match it. */
    name: string;
    family: string;
    /** Absent for the variable-size fonts (`SystemFontFile`), which draw at the Font node's size. */
    sizes?: FixedSizes;
};
/** System fonts keyed by lowercase name. */
const systemFonts: Map<string, FontDef> = new Map();
/** The prefix of a system font name. */
const SystemFontPrefix = "font:";

function hasSystemFontPrefix(uri: string) {
    return uri.slice(0, SystemFontPrefix.length).toLowerCase() === SystemFontPrefix;
}

/**
 * Builds the Font node for the `fontUri` of a `SimpleLabel` or a `MultiStyleLabel` style. There the
 * `font:` prefix matches in any case and a system font name only in its exact case, the reverse of a
 * Font node's own `uri`. The node ignores `size` for a fixed-size system font.
 * @param fontUri The `fontUri` value, not empty.
 * @param size The font size, or 0 to keep the default.
 * @returns The Font node, or undefined for a `font:` name that is not a system font.
 */
export function createLabelFont(fontUri: string, size: number): Font | undefined {
    let uri = fontUri;
    if (hasSystemFontPrefix(fontUri)) {
        initSystemFonts(getFontRegistry());
        const name = fontUri.slice(SystemFontPrefix.length);
        if (systemFonts.get(name.toLowerCase())?.name !== name) {
            return undefined;
        }
        uri = SystemFontPrefix + name;
    }
    const font = new Font();
    font.setValue("uri", new BrsString(uri));
    if (size > 0) {
        font.setSize(size);
    }
    return font;
}

/** Whether a `fontUri` ends with `SystemFontFile` in any case, like the variable-size system font names. */
export function isSystemFontFileName(fontUri: string) {
    return /systemfontfile$/i.test(fontUri);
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
    systemFonts.set("systemfontfile", { name: "SystemFontFile", family: fontRegular });
    systemFonts.set("boldsystemfontfile", { name: "BoldSystemFontFile", family: fontBold });
    for (const font of config.systemFonts) {
        systemFonts.set(font.name.toLowerCase(), {
            name: font.name,
            family: font.bold ? fontBold : fontRegular,
            sizes: { fhd: font.fhd, hd: font.hd },
        });
    }
}
