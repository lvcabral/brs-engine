' Built-in features give the same result for a value and for its boxed form (what callFunc returns).
sub main()
    cases = [throwBoth, throwMessage, sortNumbers, sortBoxed, sortMixed, sortReverse, sortByNumber, bytePush, byteUnshift, byteIndex, byteSetEntry, bitmapSize, bitmapName, decodeVideo, decodeContainer, decodeAudio]
    for each check in cases
        print check(5, "abc", "aac"); "|"; check(box(5), box("abc"), box("aac"))
    end for
end sub

function throwBoth(i, s, _c)
    try
        throw { number: i, message: s }
    catch e
        return e.number.toStr() + " " + e.message
    end try
end function

function throwMessage(_i, s, _c)
    try
        throw { message: s }
    catch e
        return e.message
    end try
end function

function sortNumbers(i, _s, _c)
    a = [9, i, 7] : a.sort() : return formatJson(a)
end function

function sortBoxed(i, _s, _c)
    a = [i, 4, i, 3] : a.sort() : return formatJson(a)
end function

function sortMixed(i, s, _c)
    a = ["b", i, s, 7, true] : a.sort() : return formatJson(a)
end function

function sortReverse(i, _s, _c)
    a = [3, i, 7, 4] : a.sort("r") : return formatJson(a)
end function

function sortByNumber(i, _s, _c)
    a = [{ k: 9 }, { k: i }, { k: 7 }] : a.sortBy("k") : return formatJson(a)
end function

function bytePush(i, _s, _c)
    b = createObject("roByteArray") : b.push(i) : return b.toHexString()
end function

function byteUnshift(i, _s, _c)
    b = createObject("roByteArray") : b.push(1) : b.unshift(i) : return b.toHexString()
end function

function byteIndex(i, _s, _c)
    b = createObject("roByteArray") : b[1] = i : return b.toHexString()
end function

function byteSetEntry(i, _s, _c)
    b = createObject("roByteArray") : b.setEntry(1, i) : return b.toHexString()
end function

function bitmapSize(i, _s, _c)
    b = createObject("roBitmap", { width: i, height: i }) : return b.getWidth().toStr() + "x" + b.getHeight().toStr()
end function

function bitmapName(_i, s, _c)
    return createObject("roBitmap", { width: 1, height: 1, name: s }).getName()
end function

function decodeVideo(_i, s, _c)
    return createObject("roDeviceInfo").canDecodeVideo({ codec: s }).result.toStr()
end function

function decodeContainer(_i, s, _c)
    return createObject("roDeviceInfo").canDecodeVideo({ codec: "vp9", container: s }).result.toStr()
end function

function decodeAudio(_i, _s, c)
    return createObject("roDeviceInfo").canDecodeAudio({ codec: c }).result.toStr()
end function
