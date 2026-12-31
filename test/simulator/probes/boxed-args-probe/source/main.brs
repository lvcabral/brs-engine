' Calls built-in features with plain values and with the same values boxed (what callFunc and node fields
' hand out), and prints both results.
sub Main()
    sleep(6000) ' the host attaches to the console, which drops its clients on launch
    print "PROBE|start"
    m.screen = CreateObject("roScreen", true, 1280, 720)
    m.bmp = CreateObject("roBitmap", { width: 20, height: 20, alphaEnable: true })
    names = ["throwNumber", "throwMessage", "throwBoth", "throwString", "sort", "sortAll", "sortStrings", "sortMixed", "sortReverse", "sortBy", "sortByString", "join", "slice", "entries", "dimArray", "byteWrite", "byteUnshift", "byteIndex", "byteSetEntry", "byteAppend", "bitmapSize", "bitmapName", "region", "newArray", "newRegex", "newSection", "newPath", "newNode", "bitmapFile", "decodeVideo", "decodeVideoContainer", "decodeAudio", "aaKey", "aaLookup", "aaFromKeys", "list", "listSort", "format", "json", "jsonFlags", "toStrFormat", "isoFormat", "xmlAttr", "writeMulti", "animated", "drawColor", "textureRequest", "urlHeaders", "strings"]
    for each name in names
        print "PROBE|" + name + "|plain|" + runCase(name, 5, "abc")
        print "PROBE|" + name + "|boxed|" + runCase(name, Box(5), Box("abc"))
    end for
    print "PROBE|done"
end sub

function runCase(name as string, i as dynamic, s as dynamic) as string
    try
        return testCase(name, i, s)
    catch e
        return "ERR " + e.number.toStr() + " " + e.message
    end try
end function

