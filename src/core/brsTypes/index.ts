import { ValueKind, BrsInvalid, BrsBoolean, BrsString, Uninitialized, BrsValue, Comparable } from "./BrsType";
import { isUnboxable } from "./Boxing";
import { RoArray } from "./components/RoArray";
import { RoAssociativeArray } from "./components/RoAssociativeArray";
import { RoList } from "./components/RoList";
import { RoByteArray } from "./components/RoByteArray";
import { Int32 } from "./Int32";
import { Int64 } from "./Int64";
import { Float } from "./Float";
import { Double } from "./Double";
import { hasNegativeSign } from "./BrsNumber";
import { Callable } from "./Callable";
import { BrsCollection, BrsComponent, BrsIterable } from "./components/BrsComponent";
import { RoString } from "./components/RoString";
import { BrsInterface } from "./interfaces/BrsInterface";
import { RoPath } from "./components/RoPath";
import { RoInt } from "./components/RoInt";
import { RoFloat } from "./components/RoFloat";
import { RoDouble } from "./components/RoDouble";
import { RoLongInteger } from "./components/RoLongInteger";
import { RoBoolean } from "./components/RoBoolean";
import { RoURLEvent } from "./events/RoURLEvent";
import { RoUniversalControlEvent } from "./events/RoUniversalControlEvent";
import { ISGNode } from "../extensions";
import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import customParseFormat from "dayjs/plugin/customParseFormat";

dayjs.extend(utc);
dayjs.extend(customParseFormat);
// BrightScript Type exports
export * from "./BrsType";
export { hasNegativeSign } from "./BrsNumber";
export * from "./Int32";
export * from "./Int64";
export * from "./Float";
export * from "./Double";
export * from "./Boxing";
export * from "./Callable";
export * from "./Coercion";
export * from "./interfaces/BrsInterface";
export * from "./interfaces/IfArray";
export * from "./interfaces/IfDraw2D";
export * from "./interfaces/IfEnum";
export * from "./interfaces/IfHttpAgent";
export * from "./interfaces/IfList";
export * from "./interfaces/IfMessagePort";
export * from "./interfaces/IfSocket";
export * from "./interfaces/IfToStr";
export * from "./components/BrsComponent";
export * from "./components/RoArray";
export * from "./components/RoByteArray";
export * from "./components/RoEVPCipher";
export * from "./components/RoEVPDigest";
export * from "./components/RoHMAC";
export * from "./components/RoDeviceCrypto";
export * from "./components/RoDSA";
export * from "./components/RoRSA";
export * from "./components/RoAudioGuide";
export * from "./components/RoTextToSpeech";
export * from "./components/RoMicrophone";
export * from "./components/RoList";
export * from "./components/RoAssociativeArray";
export * from "./components/RoDateTime";
export * from "./components/RoTimespan";
export * from "./components/BrsObjects";
export * from "./components/RoFunction";
export * from "./components/RoRegex";
export * from "./components/RoString";
export * from "./components/RoBitmap";
export * from "./components/AnimatedFrameSource";
export * from "./components/RoAnimatedImage";
export * from "./components/RoRegion";
export { sweepIdleTints } from "./components/TintCache";
export * from "./components/RoScreen";
export * from "./components/RoSprite";
export * from "./components/RoCompositor";
export * from "./components/RoImageMetadata";
export * from "./components/RoMessagePort";
export * from "./components/RoFontRegistry";
export * from "./components/RoFont";
export * from "./components/RoXMLElement";
export * from "./components/RoXMLList";
export * from "./components/RoBoolean";
export * from "./components/RoDouble";
export * from "./components/RoFloat";
export * from "./components/RoInt";
export * from "./components/RoLongInteger";
export * from "./components/RoInvalid";
export * from "./components/RoAppInfo";
export * from "./components/RoAppManager";
export * from "./components/RoPath";
export * from "./components/RoURLTransfer";
export * from "./components/RoHttpAgent";
export * from "./components/RoAudioPlayer";
export * from "./components/RoAudioResource";
export * from "./components/RoAudioMetadata";
export * from "./components/RoVideoPlayer";
export * from "./components/RoInput";
export * from "./components/RoSystemLog";
export * from "./components/RoLocalization";
export * from "./components/RoRegistry";
export * from "./components/RoRegistrySection";
export * from "./components/RoDeviceInfo";
export * from "./components/RoRemoteInfo";
export * from "./components/RoAppMemoryMonitor";
export * from "./components/RoFileSystem";
export * from "./components/RoChannelStore";
export * from "./components/RoSocketAddress";
export * from "./components/RoStreamSocket";
export * from "./components/RoDataGramSocket";
export * from "./components/RoWebSocket";
export * from "./components/RoTextureRequest";
export * from "./components/RoTextureManager";
export * from "./components/RoUtils";
export * from "./events/BrsEvent";
export * from "./events/RoURLEvent";
export * from "./events/RoSSEvent";
export * from "./events/RoSocketEvent";
export * from "./events/RoWebSocketEvent";
export * from "./events/RoInputEvent";
export * from "./events/RoAudioPlayerEvent";
export * from "./events/RoVideoPlayerEvent";
export * from "./events/RoSystemLogEvent";
export * from "./events/RoDeviceInfoEvent";
export * from "./events/RoChannelStoreEvent";
export * from "./events/RoUniversalControlEvent";

