import {
    Interpreter,
    Int32,
    Callable,
    StdlibArgument,
    RoArray,
    BrsType,
    ValueKind,
    BrsString,
    BrsBoolean,
    BrsInvalid,
} from "brs-engine";
import { ChangeOperation, Node } from "./Node";
import { Field } from "./Field";
import { FieldKind, FieldModel } from "../SGTypes";
import { SGNodeType } from ".";
import { sgRoot } from "../SGRoot";
import { getBrsValueFromFieldType } from "../factory/NodeFactory";
import { toAssociativeArray } from "../factory/Serializer";

export class ContentNode extends Node {
    readonly defaultFields: FieldModel[] = [
        { name: "actors", type: "stringarray", hidden: true },
        { name: "actor", type: "string", hidden: true },
        { name: "adaptiveMaxStartBitrate", type: "integer", hidden: true },
        { name: "adaptiveMinStartBitrate", type: "integer", hidden: true },
        { name: "album", type: "string", hidden: true },
        { name: "artists", type: "stringarray", hidden: true },
        { name: "artist", type: "string", hidden: true },
        { name: "audioBlacklist", type: "string", hidden: true },
        { name: "audioFormat", type: "string", hidden: true },
        { name: "audioLanguageSelected", type: "string", hidden: true },
        { name: "audioPIDPref", type: "integer", hidden: true },
        { name: "audioWhitelist", type: "string", hidden: true },
        { name: "bookmarkPosition", type: "integer", hidden: true },
        { name: "captionBlacklist", type: "string", hidden: true },
        { name: "captionWhitelist", type: "string", hidden: true },
        { name: "categories", type: "stringarray", hidden: true },
        { name: "category", type: "string", hidden: true },
        { name: "cdnConfig", type: "array", hidden: true },
        { name: "clipEnd", type: "float", hidden: true },
        { name: "clipStart", type: "float", hidden: true },
        { name: "closedCaptions", type: "boolean", hidden: true },
        { name: "color", type: "string", hidden: true },
        { name: "compositionMode", type: "string", hidden: true },
        { name: "contentClassifier", type: "string", hidden: true }, // Introduced in OS 13.0
        { name: "contentType", type: "string", hidden: true },
        { name: "description", type: "string", hidden: true },
        { name: "directors", type: "stringarray", hidden: true },
        { name: "director", type: "string", hidden: true },
        { name: "drmHttpCertificatesFile", type: "string", hidden: true },
        { name: "drmHttpCookies", type: "stringarray", hidden: true },
        { name: "drmHttpHeaders", type: "stringarray", hidden: true },
        { name: "drmHttpSendClientCertificate", type: "boolean", hidden: true },
        { name: "drmParams", type: "assocarray", hidden: true },
        { name: "encodingKey", type: "string", hidden: true },
        { name: "encodingType", type: "string", hidden: true },
        { name: "episodeNumber", type: "string", hidden: true },
        { name: "fhdBifUrl", type: "string", hidden: true },
        { name: "fhdPosterUrl", type: "string", hidden: true },
        { name: "filterCodecProfiles", type: "boolean", hidden: true },
        { name: "forwardDashQueryStringParams", type: "boolean", hidden: true },
        { name: "forwardQueryStringParams", type: "boolean", hidden: true },
        { name: "frameRate", type: "integer", hidden: true },
        { name: "fullHD", type: "boolean", hidden: true },
        { name: "hdBackgroundImageUrl", type: "string", hidden: true },
        { name: "hdBifUrl", type: "string", hidden: true },
        { name: "hdBranded", type: "boolean", hidden: true },
        { name: "hdGridPosterUrl", type: "string", hidden: true },
        { name: "hdListItemIconSelectedUrl", type: "string", hidden: true },
        { name: "hdListItemIconUrl", type: "string", hidden: true },
        { name: "hdPosterUrl", type: "string", hidden: true },
        { name: "hideIcon", type: "boolean", hidden: true },
        { name: "httpCertificatesFile", type: "string", hidden: true },
        { name: "httpCookies", type: "stringarray", hidden: true },
        { name: "httpHeaders", type: "stringarray", hidden: true },
        { name: "httpSendClientCertificate", type: "boolean", hidden: true },
        { name: "ignoreStreamErrors", type: "boolean", hidden: true },
        { name: "isHD", type: "boolean", hidden: true },
        { name: "length", type: "integer", hidden: true },
        { name: "live", type: "boolean", hidden: true },
        { name: "liveBoundsPauseBehavior", type: "string", hidden: true },
        { name: "maxBandwidth", type: "integer", hidden: true },
        { name: "minBandwidth", type: "integer", hidden: true },
        { name: "numEpisodes", type: "integer", hidden: true },
        { name: "playDuration", type: "integer", hidden: true },
        { name: "playStart", type: "integer", hidden: true },
        { name: "preferredAudioCodec", type: "string", hidden: true },
        { name: "programID", type: "string", hidden: true },
        { name: "rating", type: "string", hidden: true },
        { name: "releaseDate", type: "string", hidden: true },
        { name: "sdBackgroundImageUrl", type: "string", hidden: true },
        { name: "sdBifUrl", type: "string", hidden: true },
        { name: "sdGridPosterUrl", type: "string", hidden: true },
        { name: "sdListItemIconSelectedUrl", type: "string", hidden: true },
        { name: "sdListItemIconUrl", type: "string", hidden: true },
        { name: "sdPosterUrl", type: "string", hidden: true },
        { name: "shortDescriptionLine1", type: "string", hidden: true },
        { name: "shortDescriptionLine2", type: "string", hidden: true },
        { name: "sourceRect", type: "assocarray", hidden: true },
        { name: "starRating", type: "integer", hidden: true },
        { name: "stream", type: "assocarray", hidden: true },
        { name: "streamBitrates", type: "intarray", hidden: true },
        { name: "streamContentIDs", type: "stringarray", hidden: true },
        { name: "streamFormat", type: "string", hidden: true },
        { name: "streamQualities", type: "stringarray", hidden: true },
        { name: "streams", type: "assocarray", hidden: true },
        { name: "streamStartTimeOffset", type: "integer", hidden: true },
        { name: "streamStickyHttpRedirects", type: "boolarray", hidden: true },
        { name: "streamUrls", type: "stringarray", hidden: true },
        { name: "subtitleColor", type: "string", hidden: true },
        { name: "subtitleConfig", type: "assocarray", hidden: true },
        { name: "subtitleTracks", type: "array", hidden: true },
        { name: "subtitleUrl", type: "string", hidden: true },
        { name: "switchingStrategy", type: "string", hidden: true },
        { name: "targetRect", type: "assocarray", hidden: true },
        { name: "targetRotation", type: "float", hidden: true },
        { name: "targetTranslation", type: "assocarray", hidden: true },
        { name: "text", type: "string", hidden: true },
        { name: "textAttrs", type: "assocarray", hidden: true },
        { name: "textOverlayBody", type: "string", hidden: true },
        { name: "textOverlayUL", type: "string", hidden: true },
        { name: "textOverlayUR", type: "string", hidden: true },
        { name: "title", type: "string", hidden: true },
        { name: "secondaryTitle", type: "string", hidden: true }, // Introduced in OS 11.5
        { name: "titleSeason", type: "string", hidden: true },
        { name: "trackIDAudio", type: "string", hidden: true },
        { name: "trackIDSubtitle", type: "string", hidden: true },
        { name: "trackIDVideo", type: "string", hidden: true },
        { name: "url", type: "string", hidden: true },
        { name: "userStarRating", type: "integer", hidden: true },
        { name: "videoDisableUI", type: "boolean", hidden: true },
        { name: "watched", type: "boolean", hidden: true },
        { name: "hdSmallIconUrl", type: "string", hidden: true },
    ];

