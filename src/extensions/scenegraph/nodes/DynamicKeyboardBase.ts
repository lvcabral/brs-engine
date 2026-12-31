import { AAMember, BrsBoolean, BrsString, Float, IfDraw2D, Int32, Interpreter, tryCoerce, ValueKind } from "brs-engine";
import { FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import { Group } from "./Group";
import { VoiceTextEditBox } from "./VoiceTextEditBox";
import { DynamicKeyGrid, DEFAULT_KEYBOARD_PALETTE } from "./DynamicKeyGrid";
import { KeyInset, KeyLayout } from "./kdf/KeyDefinition";
import { sgRoot } from "../SGRoot";

/** A key grid mode split into its character set and case, e.g. "SymbolsShift". */
interface ModeParts {
    set: string;
    suffix: CaseSuffix;
}

type CaseSuffix = "Lower" | "Upper" | "Shift";

/** The character-set keys' strOut (lowercased) → the mode's set name. */
const CHAR_SET_KEYS = new Map([
    ["abc123", "ABC123"],
    ["symbols", "Symbols"],
    ["accents", "Accents"],
]);

/**
 * Abstract base for the Dynamic voice keyboards. Combines a DynamicKeyGrid (the
 * keys) and a VoiceTextEditBox (the display), wiring key selection to text edits
 * and keyboard-mode switching. Subclasses install a Key Definition File and
 * configure the VoiceTextEditBox.
 */
export class DynamicKeyboardBase extends Group {
    readonly defaultFields: FieldModel[] = [
        { name: "text", type: "string", value: "" },
        { name: "textEditBox", type: "node" },
        { name: "hideTextBox", type: "boolean", value: "false" },
        { name: "keyGrid", type: "node" },
        { name: "domain", type: "string", value: "generic" },
        { name: "palette", type: "node" },
    ];

    readonly textEditBox: VoiceTextEditBox;
    readonly keyGrid: DynamicKeyGrid;
    private readonly textBoxHeight: number;
    private readonly gap: number;
    private lastHideTextBox = false; // matches the hideTextBox default / textEditBox visible default
    // A pending one-shot shift shown as <Set>Upper (see toggleShift); valid only while mode === `mode`.
    private armedShift?: { mode: string; restore: "Upper" | "Lower" };

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.DynamicKeyboardBase) {
        super([], name);
        this.setExtendsType(SGNodeType.DynamicKeyboardBase, SGNodeType.Group);
        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);

        this.textBoxHeight = this.resolution === "FHD" ? 72 : 48;
        this.gap = this.resolution === "FHD" ? 18 : 12;

        this.textEditBox = new VoiceTextEditBox();
        this.keyGrid = new DynamicKeyGrid();
        this.keyGrid.onKeySelected = (out) => this.dispatchKeySelected(out);

        this.setValueSilent("textEditBox", this.textEditBox);
        this.setValueSilent("keyGrid", this.keyGrid);
        this.setValueSilent("focusable", BrsBoolean.True);

        // Keep `text` and the VoiceTextEditBox's `text` as a single shared field.
        this.linkField(this.textEditBox, "text");

        this.appendChildToParent(this.textEditBox);
        this.appendChildToParent(this.keyGrid);
    }

    /**
     * Installs a Key Definition File, initial mode, and optional keyboard background
     * image (e.g. "keyboard_full") shared with the legacy nodes, along with the cell
     * insets that align the keys to the background's drawn cells.
     */
    protected setKeyDefinition(
        layout: KeyLayout,
        initialMode: string,
        background?: { name: string; insetFHD: KeyInset; insetHD: KeyInset }
    ) {
        this.keyGrid.setValueSilent("mode", new BrsString(initialMode));
        if (background) {
            this.keyGrid.setBackground(background.name, background.insetFHD, background.insetHD);
        }
        this.keyGrid.setLayout(layout);
        const gridWidth = this.keyGrid.getValueJS("width") as number;
        const gridHeight = this.keyGrid.getValueJS("height") as number;
        this.textEditBox.setValueSilent("width", new Float(gridWidth));
        this.textEditBox.setValueSilent("height", new Float(this.textBoxHeight));
        this.setValueSilent("width", new Float(gridWidth));
        this.setValueSilent("height", new Float(gridHeight + this.textBoxHeight + this.gap));
        this.layoutChildren(false);
    }

    /** Configures the internal VoiceTextEditBox. */
    protected configureVoiceBox(opts: { voiceEntryType: string; voiceEnabled: boolean; maxTextLength: number }) {
        this.textEditBox.setValueSilent("voiceEntryType", new BrsString(opts.voiceEntryType));
        this.textEditBox.setValueSilent("voiceEnabled", BrsBoolean.from(opts.voiceEnabled));
        this.textEditBox.setValueSilent("maxTextLength", new Int32(opts.maxTextLength));
    }

    /** Re-syncs the text box and node dimensions from the key grid (e.g. after a custom KDF loads). */
    private syncSize() {
        const gridWidth = this.keyGrid.getValueJS("width") as number;
        const gridHeight = this.keyGrid.getValueJS("height") as number;
        if (gridWidth > 0 && (this.textEditBox.getValueJS("width") as number) !== gridWidth) {
            this.textEditBox.setValueSilent("width", new Float(gridWidth));
            this.textEditBox.setValueSilent("height", new Float(this.textBoxHeight));
            this.setValueSilent("width", new Float(gridWidth));
            this.setValueSilent("height", new Float(gridHeight + this.textBoxHeight + this.gap));
        }
    }

    private layoutChildren(hideTextBox: boolean) {
        // Only sync `visible` when hideTextBox changes — an app may hide the box
        // directly via textEditBox.visible, which must not be overwritten per frame.
        if (this.lastHideTextBox !== hideTextBox) {
            this.lastHideTextBox = hideTextBox;
            this.textEditBox.setValueSilent("visible", BrsBoolean.from(!hideTextBox));
        }
        this.textEditBox.setTranslation([0, 0]);
        this.keyGrid.setTranslation([0, hideTextBox ? 0 : this.textBoxHeight + this.gap]);
    }

    // -------------------------------------------------------------------------
    // Key selection → text editing / mode switching
    // -------------------------------------------------------------------------

    /**
     * Gives an extending component's `keySelected(key as string) as boolean` interface function
     * (per the DynamicCustomKeyboard spec) first chance to handle a key selection. Returning true
     * means "handled" and skips the default handler; false, or the function not being declared,
     * falls through to applyKey.
     */
    private dispatchKeySelected(out: string) {
        if (this.funcNames.has("keyselected") && sgRoot.interpreter) {
            const handled = this.callFunction(
                sgRoot.interpreter,
                new BrsString("keySelected"),
                undefined,
                new BrsString(out)
            );
            // Boxed booleans and numbers count too, whatever return type the function declares.
            const result = tryCoerce(handled, ValueKind.Boolean);
            if (result instanceof BrsBoolean && result.toBoolean()) {
                return;
            }
        }
        this.applyKey(out);
    }

    /**
     * Applies a selected key (its strOut or label) to the text and keyboard mode. Shift is one-shot
     * (device-observed): it toggles `<Set>Shift`, and the next key of any other kind clears it.
     */
    protected applyKey(out: string) {
        const key = out.toLowerCase();
        const parts = this.modeParts();
        if (key === "shift") {
            this.toggleShift(parts);
            return;
        }
        // The case to return to once this key consumes a pending shift (undefined: not shifted).
        const restore = this.takeArmedShift()?.restore ?? (parts?.suffix === "Shift" ? "Lower" : undefined);
        const charSet = CHAR_SET_KEYS.get(key);
        if (charSet || key === "capslock") {
            // Character-set keys keep caps lock and drop shift; caps lock toggles it.
            const caps = (restore ?? parts?.suffix) === "Upper";
            const upper = charSet ? caps : !caps;
            this.writeMode(parts, upper ? "Upper" : "Lower", charSet);
            return;
        }
        switch (key) {
            case "clear":
                this.textEditBox.setValue("text", new BrsString(""));
                this.textEditBox.moveCursor(0);
                break;
            case "backspace":
                this.backspace();
                break;
            case "space":
                this.insertText(" ");
                break;
            case "left":
                this.textEditBox.moveCursor(-1);
                break;
            case "right":
                this.textEditBox.moveCursor(1);
                break;
            default:
                this.insertText(out);
        }
        if (restore) {
            // Re-read the mode: an observer of the edit above may have changed it.
            this.writeMode(this.modeParts(), restore);
        }
    }

    private insertText(str: string) {
        const maxLen = this.textEditBox.getValueJS("maxTextLength") as number;
        let text = this.textEditBox.getValueJS("text") as string;
        let pos = this.textEditBox.getValueJS("cursorPosition") as number;
        const room = maxLen - text.length;
        if (room <= 0) {
            return;
        }
        if (str.length > room) {
            str = str.slice(0, room);
        }
        text = text.slice(0, pos) + str + text.slice(pos);
        pos += str.length;
        this.textEditBox.setValue("text", new BrsString(text));
        this.textEditBox.setValue("cursorPosition", new Float(pos));
    }

    private backspace() {
        let text = this.textEditBox.getValueJS("text") as string;
        let pos = this.textEditBox.getValueJS("cursorPosition") as number;
        if (text.length === 0 || pos === 0) {
            return;
        }
        text = text.slice(0, pos - 1) + text.slice(pos);
        pos--;
        this.textEditBox.setValue("text", new BrsString(text));
        this.textEditBox.setValue("cursorPosition", new Float(pos));
    }

    /**
     * Splits the key grid's mode into its character set and case, e.g. "SymbolsShift" →
     * { set: "Symbols", suffix: "Shift" } (no suffix reads as Lower); undefined for a layout without modes.
     */
    private modeParts(): ModeParts | undefined {
        const mode = this.keyGrid.mode;
        if (!mode) {
            return undefined;
        }
        const match = /^(.*?)(Lower|Upper|Shift)$/.exec(mode);
        const set = match ? match[1] : mode;
        return { set, suffix: (match?.[2] as CaseSuffix | undefined) ?? "Lower" };
    }

    /**
     * Writes `<set><suffix>` to the key grid's mode (`set` defaults to the current one); a no-op for a
     * layout without modes. The device rewrites the mode even when unchanged, so observers fire.
     */
    private writeMode(parts: ModeParts | undefined, suffix: CaseSuffix, set?: string) {
        if (parts) {
            this.keyGrid.setValue("mode", new BrsString((set ?? parts.set) + suffix));
        }
    }

    /**
     * Toggles the one-shot shift: `<Set>Shift` in lower case, or `<Set>Upper` for one key under caps
     * lock (the mode stays Upper) or when the layout has no `<Set>Shift` grid.
     */
    private toggleShift(parts: ModeParts | undefined) {
        const armed = this.takeArmedShift();
        if (!parts) {
            return;
        } else if (armed) {
            this.writeMode(parts, armed.restore);
        } else if (parts.suffix === "Shift") {
            this.writeMode(parts, "Lower");
        } else if (parts.suffix === "Upper" || !this.keyGrid.hasMode(`${parts.set}Shift`)) {
            this.writeMode(parts, "Upper");
            this.armedShift = { mode: `${parts.set}Upper`, restore: parts.suffix === "Upper" ? "Upper" : "Lower" };
        } else {
            this.writeMode(parts, "Shift");
        }
    }

    /** Clears and returns the pending shift, unless the mode changed since it was set (then just clears). */
    private takeArmedShift() {
        const armed = this.armedShift;
        this.armedShift = undefined;
        return armed?.mode === this.keyGrid.mode ? armed : undefined;
    }

    // -------------------------------------------------------------------------
    // Input routing + rendering
    // -------------------------------------------------------------------------

    /**
     * Themes the keyboard from its resolved RSGPalette, mirroring how StandardDialog applies its
     * palette to its parts. The DynamicKeyGrid resolves and applies its own key colors while it
     * renders (walking up to the nearest palette), but the shared VoiceTextEditBox reads a plain
     * `textColor` field — so push the resolved PrimaryTextColor onto it (with the same default
     * fallback the key grid uses) so the typed text and PIN digits match the key labels under a
     * custom palette. `resolvePaletteColor` walks from this node up to the nearest ancestor palette.
     */
    protected applyPalette() {
        // Only theme from a palette when one is actually resolved in the scene graph; with no palette
        // present the text box keeps its own `textColor` (default or app-set) rather than being forced
        // to the default here.
        if (!this.resolvePaletteColors()) {
            return;
        }
        const primary = this.resolvePaletteColor("PrimaryTextColor", DEFAULT_KEYBOARD_PALETTE.PrimaryTextColor);
        // `textColor` is the same Field the internal text label reads (linkField), so this themes the
        // regular flowing text, the secure display, and the DynamicPinPad underline slots/digits.
        // Colors are stored as signed 32-bit ints (`| 0`) so a high-alpha value like 0xFFFFFFFF is not
        // clamped to 0x7FFFFFFF by Int32.
        this.textEditBox.setValueSilent("textColor", new Int32(primary | 0));
    }

    handleKey(key: string, press: boolean): boolean {
        if (!press) {
            return false;
        }
        if (key.startsWith("Lit_") || key === "replay") {
            return this.textEditBox.handleKey(key, press);
        }
        return this.keyGrid.handleKey(key, press);
    }

    protected renderNodeContent(
        interpreter: Interpreter,
        origin: number[],
        angle: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        if (!this.isVisible()) {
            this.updateRenderTracking(true);
            return;
        }
        const focused = sgRoot.focused === this;
        const hideTextBox = this.getValueJS("hideTextBox") as boolean;
        this.syncSize();
        this.layoutChildren(hideTextBox);
        this.applyPalette();
        this.textEditBox.setActive(focused);
        this.keyGrid.setFocusActive(focused);
        super.renderNodeContent(interpreter, origin, angle, opacity, draw2D);
        // Report the node's intrinsic size as its bounding rect (like the legacy Keyboard),
        // not the children union: an app-hidden textEditBox still reserves its slot on Roku,
        // so layout containers (e.g. a centered LayoutGroup) must keep measuring that space.
        // Only hideTextBox collapses it, by moving the key grid to the top of the node.
        const gridHeight = (this.keyGrid.getValueJS("height") as number) ?? 0;
        const width = (this.getValueJS("width") as number) ?? 0;
        const height = gridHeight + (hideTextBox ? 0 : this.textBoxHeight + this.gap);
        if (width > 0 && height > 0) {
            const nodeTrans = this.getTranslation();
            const rect = { x: origin[0] + nodeTrans[0], y: origin[1] + nodeTrans[1], width, height };
            this.updateBoundingRects(rect, origin, angle + this.getRotation());
            this.updateParentRects(origin, angle);
        }
    }
}