/**
 * Determines whether or not the given value is a number.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` is a numeric value, otherwise `false`.
 */
export function isBrsNumber(value: BrsType): value is BrsNumber {
    return value instanceof Int32 || value instanceof Int64 || value instanceof Float || value instanceof Double;
}

export const NumberKinds = new Set([ValueKind.Int32, ValueKind.Float, ValueKind.Double, ValueKind.Int64]);

/**
 * Checks if a ValueKind represents a numeric type.
 * @param kind ValueKind to check
 * @returns True if the kind is a numeric type, false otherwise
 */
export function isNumberKind(kind: ValueKind): boolean {
    return NumberKinds.has(kind);
}

export const PrimitiveKinds = new Set([
    ValueKind.Uninitialized,
    ValueKind.Invalid,
    ValueKind.Boolean,
    ...NumberKinds,
    ValueKind.String,
    ValueKind.Callable,
]);

/**
 * Determines whether or not the given value is a string.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` is a string, otherwise `false`.
 */
export function isBrsString(value: BrsType): value is BrsString | RoString {
    return value?.kind === ValueKind.String || value instanceof RoString;
}

/**
 * Determines whether or not the given value is a boolean.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` if a boolean, otherwise `false`.
 */
export function isBrsBoolean(value: BrsType): value is BrsBoolean | RoBoolean {
    return value?.kind === ValueKind.Boolean || value instanceof RoBoolean;
}

/**
 * Determines whether or not the given value is a BrightScript callable.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` is a Callable value, otherwise `false`.
 */
export function isBrsCallable(value: BrsType): value is Callable {
    return value?.kind === ValueKind.Callable;
}

/**
 * Determines whether or not the given value is a BrightScript collection type.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` is a collection type, otherwise `false`.
 */

export function isCollection(value: BrsType): value is BrsType & BrsCollection {
    return "get" in value && "getElements" in value && "set" in value;
}

/**
 * Determines whether or not the provided value is an instance of a iterable BrightScript type.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` can be iterated across, otherwise `false`.
 */
export function isIterable(value: BrsType): value is BrsType & BrsIterable {
    return (
        "get" in value &&
        "getElements" in value &&
        "set" in value &&
        "hasNext" in value &&
        "getNext" in value &&
        "resetNext" in value &&
        "updateNext" in value
    );
}

/**
 * Determines whether or not the given value can be compared as a number.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` can be compared as a number, otherwise `false`.
 */
export function isNumberComp(value: BrsType): value is BrsType & Comparable {
    return isBrsNumber(value) || isBoxedNumber(value) || value instanceof RoUniversalControlEvent;
}

/**
 * Determines whether or not the given value can be compared as a string.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` can be compared as a string, otherwise `false`.
 */
export function isStringComp(value: BrsType): value is BrsString & Comparable {
    return isBrsString(value) || value instanceof RoPath || value instanceof RoURLEvent;
}

/**
 * Determines whether or not the given value is a BrightScript boxed number.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` is a boxed number, otherwise `false`.
 */
export function isBoxedNumber(value: BrsType | BrsComponent): value is BoxedNumber {
    return (
        value instanceof RoInt ||
        value instanceof RoFloat ||
        value instanceof RoDouble ||
        value instanceof RoLongInteger
    );
}

/** The set of BrightScript numeric types. */
export type BrsNumber = Int32 | Int64 | Float | Double;

/** The set of BrightScript boxed numeric types. */
export type BoxedNumber = RoInt | RoFloat | RoDouble | RoLongInteger;