    /**
     * This creates an easy way to track whether a field is a metadata field or not.
     * The reason to keep track is because metadata fields should print out in all caps.
     */
    private readonly parentFields = new Set<Field>();
    /**
     * True while this node is notifying its parentFields, to break re-entrant cascades.
     *
     * A field-change observer commonly writes back into the same ContentNode (e.g. a grid
     * item's `itemContent` onChange handler doing `m.top.itemContent.title = ...`). That write
     * re-enters `setValue`, which would propagate to the same parentFields again, re-running the
     * observer, and so on. Since `Field.notifyObservers` dispatches synchronously (depth-first,
     * to preserve observer ordering and legitimate sequential re-notifications — see #943), this
     * self-cascade grows the call stack until it overflows (#904, and the JellyRock homescreen
     * "HomeItem.itemContent": Maximum call stack size exceeded). Guarding re-entry on the same
     * node breaks the cascade flat while leaving cross-node parentField propagation intact.
     */
    private propagating = false;
    /** A change the fields holding this node have not been notified of yet (see `holdersBehind`). */
    private unnotifiedChange = false;

    constructor(readonly name: string = SGNodeType.ContentNode) {
        super([], name);
        this.setExtendsType(SGNodeType.ContentNode, SGNodeType.Node);

        this.registerDefaultFields(this.defaultFields);
    }

    /** @override — registers the base node methods, then overrides the AA-style introspection ones. */
    protected buildMethods() {
        super.buildMethods();
        this.overrideMethods([this.count, this.keys, this.items, this.hasField, this.doesExist]);
    }

