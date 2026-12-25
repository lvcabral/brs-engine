import {
    AAMember,
    Interpreter,
    BrsBoolean,
    BrsString,
    BrsType,
    Float,
    Int32,
    RoArray,
    RoFont,
    IfDraw2D,
    Rect,
    BrsInvalid,
} from "brs-engine";
import { sgRoot } from "../SGRoot";
import { jsValueOf } from "../factory/Serializer";
import { Button } from "./Button";
import { Font } from "./Font";
import { Label } from "./Label";
import { Group } from "./Group";
import { LayoutGroup } from "./LayoutGroup";
import { ChangeOperation, Node } from "./Node";
import { RoSGNode } from "../components/RoSGNode";
import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";

export class ButtonGroup extends LayoutGroup {
    readonly defaultFields: FieldModel[] = [
        { name: "textColor", type: "color", value: "0xddddddff" },
        { name: "focusedTextColor", type: "color", value: "0x262626ff" },
        { name: "textFont", type: "font" },
        { name: "focusedTextFont", type: "font", value: "font:MediumBoldSystemFont" },
        { name: "focusBitmapUri", type: "uri", value: "" },
        { name: "focusFootprintBitmapUri", type: "uri", value: "" },
        { name: "focusBitmapBlendColor", type: "color", value: "0xFFFFFFFF" },
        { name: "focusFootprintBlendColor", type: "color", value: "0xFFFFFFFF" },
        { name: "iconUri", type: "uri", value: "" },
        { name: "focusedIconUri", type: "uri", value: "" },
        { name: "minWidth", type: "float", value: "0.0" },
        { name: "maxWidth", type: "float", value: "32767" },
        { name: "buttonHeight", type: "float", value: "0.0" },
        { name: "rightJustify", type: "boolean", value: "false" },
        { name: "buttonSelected", type: "integer", value: "0", alwaysNotify: true },
        { name: "buttonFocused", type: "integer", value: "0", alwaysNotify: true },
        { name: "focusButton", type: "integer", value: "0", alwaysNotify: true },
        { name: "buttons", type: "stringarray", value: "[]" },
    ];

    private readonly margin: number;
    private readonly gap: number;
    private readonly vertOffset: number;
    private width: number;
    private height: number;
    private iconSize: number[] = [0, 0];
    private lastPressHandled: string;
    private readonly generatedButtons = new WeakSet<Button>();
    private readonly baselineMinWidths = new WeakMap<Button, number>();
    private readonly assignedMinWidths = new WeakMap<Button, number>();
    private readonly baselineMaxWidths = new WeakMap<Button, number>();
    private readonly assignedMaxWidths = new WeakMap<Button, number>();

    protected focusIndex: number = 0;
    protected wasFocused: boolean = false;