/**
 * Determines whether or not the given value can be converted to a number.
 * @param value the BrightScript value in question.
 * @returns `true` if `value` can be converted to a number, otherwise `false`.
 */
export function isAnyNumber(value: BrsType): value is BrsNumber | BoxedNumber {
    return isBrsNumber(value) || isBoxedNumber(value);
}

/**
 * Unboxes a boxed number (roInt/roFloat/roDouble/roLongInteger) to its intrinsic value.
 * @param value the BrightScript value in question.
 * @returns the intrinsic number, or `value` when it is not a boxed number.
 */
export function unboxIfNumber(value: BrsType): BrsType {
    return value.kind === ValueKind.Object && isBoxedNumber(value) ? value.unbox() : value;
}

/**
 * The result of a numeric operation with the NaN sign a Roku device gives: a NaN that an operation creates from
 * non-NaN operands (`Sqr(-1)`, `inf - inf`) has no sign, while the host CPU may set it (x86 does); a NaN operand's
 * sign carries through, as on the device.
 * @param result the result of the operation.
 * @param operands the operation's operands.
 * @returns `result`, or a positive NaN of the same type when the operation created a negative NaN.
 */
export function deviceNaN<T extends BrsType>(result: T, ...operands: BrsType[]): T {
    if (
        (result instanceof Float || result instanceof Double) &&
        Number.isNaN(result.getValue()) &&
        hasNegativeSign(result.getValue()) &&
        !operands.some(
            (operand) => isBrsNumber(operand) && operand.kind !== ValueKind.Int64 && Number.isNaN(operand.getValue())
        )
    ) {
        return (result instanceof Float ? new Float(Number.NaN) : new Double(Number.NaN)) as T;
    }
    return result;
}

/**
 * The element index a numeric value selects in an array-like container: `Float`/`Double` indexes are
 * truncated (NaN is 0) and a `LongInteger` keeps only its low 32 bits, as on a Roku device.
 * @param value the BrightScript value used as an index.
 * @returns the index, or `undefined` if `value` is not a number.
 */
export function toArrayIndex(value: BrsType): number | undefined {
    if (isBoxedNumber(value)) {
        value = value.unbox();
    }
    switch (value.kind) {
        case ValueKind.Int32:
            return value.getValue();
        case ValueKind.Int64:
            return value.getValue().low;
        case ValueKind.Float:
        case ValueKind.Double:
            // NaN reads as 0, as on a device; `|| 0` also turns -0 into 0.
            return Math.trunc(value.getValue()) || 0;
        default:
            return undefined;
    }
}

/**
 * The set of all comparable BrightScript types. Only primitive (i.e. intrinsic * and unboxed)
 * BrightScript types are comparable to each other.
 */
export type BrsPrimitive = BrsInterface | BrsInvalid | BrsBoolean | BrsString | BrsNumber;

// this is getting weird - we need a lesThan and greaterThan function?!
export type AllComponents = { kind: ValueKind.Object } & BrsComponent & BrsValue;

/** The set of all supported types in BrightScript. */
export type BrsType = BrsPrimitive | Callable | AllComponents | Uninitialized;

/**
 * Checks if a value is a BrightScript type.
 * @param value Value to check
 * @returns True if the value is a BrsType, false otherwise
 */
export function isBrsType(value: any): value is BrsType {
    return (
        isBrsBoolean(value) ||
        isBrsString(value) ||
        isBrsNumber(value) ||
        value instanceof BrsInvalid ||
        value instanceof BrsComponent ||
        value instanceof BrsInterface ||
        value instanceof Callable ||
        value instanceof Uninitialized
    );
}

/** The valid ISO Date formats for roDateTime and roTimeSpan parsing */
export const ValidDateFormats = [
    "YYYY-MM-DDTHH:mm:ss.SSS[Z]",
    "YYYY-MM-DDTHH:mm:ss.SSS",
    "YYYY-MM-DDTHH:mm:ss[Z]",
    "YYYY-MM-DDTHH:mm:ss",
    "YYYY-MM-DDTHH:mm[Z]",
    "YYYY-MM-DDTHH:mm",
    "YYYY-MM-DDTHH[Z]",
    "YYYY-MM-DDTHH",
    "YYYY-MM-DDT",
    "YYYY-MM-DD[Z]",
    "YYYY-MM-DD",
    "YYYY-MM[Z]",
    "YYYY-MM",
    "YYYY[Z]",
    "YYYY",
];