    private getVisibleFields() {
        let fields = this.getNodeFields();
        return Array.from(fields).filter(([key, value]) => !value.isHidden());
    }

    /** @override */
    setValue(index: string, value: BrsType, alwaysNotify?: boolean, kind?: FieldKind, sync?: boolean) {
        this.notified = false;
        super.setValue(index, value, alwaysNotify, kind, sync);
        // Propagate changes notification to parent fields
        if (this.notified) {
            this.notifyParentFields();
        }
    }

    /** @override */
    appendChildToParent(child: BrsType): boolean {
        let success = false;
        let added = false;
        let appendedIndex: number | null = null;
        if (child instanceof Node && child.isSelfOrAncestorOf(this)) {
            return false;
        }
        if (child instanceof ContentNode) {
            success = true;
            const existingIndex = this.children.indexOf(child);
            if (existingIndex >= 0) {
                // Re-appending an existing child MOVES it to the end (device behavior): apps
                // reorder list content this way — e.g. append a new entry, then re-append an
                // existing one so it becomes the last option.
                if (existingIndex !== this.children.length - 1) {
                    this.children.splice(existingIndex, 1);
                    this.recordChildChange("remove", existingIndex, existingIndex);
                    appendedIndex = this.children.length;
                    this.children.push(child);
                    added = true;
                }
            } else {
                this.detachFromCurrentParent(child);
                appendedIndex = this.children.length;
                this.children.push(child);
                child.setNodeParent(this);
                added = true;
            }
        } else if (child instanceof Node || child instanceof BrsInvalid) {
            success = true;
            appendedIndex = this.children.length;
            this.children.push(BrsInvalid.Instance);
            added = true;
        }
        this.changed ||= success;
        if (added && appendedIndex !== null) {
            this.makeDirty();
            this.recordChildChange("add", appendedIndex);
            // Propagate changes notification to parent fields
            this.notifyParentFields();
        }
        return success;
    }

    /**
     * Whether this node changed since the fields holding it were last notified. An item component
     * holding the node has seen every change that `notifyParentFields` delivered, so a list gives
     * it the content again only for this one (DEVICE-MEASURED, `rowlist-content-rewrite-probe`: a
     * write notifies the item's itemContent observer once).
     */
    get holdersBehind(): boolean {
        return this.changed && this.unnotifiedChange;
    }

    /**
     * Notifies the observers of every field that holds this ContentNode, so parent nodes react
     * to changes within their content. Guarded against re-entry on the same node: an observer
     * that mutates this same ContentNode would otherwise re-trigger propagation synchronously
     * and overflow the call stack (see {@link propagating}).
     *
     * Notification also crosses thread boundaries. On a device the parent field's port observer is
     * the *same* native port the task is waiting on, so mutating content held by an observed field
     * wakes that task no matter which thread performed the mutation. Here the task holds its own
     * copy of the node, so the render thread has to push the change over — the same fan-out
     * `Node.setValue` performs, which this path bypasses because it starts from a field rather than
     * from the node that holds it.
     */
    private notifyParentFields() {
        if (this.propagating || this.parentFields.size === 0) {
            return;
        }
        this.propagating = true;
        // Cleared first, so a write an observer makes during the loop counts as unnotified.
        this.unnotifiedChange = false;
        try {
            for (const field of this.parentFields) {
                field.notifyObservers();
                field.getContainer()?.heldContentChanged(field);
                // No-op off the render thread and when no task port-observes the field, so a purely
                // local content update pays only the (short) walk over the active task list.
                field.getContainer()?.fanOutFieldToObservingTasks(field.getName().toLowerCase());
            }
        } finally {
            this.propagating = false;
        }
    }

    /** @override Also tells each node holding this content that its children changed. */
    protected recordChildChange(operation: ChangeOperation, index1: number, index2?: number) {
        super.recordChildChange(operation, index1, index2);
        for (const field of this.parentFields) {
            field.getContainer()?.contentChildrenChanged(field);
        }
    }

    addParentField(parentField: Field) {
        this.parentFields.add(parentField);
    }

    removeParentField(parentField: Field) {
        this.parentFields.delete(parentField);
    }

    /**
     * Replaces a metadata field with the one an XML interface declares under its name, as a device does: with the
     * declared type, and no longer a built-in field, so declaring it again in a derived component is a duplicate.
     */
    replaceField(fieldName: string, type: string, alwaysNotify: boolean) {
        const kind = FieldKind.fromString(type);
        if (kind) {
            const field = new Field(fieldName, getBrsValueFromFieldType(type), kind, alwaysNotify);
            field.setContainer(this);
            this.fields.set(fieldName.toLowerCase(), field);
        }
    }