function testCase(name as string, i as dynamic, s as dynamic) as string
    if name = "throwNumber" then throw { number: i }
    if name = "throwMessage" then throw { message: s }
    if name = "throwBoth" then throw { number: i, message: s }
    if name = "throwString" then throw s
    if name = "sort"
        a = [9, i, 7] : a.sort() : return FormatJson(a)
    else if name = "sortAll"
        a = [i, same(i, 3), same(i, 4)] : a.sort() : return FormatJson(a)
    else if name = "sortStrings"
        a = ["b", s, "a"] : a.sort() : return FormatJson(a)
    else if name = "sortMixed"
        a = ["b", i, { k: 1 }, s, 7, true] : a.sort() : return FormatJson(a)
    else if name = "sortReverse"
        a = [3, i, 7, 4] : a.sort("r") : return FormatJson(a)
    else if name = "sortBy"
        a = [{ k: 9 }, { k: i }, { k: 7 }] : a.sortBy("k") : return FormatJson(a)
    else if name = "sortByString"
        a = [{ k: "b" }, { k: s }, { k: "a" }] : a.sortBy("k") : return FormatJson(a)
    else if name = "join"
        return ["x", s].join(",")
    else if name = "slice"
        return FormatJson([1, 2, 3, 4, 5, 6, 7].slice(i))
    else if name = "entries"
        a = [1, 2, 3, 4, 5, 6, 7] : a.setEntry(i, 0) : a.delete(i) : return FormatJson(a) + a.getEntry(i).toStr()
    else if name = "dimArray"
        dim d[i] : return d.count().toStr() + "," + d.capacity().toStr()
    else if name = "byteWrite"
        b = CreateObject("roByteArray") : b.push(i) : return b.toHexString()
    else if name = "byteUnshift"
        b = CreateObject("roByteArray") : b.push(1) : b.unshift(i) : return b.toHexString()
    else if name = "byteIndex"
        b = CreateObject("roByteArray") : b[1] = i : return b.toHexString()
    else if name = "byteSetEntry"
        b = CreateObject("roByteArray") : b.setEntry(1, i) : return b.toHexString()
    else if name = "byteAppend"
        b = CreateObject("roByteArray") : b.append([1, i]) : return b.toHexString()
    else if name = "bitmapSize"
        b = CreateObject("roBitmap", { width: i, height: i, alphaEnable: true }) : return dims(b)
    else if name = "bitmapName"
        b = CreateObject("roBitmap", { width: 4, height: 4, name: s }) : return b.getName()
    else if name = "region"
        return dims(CreateObject("roRegion", m.bmp, i, i, i, i))
    else if name = "newArray"
        return CreateObject("roArray", i, false).capacity().toStr()
    else if name = "newRegex"
        return CreateObject("roRegex", s, "").isMatch("xabcx").toStr()
    else if name = "newSection"
        r = CreateObject("roRegistrySection", s) : r.write("k", "v") : v = r.read("k") : r.delete("k") : return v
    else if name = "newPath"
        return FormatJson(CreateObject("roPath", s).split())
    else if name = "newNode"
        t = "ContentNode" : if type(s) = "roString" and type(i) = "roInt" then t = Box(t)
        return CreateObject("roSGNode", t).subtype()
    else if name = "bitmapFile"
        f = "pkg:/images/anim.webp" : if type(i) = "roInt" then f = Box("pkg:/images/probe.png") else f = "pkg:/images/probe.png"
        return dims(CreateObject("roBitmap", f))
    else if name = "decodeVideo"
        return CreateObject("roDeviceInfo").canDecodeVideo({ codec: s }).result.toStr()
    else if name = "decodeVideoContainer"
        c = "mpeg4 avc" : if type(i) = "roInt" then c = Box(c)
        return CreateObject("roDeviceInfo").canDecodeVideo({ codec: c, container: s }).result.toStr()
    else if name = "decodeAudio"
        c = "aac" : if type(i) = "roInt" then c = Box(c)
        return CreateObject("roDeviceInfo").canDecodeAudio({ codec: c }).result.toStr()
    else if name = "aaKey"
        return ({ abc: "hit" })[s]
    else if name = "aaLookup"
        a = { abc: "hit" } : return a.lookup(s) + a.doesExist(s).toStr()
    else if name = "aaFromKeys"
        a = {} : a[s] = i : a.addReplace(s, i) : return FormatJson(a)
    else if name = "list"
        l = CreateObject("roList") : l.addTail(i) : l.addHead(s) : return FormatJson(l.toArray())
    else if name = "listSort"
        a = [CreateObject("roInt"), i, 2] : a.sort() : return FormatJson(a)
    else if name = "format"
        return "%d-%s".format(i, s)
    else if name = "json"
        return FormatJson(i) + FormatJson(s) + FormatJson(ParseJson(s))
    else if name = "jsonFlags"
        f = 1 : if type(i) = "roInt" then f = Box(f)
        return FormatJson({ k: s }, f)
    else if name = "toStrFormat"
        f = "%04d" : if type(i) = "roInt" then f = Box(f)
        return i.toStr(f)
    else if name = "isoFormat"
        f = "milliseconds" : if type(i) = "roInt" then f = Box(f)
        return CreateObject("roDateTime").toISOString(f).len().toStr()
    else if name = "xmlAttr"
        x = CreateObject("roXMLElement") : x.setName("a") : x.addAttribute(s, s) : x.setBody(s) : return x.genXML(false) + x@abc
    else if name = "writeMulti"
        r = CreateObject("roRegistrySection", "multi") : r.writeMulti({ k: s }) : v = r.read("k") : r.delete("k") : return v
    else if name = "animated"
        a = CreateObject("roAnimatedImage") : a.setContent({ uri: "pkg:/images/anim.webp", loadWidth: i, loadHeight: i })
        sleep(500)
        return dims(a)
    else if name = "drawColor"
        c = &h11223344 : if type(i) = "roInt" then c = Box(c)
        t = CreateObject("roBitmap", { width: 4, height: 4, alphaEnable: true })
        return t.drawObject(0, 0, m.bmp, c).toStr()
    else if name = "textureRequest"
        t = CreateObject("roTextureRequest", s) : t.setSize(i, i) : return type(t)
    else if name = "urlHeaders"
        u = CreateObject("roUrlTransfer") : return u.setHeaders({ h: s }).toStr() + u.escape(s)
    else if name = "strings"
        return s.left(i) + "|" + s.repeat(i) + "|" + s.padStart(i) + "|" + s.startsWith(s).toStr()
    end if
    return "?"
end function

function same(i as dynamic, n as integer) as dynamic
    if type(i) = "roInt" then return Box(n)
    return n
end function

function dims(o as object) as string
    if o = invalid then return "invalid"
    return o.getWidth().toStr() + "x" + o.getHeight().toStr()
end function
