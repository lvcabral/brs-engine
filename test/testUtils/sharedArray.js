/** Creates a control shared array filled with the "no data" sentinel (-1), as the hosts do. */
function newSharedArray(length) {
    return new Int32Array(new SharedArrayBuffer(length * Int32Array.BYTES_PER_ELEMENT)).fill(-1);
}

module.exports = { newSharedArray };
