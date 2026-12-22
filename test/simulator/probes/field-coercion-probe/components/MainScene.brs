' Writes values of every kind to a field of every type, through each way to write a field, then clears the uri of
' Posters. Starts after 6s so the console can reconnect after the launch.
'   PROBE|cv|<field type>|<way>|<value written>|ret=<returned>|<value after> <type after>|n=<observer calls>
'   PROBE|po|<poster>|<label>|<uri> <loadStatus> bitmap=<w>x<h>
'   PROBE|ex|<node>.<field>|<way>|<value written>|ret=<returned>|<value after> <type after>|n=<observer calls>
sub init()
    m.stage = m.top.findNode("stage")
    m.ticker = m.top.findNode("ticker")
    m.ticker.observeField("fire", "onTick")
    m.step = -20
    m.ticker.control = "start"
end sub

sub onTick()
    m.step++
    s = m.step
    if s < 0 then return
    if s = 0
        print "PROBE|start"
        m.types = fieldTypes()
        m.values = writtenValues()
    else if s >= 1 and s <= m.types.count()
        sweep(m.types[s - 1])
    else
        p = s - m.types.count()
        if not posters(p)
            m.ticker.control = "stop"
            print "PROBE|done"
        end if
    end if
end sub

' [field type, value before]
function fieldTypes() as object
    return [["integer", 5], ["longinteger", 5&], ["float", 2.5], ["double", 2.5#], ["time", 2.5#], ["boolean", true], ["string", "abc"], ["uri", "pkg:/a.png"], ["color", &hFF0000FF], ["assocarray", { a: 1 }], ["array", [9]], ["node", CreateObject("roSGNode", "ContentNode")], ["vector2d", [1, 2]], ["rect2d", [1, 2, 3, 4]], ["floatarray", [1.5]], ["intarray", [3]], ["boolarray", [true]], ["stringarray", ["x"]]]
end function

function writtenValues() as object
    return ["1", "-2", "1.5", " 1", "1 ", "0x10", "&h10", "1e2", "", "abc", "12abc", "true", "TRUE", "True", "false", "0", "#FF0000", 7, 7.5, 7.5#, 7&, true, false, {}, [1, 2], [], CreateObject("roSGNode", "Node")]
end function

sub sweep(t as object)
    for each v in m.values
        for each way in ["index", "setField", "setFields", "update"]
            node = CreateObject("roSGNode", "Node")
            node.addField("f", t[0], false)
            node.f = t[1]
            m.fires = 0
            node.observeField("f", "onFire")
            ret = "-"
            if way = "index"
                node.f = v
            else if way = "setField"
                ret = show(node.setField("f", v))
            else if way = "setFields"
                ret = show(node.setFields({ f: v }))
            else
                node.update({ f: v })
            end if
            print "PROBE|cv|"; t[0]; "|"; way; "|"; show(v); "|ret="; ret; "|"; show(node.f); " "; type(node.f); "|n="; m.fires
        end for
    end for
end sub

sub onFire()
    m.fires++
end sub

' One poster step per tick. Returns false when there are no more.
function posters(p as integer) as boolean
    if p = 1
        ' p1 never had an image; p2/p3/p5 load one; p3/p1/p4 have a failed bitmap; p4 points at a missing file.
        m.p1 = poster("p1", 20, "", "pkg:/images/failed.png")
        m.p2 = poster("p2", 270, "pkg:/images/poster.png", "")
        m.p3 = poster("p3", 520, "pkg:/images/poster.png", "pkg:/images/failed.png")
        m.p4 = poster("p4", 770, "pkg:/images/missing.png", "pkg:/images/failed.png")
        m.p5 = poster("p5", 1020, "pkg:/images/poster.png", "")
    else if p = 5
        for each n in [m.p1, m.p2, m.p3, m.p4, m.p5]
            showPoster(n, "before")
            n.observeField("loadStatus", "onStatus")
        end for
        m.p1.uri = ""
        showPoster(m.p1, "empty, same step")
        m.p2.uri = ""
        showPoster(m.p2, "empty, same step")
        m.p3.uri = ""
        showPoster(m.p3, "empty, same step")
        m.p4.uri = ""
        showPoster(m.p4, "empty, same step")
        m.p5.uri = " "
        showPoster(m.p5, "space, same step")
    else if p = 9
        for each n in [m.p1, m.p2, m.p3, m.p4, m.p5]
            showPoster(n, "later")
        end for
        m.p2.uri = ""
        showPoster(m.p2, "empty again, same step")
    else if p = 13
        showPoster(m.p2, "empty again, later")
        print "PROBE|po|shot|p1 never loaded+failed, p2 loaded, p3 loaded+failed, p4 missing+failed, p5 loaded<-space"
    else if p = 14
        extras()
    else if p > 14
        return false
    end if
    return true
end function

function poster(id as string, x as integer, uri as string, failed as string) as object
    n = m.stage.createChild("Poster")
    n.id = id
    n.translation = [x, 200]
    n.width = 200
    n.height = 150
    n.failedBitmapUri = failed
    n.uri = uri
    label = m.stage.createChild("Label")
    label.translation = [x, 370]
    label.text = id
    return n
end function

sub onStatus(event as object)
    print "PROBE|po|"; event.getRoSGNode().id; "|event|"; show(event.getData())
end sub

sub showPoster(n as object, label as string)
    print "PROBE|po|"; n.id; "|"; label; "|"; show(n.uri); " "; show(n.loadStatus); " bitmap="; n.bitmapWidth; "x"; n.bitmapHeight
end sub

function show(value as dynamic) as string
    kind = LCase(type(value))
    if value = invalid then return "invalid"
    if kind = "rostring" or kind = "string" then return Chr(34) + value + Chr(34)
    if kind = "roarray"
        text = ""
        for each item in value
            text += "," + show(item)
        end for
        return "[" + Mid(text, 2) + "]"
    end if
    if kind = "roassociativearray"
        text = ""
        for each item in value.items()
            text += "," + item.key + "=" + show(item.value)
        end for
        return "{" + Mid(text, 2) + "}"
    end if
    if kind = "rosgnode" then return "<" + value.subtype() + ">"
    return value.toStr()
end function

' Edge cases: built-in fields, and strings the sweep doesn't write.
sub extras()
    colors = ["FF0000FF", "FF0000", "0xFF0000FF", "#FF000080", "0x80FF0000", "1", "", "abc", "true", "#", "0x"]
    cases = []
    for each v in colors
        cases.push(["Rectangle", "color", "color", v])
        cases.push(["Label", "color", "color", v])
        cases.push(["Node", "f", "color", v])
    end for
    for each v in ["0xFFFFFFFF", "4294967295", "-0x10", "+5", ".5", "0x", "1e", "1.5e1x", "trueabc", "true ", "-1.5"]
        cases.push(["Node", "f", "integer", v])
    end for
    for each v in ["0.0", "0x0", "trueabc", "true ", "yes", "-0"]
        cases.push(["Node", "f", "boolean", v])
    end for
    for each v in [-2, -2.5, "-2.5", 1e20]
        cases.push(["Node", "f", "time", v])
    end for
    for each t in ["intarray", "vector2d", "array", "assocarray", "rect2d", "stringarray", "floatarray"]
        for each v in ["[1,2]", "[1, 2, 3, 4]", "{}", "[]"]
            cases.push(["Node", "f", t, v])
        end for
    end for
    for each v in ["1.png", "pkg:/1.png", "1", "http://x/1.png", "0", "-"]
        cases.push(["Node", "f", "uri", v])
        cases.push(["Poster", "uri", "uri", v])
    end for
    for each v in ["[1,2]", "1", "abc", [1, 2], 5]
        cases.push(["Group", "translation", "vector2d", v])
    end for
    for each v in [5, true, "abc", "1"]
        cases.push(["Label", "text", "string", v])
        cases.push(["Label", "horizAlign", "string", v])
    end for
    for each c in cases
        for each way in ["index", "setField", "setFields", "update"]
            node = m.stage.createChild(c[0])
            if c[0] = "Node" then node.addField("f", c[2], false)
            m.fires = 0
            node.observeField(c[1], "onFire")
            ret = "-"
            if way = "index"
                node[c[1]] = c[3]
            else if way = "setField"
                ret = show(node.setField(c[1], c[3]))
            else if way = "setFields"
                fields = {}
                fields[c[1]] = c[3]
                ret = show(node.setFields(fields))
            else
                fields = {}
                fields[c[1]] = c[3]
                node.update(fields)
            end if
            after = node[c[1]]
            extra = ""
            if c[0] = "Poster" then extra = " " + show(node.loadStatus)
            print "PROBE|ex|"; c[0]; "."; c[1]; ":"; c[2]; "|"; way; "|"; show(c[3]); "|ret="; ret; "|"; show(after); " "; type(after); extra; "|n="; m.fires
            m.stage.removeChild(node)
        end for
    end for
end sub