    /** @override */
    getElements() {
        return this.getVisibleFields()
            .map(([key, value]) => key)
            .sort()
            .map((key) => new BrsString(key));
    }

    /** @override */
    getValues() {
        return this.getVisibleFields()
            .sort(([keyA], [keyB]) => {
                if (keyA < keyB) return -1;
                if (keyA > keyB) return 1;
                return 0;
            })
            .map(([, field]) => field.getValue());
    }

    /**
     * @override
     * Returns the number of visible fields in the node.
     */
    protected get count(): Callable {
        return new Callable("count", {
            signature: {
                args: [],
                returns: ValueKind.Int32,
            },
            impl: (interpreter: Interpreter) => {
                const remote = this.rendezvousCall(interpreter, "count");
                if (remote !== undefined) {
                    return remote;
                }
                return new Int32(this.getVisibleFields().length);
            },
        });
    }

    /**
     * @override
     * Returns an array of visible keys from the node in lexicographical order.
     */
    protected get keys(): Callable {
        return new Callable("keys", {
            signature: {
                args: [],
                returns: ValueKind.Object,
            },
            impl: (interpreter: Interpreter) => {
                const remote = this.rendezvousCall(interpreter, "keys");
                if (remote !== undefined) {
                    return remote;
                }
                return new RoArray(this.getElements());
            },
        });
    }

    /**
     * @override
     * Returns an array of visible values from the node in lexicographical order.
     */
    protected get items(): Callable {
        return new Callable("items", {
            signature: {
                args: [],
                returns: ValueKind.Object,
            },
            impl: (interpreter: Interpreter) => {
                const remote = this.rendezvousCall(interpreter, "items");
                if (remote !== undefined) {
                    return remote;
                }
                return new RoArray(
                    this.getElements().map((key: BrsString) => {
                        return toAssociativeArray({ key: key, value: this.get(key) });
                    })
                );
            },
        });
    }

    /**
     * @override
     * Returns true if the field exists. Marks the field as not hidden.
     */
    protected get hasField(): Callable {
        return new Callable("hasField", {
            signature: {
                args: [new StdlibArgument("fieldname", ValueKind.String)],
                returns: ValueKind.Boolean,
            },
            impl: (interpreter: Interpreter, fieldname: BrsString) => {
                const remote = this.rendezvousCall(interpreter, "hasField", [fieldname]);
                if (remote !== undefined) {
                    return remote;
                }
                return BrsBoolean.from(this.exposeField(fieldname.getValue()));
            },
        });
    }

    /**
     * @override
     * Returns true if the field exists. Marks the field as not hidden.
     */
    protected get doesExist(): Callable {
        return new Callable("doesExist", {
            signature: {
                args: [new StdlibArgument("str", ValueKind.String)],
                returns: ValueKind.Boolean,
            },
            impl: (interpreter: Interpreter, str: BrsString) => {
                const remote = this.rendezvousCall(interpreter, "doesExist", [str]);
                if (remote !== undefined) {
                    return remote;
                }
                return BrsBoolean.from(this.exposeField(str.getValue()));
            },
        });
    }

    /**
     * Whether the node has the field. resolveField materializes a not-yet-touched hidden default from the class
     * spec, so a metadata field (e.g. "title") reports as present and becomes visible.
     */
    private exposeField(fieldName: string): boolean {
        const field = this.resolveField(fieldName.toLowerCase());
        field?.setHidden(false);
        return field !== undefined;
    }

    /**
     * Marks this node as dirty and notifies the SceneGraph root.
     */
    protected makeDirty() {
        this.changed = true;
        this.unnotifiedChange = true;
        this.markSubtreeStale();
        // Propagate the dirty flag up to the content root so an ancestor ArrayGrid/TimeGrid
        // re-parses its model when a descendant ContentNode changes. This must happen on any
        // thread — in particular for mutations applied on the render thread on behalf of a Task
        // (rendezvous), where inTaskThread() is false but the parent grid still needs to refresh.
        // A content tree hangs off a FIELD (it is not parented into the render tree), so the
        // stale walk above never reaches the render node consuming it — hop through the root's
        // parent fields to their containers (the grid/label holding the content) so a pruned
        // layout refresh re-descends into that consumer.
        const root = this.parent instanceof Node ? this.findRootNode() : this;
        root.changed = true;
        // parentFields may be undefined here: the base Node constructor writes fields
        // (setValueSilent → makeDirty) before this subclass's field initializers run.
        if (root instanceof ContentNode && root.parentFields) {
            for (const field of root.parentFields) {
                field.getContainer()?.markSubtreeStale();
            }
        }
        sgRoot.makeDirty();
    }
}