/**
 * Normalizes an ISO 8601 date string for parsing with `ValidDateFormats`: a space date/time separator
 * becomes `T` (Roku documents "YYYY-MM-DD HH:MM:SS"), and a fractional second of any length is cut
 * or padded to milliseconds (e.g. the microseconds in "2026-11-27T00:30:00.000000Z").
 * @param value The date string to normalize
 * @returns The string in one of the `ValidDateFormats` shapes, when it was a variant of one
 */
function normalizeISO8601(value: string): string {
    return value
        .replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T")
        .replace(/(T\d{2}:\d{2}:\d{2})\.(\d+)/, (_match, time: string, fraction: string) => {
            return `${time}.${fraction.slice(0, 3).padEnd(3, "0")}`;
        });
}

/**
 * Parses an ISO 8601 date string (as UTC when it has no zone) in one of the `ValidDateFormats` shapes,
 * or a variant of one accepted by `normalizeISO8601`.
 * @param value The date string to parse
 * @returns The date as milliseconds from the Unix epoch, or `undefined` when the string is not a valid date
 */
export function parseISO8601(value: string): number | undefined {
    const parsed = dayjs(normalizeISO8601(value), ValidDateFormats, true).utc(true);
    return parsed.isValid() ? parsed.valueOf() : undefined;
}

/**
 * Interface for a flexible object with string keys and convertible values.
 * This is to be used to behave like and convert to a BrightScript Associative Array.
 */
export interface FlexObject {
    [key: string]: BrsConvertible | BrsConvertible[] | FlexObject | FlexObject[] | Map<string, any> | SharedArrayBuffer;
}

/**
 * A type that can be converted to a BrightScript type.
 */
export type BrsConvertible = boolean | number | string | BrsType | null | undefined;

/**
 * Converts a JavaScript object or Map to a RoAssociativeArray, converting each property or entry to the corresponding BrightScript type.
 * @param input The JavaScript object or Map to convert.
 * @param {boolean} cs Whether to return an AA as case sensitive.
 * @param {Map<string, Node>} nodeMap Optional map to track nodes by ID for resolving circular references.
 * @returns A RoAssociativeArray with the converted properties or entries.
 */
export function toAssociativeArray(
    input: Map<string, any> | FlexObject,
    cs?: boolean,
    nodeMap?: Map<string, ISGNode>
): RoAssociativeArray {
    const associativeArray = new RoAssociativeArray([], cs);
    if (input instanceof Map) {
        for (const [key, value] of input) {
            associativeArray.set(new BrsString(key), brsValueOf(value, cs, nodeMap), true);
        }
    } else if (typeof input === "object" && input !== null) {
        for (const key in input) {
            if (input.hasOwnProperty(key)) {
                associativeArray.set(new BrsString(key), brsValueOf(input[key], cs, nodeMap), true);
            }
        }
    } else {
        throw new Error(`Unsupported input type: ${typeof input}`);
    }
    return associativeArray;
}

/**
 * Converts a value to its representation as a BrsType. If no such
 * representation is possible, throws an Error.
 * @param {any} value Some value.
 * @param {boolean} cs Whether to return an AA as case sensitive.
 * @param {Map<string, Node>} nodeMap Optional map to track nodes by ID for resolving circular references.
 * @return {BrsType} The BrsType representation of `x`.
 * @throws {Error} If `x` cannot be represented as a BrsType.
 */
export function brsValueOf(value: any, cs?: boolean, nodeMap?: Map<string, ISGNode>): BrsType {
    if (value === null || value === undefined) {
        return BrsInvalid.Instance;
    }
    const maxInt = 0x80000000;
    const t: string = typeof value;
    switch (t) {
        case "boolean":
            return BrsBoolean.from(value);
        case "string":
            return new BrsString(value);
        case "number":
            if (Number.isInteger(value)) {
                return value >= -maxInt && value < maxInt ? new Int32(value) : new Int64(value);
            } else if (Number.isNaN(value)) {
                return new Float(value);
            }
            return value >= -3.4e38 && value <= 3.4e38 ? new Float(value) : new Double(value);
        case "object":
            return fromObject(value, cs, nodeMap);
        case "undefined":
            return Uninitialized.Instance;
        default:
            throw new Error(`brsValueOf not implemented for: ${value} <${t}>`);
    }
}

/**
 * Converts a JavaScript object to a BrsType.
 * Handles BrsTypes, null, Uint8Array, arrays, and plain objects.
 * @param obj JavaScript object to convert
 * @param cs Whether to return an AA as case sensitive
 * @param nodeMap Optional map to track nodes by ID for resolving circular references
 * @returns BrsType representation or Invalid if not transferable
 */