    constructor(initializedFields: AAMember[] = [], readonly name: string = SGNodeType.ButtonGroup) {
        super([], name);
        this.setExtendsType(SGNodeType.ButtonGroup, SGNodeType.LayoutGroup);

        this.registerDefaultFields(this.defaultFields);
        this.registerInitializedFields(initializedFields);

        this.width = 0;
        this.height = 0;
        if (this.resolution === "FHD") {
            this.margin = 36;
            this.gap = 18;
            this.vertOffset = 18;
            this.iconSize = [36, 36];
            this.setValueSilent("buttonHeight", new Float(75));
            this.setValueSilent("iconUri", new BrsString(Button.iconUriFHD));
            this.setValueSilent("focusedIconUri", new BrsString(Button.iconUriFHD));
        } else {
            this.margin = 24;
            this.gap = 12;
            this.vertOffset = 12;
            this.iconSize = [24, 24];
            this.setValueSilent("buttonHeight", new Float(50));
            this.setValueSilent("iconUri", new BrsString(Button.iconUriHD));
            this.setValueSilent("focusedIconUri", new BrsString(Button.iconUriHD));
        }
        this.setValueSilent("focusBitmapUri", new BrsString(Button.focusUri));
        this.setValueSilent("focusFootprintBitmapUri", new BrsString(Button.footprintUri));
        this.lastPressHandled = "";
    }

    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind) {
        const fieldName = index.toLowerCase();
        if (fieldName === "focusbutton") {
            const count = this.getButtonCount();
            const newIndex = jsValueOf(value);
            if (typeof newIndex === "number" && newIndex >= 0 && newIndex < count) {
                this.focusIndex = newIndex;
                super.setValue("buttonFocused", value);
                // Move live focus if the group already has focus so refreshFocus won't snap back.
                const target = this.getManagedButtons()[newIndex];
                if (this.hasKeyFocus() && target instanceof Node && sgRoot.focused !== target) {
                    target.setNodeFocus(true);
                }
            }
        }
        const replacesButtons =
            fieldName === "buttons" && value instanceof RoArray && !this.isCurrentButtons(jsValueOf(value) as string[]);
        super.setValue(index, value, alwaysNotify, kind);
        if (replacesButtons) {
            // DEVICE-MEASURED (buttongroup-shrink-probe): a different array removes every child, custom
            // ones included, and creates a new Button per entry. The same array changes nothing.
            this.removeChildrenAtIndex(0, this.children.length);
            this.refreshButtons();
            this.refreshFocus();
        } else if (fieldName === "focusedchild") {
            this.followFocusedButton(value);
        }
    }

    /** Whether `buttons` already holds exactly these texts. */
    protected isCurrentButtons(next: string[]): boolean {
        const current = jsValueOf(this.getValue("buttons")) as string[] | undefined;
        return Array.isArray(current) && current.length === next.length && current.every((b, i) => b === next[i]);
    }

    /** Mark dirty on child changes so managed Buttons re-layout without mutating `buttons`. */
    protected recordChildChange(operation: ChangeOperation, index1: number, index2?: number) {
        this.isDirty = true;
        super.recordChildChange(operation, index1, index2);
    }

    /** Returns all Button / Button-subclass children managed by this group. */
    protected getManagedButtons(): Button[] {
        return this.children.filter((child): child is Button => child instanceof Button);
    }

    /** Returns `buttons.length` when non-empty, else the count of managed Button children. */
    protected getButtonCount(): number {
        const buttons = jsValueOf(this.getValue("buttons")) as string[] | undefined;
        if (Array.isArray(buttons) && buttons.length > 0) {
            return buttons.length;
        }
        return this.getManagedButtons().length;
    }

    /** A managed Button gaining focus moves `buttonFocused` to it at once (buttongroup-shrink-probe). */
    private followFocusedButton(value: BrsType) {
        if (!(value instanceof Button)) {
            return;
        }
        const index = this.getManagedButtons().indexOf(value);
        if (index >= 0 && index !== this.focusIndex) {
            this.focusIndex = index;
            super.setValue("buttonFocused", new Int32(index));
            this.isDirty = true;
        }
    }

    /**
     * The group manages layout, appearance and focus only for Button children (created from the
     * `buttons` string array or appended directly). A group holding only custom Group components
     * behaves as a plain LayoutGroup, as on Roku.
     */
    private isManagedMode(): boolean {
        return this.getButtonCount() > 0;
    }

    /** True when key focus is on the group itself or on one of its managed Button children. */
    private hasKeyFocus(): boolean {
        const focused = sgRoot.focused;
        return focused === this || (focused instanceof Button && focused.getNodeParent() === this);
    }

    private hasDirtyManagedButton(): boolean {
        return this.getManagedButtons().some((button) => button.isDirty);
    }

    setNodeFocus(focusOn: boolean): boolean {
        const focus = super.setNodeFocus(focusOn);
        if (focus) {
            this.refreshFocus();
        }
        return focus;
    }

    handleKey(key: string, press: boolean): boolean {
        // Only consume keys when the group manages Button children and the key focus is on the
        // group or one of those buttons — otherwise let the key bubble to the app's onKeyEvent.
        if (!this.isManagedMode() || !this.hasKeyFocus()) {
            return false;
        }
        if (!press && this.lastPressHandled === key) {
            this.lastPressHandled = "";
            return true;
        }
        let handled = false;
        if (key === "up" || key === "down") {
            const nextIndex = this.getIndex(key === "up" ? -1 : 1);
            if (press && nextIndex !== this.focusIndex) {
                this.setValue("focusButton", new Int32(nextIndex));
                handled = true;
            }
        } else if (key === "OK") {
            if (press) {
                this.setValue("buttonSelected", new Int32(this.focusIndex));
                handled = true;
            }
        }
        this.lastPressHandled = handled ? key : "";
        return handled;
    }

    protected renderNodeContent(
        interpreter: Interpreter,
        origin: number[],
        angle: number,
        opacity: number,
        draw2D?: IfDraw2D
    ) {
        if (!this.isManagedMode()) {
            // No managed Button children: behave as a plain LayoutGroup so the app's
            // layoutDirection/itemSpacings and child translations are honored.
            super.renderNodeContent(interpreter, origin, angle, opacity, draw2D);
            return;
        }
        if (!this.isVisible()) {
            this.updateRenderTracking(true);
            return;
        }
        const drawTrans = this.getDrawTranslation(origin, angle);
        // Refresh focus and buttons before building the bounding rect so width/height are current.
        this.refreshFocus();
        if (this.isDirty || this.hasDirtyManagedButton()) {
            this.refreshButtons();
        }
        const boundingRect: Rect = {
            x: drawTrans[0],
            y: drawTrans[1],
            width: this.width,
            height: this.height,
        };
        const rotation = angle + this.getRotation();
        opacity = opacity * this.getOpacity();
        this.updateBoundingRects(boundingRect, origin, rotation);
        this.renderChildren(interpreter, drawTrans, rotation, opacity, draw2D);
        this.nodeRenderingDone(origin, angle, opacity, draw2D);
    }

    private refreshButtons() {
        const buttons = jsValueOf(this.getValue("buttons")) as string[] | undefined;
        const buttonTexts = Array.isArray(buttons) ? buttons : [];

        if (buttonTexts.length > 0) {
            for (let i = 0; i < buttonTexts.length; i++) {
                const existing = this.children[i];
                if (existing instanceof Group && !(existing instanceof Button)) {
                    continue;
                }
                if (!(existing instanceof Button)) {
                    this.createButton();
                }
            }
        }

        const managedButtons = this.getManagedButtons();
        if (!managedButtons.length) {
            this.width = 0;
            this.height = 0;
            return;
        }

        const groupButtonHeight = this.getValueJS("buttonHeight") as number;
        const groupMinWidth = this.getValueJS("minWidth") as number;
        const groupMaxWidth = this.getValueJS("maxWidth") as number;
        const groupFont = Font.drawFontOf(this.getValue("focusedTextFont"));
        this.iconSize = this.getIconSize(["iconUri", "focusedIconUri"]);
        this.width = this.calculateButtonWidth(managedButtons, buttonTexts, groupFont, groupMinWidth, groupMaxWidth);

        const spacings = this.getItemSpacingValues();
        const hasExplicitSpacing = spacings.length > 0;
        let currentY = 0;

        for (let i = 0; i < managedButtons.length; i++) {
            const button = managedButtons[i];
            const isGenerated = this.generatedButtons.has(button);

            if (isGenerated) {
                const buttonText = i < buttonTexts.length ? buttonTexts[i] ?? "" : "";
                button.setValueSilent("text", new BrsString(buttonText));
                button.setValueSilent("minWidth", new Float(this.width));
                button.iconSize = this.iconSize;
                this.copyField(button, "textColor");
                this.copyField(button, "focusedTextColor");
                this.copyField(button, "textFont");
                this.copyField(button, "focusedTextFont");
                this.copyField(button, "focusBitmapUri");
                this.copyField(button, "focusFootprintBitmapUri");
                this.copyField(button, "focusBitmapBlendColor");
                this.copyField(button, "focusFootprintBlendColor");
                this.copyField(button, "iconUri");
                this.copyField(button, "focusedIconUri");
                this.copyField(button, "height", "buttonHeight");
                this.copyField(button, "maxWidth");
            } else {
                // Preserve explicit Button styling/text; only sync uniform width bounds.
                const baselineMax = this.getBaselineMaxWidth(button);
                const effectiveMax = Math.min(groupMaxWidth, baselineMax);
                const appliedMin = Math.min(this.width, effectiveMax);
                this.setButtonWidthBounds(button, appliedMin, effectiveMax);
            }

            const showFootprint = this.focusIndex === i;
            if (button.getValueJS("showFocusFootprint") !== showFootprint) {
                button.setValueSilent("showFocusFootprint", BrsBoolean.from(showFootprint));
                button.isDirty = true;
            }

            const btnHeight = isGenerated ? groupButtonHeight : this.getExplicitButtonHeight(button, groupButtonHeight);
            const btnIconSize = isGenerated ? this.iconSize : button.getIconSize(["iconUri", "focusedIconUri"]);
            const rowHeight = Math.max(btnHeight, btnIconSize[1]);
            const offsetY = Math.max((btnIconSize[1] - btnHeight) / 2, 0);
            button.setValueSilent("translation", new RoArray([new Float(0), new Float(currentY + offsetY)]));

            if (i < managedButtons.length - 1) {
                const gap = hasExplicitSpacing ? this.getSpacingValue(spacings, i) : -this.vertOffset;
                currentY += rowHeight + gap;
            } else {
                currentY += rowHeight;
            }
        }
        this.height = currentY;
    }

    private createButton(): Button {
        const button = new Button();
        this.generatedButtons.add(button);
        for (let child of button.getNodeChildren()) {
            if (child instanceof Label) {
                child.setValueSilent("horizAlign", new BrsString("left"));
                break;
            }
        }
        super.appendChildToParent(button);
        return button;
    }

    private getExplicitButtonHeight(button: Button, fallback: number): number {
        const height = Number(button.getValueJS("height"));
        return Number.isFinite(height) && height > 0 ? height : fallback;
    }

    private getBaselineMinWidth(button: Button): number {
        const current = Number(button.getValueJS("minWidth")) || 0;
        const assigned = this.assignedMinWidths.get(button);
        if (!this.baselineMinWidths.has(button) || assigned === undefined || current !== assigned) {
            this.baselineMinWidths.set(button, current);
            return current;
        }
        return this.baselineMinWidths.get(button)!;
    }

    private getBaselineMaxWidth(button: Button): number {
        const current = Number(button.getValueJS("maxWidth")) || 0;
        const assigned = this.assignedMaxWidths.get(button);
        if (!this.baselineMaxWidths.has(button) || assigned === undefined || current !== assigned) {
            this.baselineMaxWidths.set(button, current);
            return current;
        }
        return this.baselineMaxWidths.get(button)!;
    }

    private setButtonWidthBounds(button: Button, minWidth: number, maxWidth: number) {
        const currentMin = Number(button.getValueJS("minWidth")) || 0;
        const currentMax = Number(button.getValueJS("maxWidth")) || 0;
        this.assignedMinWidths.set(button, minWidth);
        this.assignedMaxWidths.set(button, maxWidth);
        if (currentMin !== minWidth) {
            button.setValueSilent("minWidth", new Float(minWidth));
            button.isDirty = true;
        }
        if (currentMax !== maxWidth) {
            button.setValueSilent("maxWidth", new Float(maxWidth));
            button.isDirty = true;
        }
    }

    private refreshFocus() {
        if (!this.isManagedMode()) {
            return;
        }
        const managedButtons = this.getManagedButtons();
        const focusedNode = sgRoot.focused;
        if (managedButtons.length && focusedNode === this) {
            // Per Roku: when the ButtonGroup itself has focus, key focus goes to one of its buttons.
            const clampedIndex = Math.max(0, Math.min(this.focusIndex, managedButtons.length - 1));
            this.focusIndex = clampedIndex;
            const focusedButton = managedButtons[clampedIndex];
            if (focusedButton instanceof RoSGNode) {
                sgRoot.setFocused(focusedButton);
            }
            this.wasFocused = true;
        } else if (
            focusedNode instanceof Button &&
            focusedNode.getNodeParent() === this &&
            managedButtons.includes(focusedNode)
        ) {
            // A managed button was focused directly (e.g. by app code): follow it instead of
            // stealing focus back to the previously focused index.
            this.followFocusedButton(focusedNode);
            this.wasFocused = true;
        } else if (this.wasFocused) {
            this.wasFocused = false;
            this.isDirty = true;
        }
    }

    private calculateButtonWidth(
        managedButtons: Button[],
        buttonTexts: string[],
        groupFont: RoFont | BrsInvalid,
        groupMinWidth: number,
        groupMaxWidth: number
    ): number {
        let width = groupMinWidth;
        for (let i = 0; i < managedButtons.length; i++) {
            const button = managedButtons[i];
            if (this.generatedButtons.has(button)) {
                const text = i < buttonTexts.length ? buttonTexts[i] ?? "" : "";
                const iconGap = this.iconSize[0] > 0 ? this.iconSize[0] + this.gap : 0;
                const labelMax = Math.max(0, groupMaxWidth - this.margin * 2 - iconGap);
                const measured =
                    groupFont instanceof RoFont ? groupFont.measureTextWidth(text, labelMax) : { width: 0, height: 0 };
                width = Math.max(width, measured.width + this.margin * 2 + iconGap);
            } else {
                const text = String(button.getValueJS("text") ?? "");
                const focusedFont = Font.drawFontOf(button.getValue("focusedTextFont"));
                const font = focusedFont instanceof RoFont ? focusedFont : Font.drawFontOf(button.getValue("textFont"));
                const iconSize = button.getIconSize(["iconUri", "focusedIconUri"]);
                const iconGap = iconSize[0] > 0 ? iconSize[0] + this.gap : 0;
                const baselineMin = this.getBaselineMinWidth(button);
                const baselineMax = this.getBaselineMaxWidth(button);
                const effectiveMax = Math.min(groupMaxWidth, baselineMax);
                const labelMax = Math.max(0, effectiveMax - this.margin * 2 - iconGap);
                const measured =
                    font instanceof RoFont ? font.measureTextWidth(text, labelMax) : { width: 0, height: 0 };
                const candidate = Math.min(
                    effectiveMax,
                    Math.max(baselineMin, measured.width + this.margin * 2 + iconGap)
                );
                width = Math.max(width, candidate);
            }
        }
        return Math.min(groupMaxWidth, Math.max(groupMinWidth, width));
    }

    private getIndex(offset: number = 0) {
        const count = this.getButtonCount();
        if (count <= 0) {
            return 0;
        }
        const focused = this.getValueJS("buttonFocused") as number;
        const index = focused + offset;
        if (index >= count) {
            return count - 1;
        } else if (index < 0) {
            return 0;
        }
        return index;
    }
}