function fromObject(obj: any, cs?: boolean, nodeMap?: Map<string, ISGNode>): BrsType {
    if (isBrsType(obj)) {
        return obj;
    } else if (obj === null) {
        return BrsInvalid.Instance;
    } else if (obj instanceof Uint8Array) {
        return new RoByteArray(obj);
    } else if (Array.isArray(obj)) {
        return new RoArray(
            obj.map(function (el: any) {
                return brsValueOf(el, cs, nodeMap);
            })
        );
    }
    return toAssociativeArray(obj, cs, nodeMap);
}

/**
 * Converts a RoAssociativeArray to a JavaScript object.
 * Recursively converts each property to the corresponding JavaScript type.
 * @param associativeArray RoAssociativeArray to convert
 * @param deep Whether to perform deep conversion (defaults to true)
 * @returns JavaScript object with converted properties
 */
function fromAssociativeArray(associativeArray: RoAssociativeArray, deep: boolean = true): FlexObject {
    const result: FlexObject = {};

    for (const [key, value] of associativeArray.elements) {
        if (isUnboxable(value)) {
            result[key] = jsValueOf(value.unbox(), deep);
        } else {
            result[key] = jsValueOf(value, deep);
        }
    }

    return result;
}

/**
 * Converts a BrsType value to its representation as a JavaScript type.
 * @param {BrsType} value Some BrsType value.
 * @param {WeakSet<Node>} visitedNodes Optional set to track visited nodes for circular reference detection.
 * @return {any} The JavaScript representation of `x`.
 */
export function jsValueOf(value: BrsType, deep: boolean = true, visitedNodes?: WeakSet<ISGNode>): any {
    if (isUnboxable(value)) {
        value = value.unbox();
    }
    switch (value.kind) {
        case ValueKind.Invalid:
            return null;
        case ValueKind.Uninitialized:
            return undefined;
        case ValueKind.Boolean:
            return value.toBoolean();
        case ValueKind.String:
            return value.value;
        case ValueKind.Int32:
        case ValueKind.Float:
        case ValueKind.Double:
            return value.getValue();
        case ValueKind.Int64:
            return value.getValue().toNumber();
        case ValueKind.Interface:
        case ValueKind.Object:
            if (value instanceof RoArray || value instanceof RoList) {
                return value.elements.map((el) => jsValueOf(el, deep, visitedNodes));
            } else if (value instanceof RoByteArray) {
                return value.elements;
            } else if (value instanceof RoAssociativeArray) {
                return fromAssociativeArray(value, deep);
            } else if (value instanceof BrsComponent) {
                return { _component_: value.getComponentName() };
            } else if (value instanceof BrsInterface) {
                return { _interface_: value.getInterfaceName() };
            }
            break;
        case ValueKind.Callable:
            return { _callable_: value.name };
    }
}

/**
 * Checks if a string represents a number and returns its precision.
 * The precision is equivalent to the Number.toPrecision() parameter (total significant digits).
 * @param {string} str - The string to check
 * @returns {number | null} - The precision (significant digits count) or null if not a valid number
 */
export function getFloatingPointPrecision(str: string): number | null {
    // Remove leading/trailing whitespace
    const trimmed = str.trim();

    // Early return for empty string
    if (!trimmed) {
        return null;
    }
    // Check if it's a valid number format (including scientific notation)
    // More efficient regex that captures the parts we need
    const numberRegex = /^([+-]?)(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
    const numberMatch = numberRegex.exec(trimmed);
    if (!numberMatch) {
        return null;
    }
    const [, _sign, mantissa, exponent] = numberMatch;
    // Parse the number to ensure it's valid (but we already validated format)
    const num = Number.parseFloat(trimmed);
    if (!Number.isFinite(num)) {
        return null;
    }
    // Quick check for integer without decimal point or scientific notation
    if (!mantissa.includes(".") && !exponent) {
        return 0; // Integer numbers return precision 0
    }
    // For scientific notation, we only need to count digits in the mantissa
    // No need to convert to decimal form
    let workingStr = mantissa;
    // Count significant digits more efficiently
    let significantDigits = 0;
    let foundFirstNonZero = false;
    for (const char of workingStr) {
        if (char === ".") {
            continue; // Skip decimal point
        }

        if (char !== "0" || foundFirstNonZero) {
            significantDigits++;
            foundFirstNonZero = true;
        }
    }
    return significantDigits;
}
