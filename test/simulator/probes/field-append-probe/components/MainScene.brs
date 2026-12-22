' Order and values of what a Poster notifies when its uri is cleared or fails to load, then what `append` does with
' values of every kind on a field of every type. Starts after 6s so the console can reconnect after the launch.
'   PROBE|po|<case>|event|<field>=<value> now=<bitmapWidth>x<bitmapHeight> <loadStatus>
'   PROBE|ad|<append or addFields>|<argument>|<field>|<value> <type>|<field type>
'   PROBE|ap|<field type>|<way>|<value written>|<value after> <type after>|n=<observer calls>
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
        m.cases = posterCases()
        m.posters = []
        for each c in m.cases
            n = m.stage.createChild("Poster")
            n.id = c[0]
            n.failedBitmapUri = c[2]
            n.uri = c[1]
            m.posters.push(n)
        end for
    else if s = 8
        for each n in m.posters
            showPoster(n, "before")
            for each f in ["uri", "loadStatus", "bitmapWidth", "bitmapHeight", "bitmapMargins"]
                n.observeField(f, "onPoster")
            end for
        end for
    else if s >= 10 and s < 10 + 4 * m.cases.count()
        ' One case at a time: write, let it settle, report.
        i = Int((s - 10) / 4)
        if (s - 10) mod 4 = 0
            print "PROBE|po|"; m.cases[i][0]; "|write|"; show(m.cases[i][3])
            m.posters[i].uri = m.cases[i][3]
            showPoster(m.posters[i], "same step")
        else if (s - 10) mod 4 = 3
            showPoster(m.posters[i], "later")
        end if
    else
        p = s - 10 - 4 * m.cases.count()
        if p >= 0 and p < m.types.count()
            sweep(m.types[p])
        else if p = m.types.count()
            extras()
        else if p > m.types.count()
            m.ticker.control = "stop"
            print "PROBE|done"
        end if
    end if
end sub

' [case, first uri, failedBitmapUri, uri written later]
function posterCases() as object
    good = "pkg:/images/poster.png"
    failed = "pkg:/images/failed.png"
    return [["loaded-empty", good, "", ""], ["loaded-empty-failedBitmap", good, failed, ""], ["loaded-missing", good, "", "pkg:/images/missing.png"], ["loaded-missing-failedBitmap", good, failed, "pkg:/images/missing.png"], ["loaded-samesize", good, "", "pkg:/images/same-size.png"], ["failed-empty", "pkg:/images/missing.png", failed, ""], ["loaded-rejected", good, "", "1.png"]]
end function

sub onPoster(event as object)
    n = event.getRoSGNode()
    print "PROBE|po|"; n.id; "|event|"; event.getField(); "="; show(event.getData()); " now="; n.bitmapWidth; "x"; n.bitmapHeight; " "; show(n.loadStatus)
end sub

sub showPoster(n as object, label as string)
    print "PROBE|po|"; n.id; "|"; label; "|"; show(n.uri); " "; show(n.loadStatus); " bitmap="; n.bitmapWidth; "x"; n.bitmapHeight
end sub

' [field type, value before]
function fieldTypes() as object
    return [["integer", 5], ["longinteger", 5&], ["float", 2.5], ["double", 2.5#], ["time", 2.5#], ["boolean", true], ["string", "abc"], ["uri", "pkg:/a.png"], ["color", &hFF0000FF], ["assocarray", { a: 1 }], ["array", [9]], ["node", CreateObject("roSGNode", "ContentNode")], ["vector2d", [1, 2]], ["rect2d", [1, 2, 3, 4]], ["floatarray", [1.5]], ["intarray", [3]], ["boolarray", [true]], ["stringarray", ["x"]]]
end function

function writtenValues() as object
    return ["1", "-2", "1.5", " 1", "1 ", "0x10", "&h10", "1e2", "", "abc", "12abc", "true", "TRUE", "True", "false", "0", "#FF0000", 7, 7.5, 7.5#, 7&, true, false, {}, [1, 2], [], CreateObject("roSGNode", "Node"), invalid, "no", "trueabc", "[1,2]", "{}", "1.png", -2, -2.5]
end function

sub sweep(t as object)
    for each v in m.values
        for each way in ["append", "update"]
            node = CreateObject("roSGNode", "Node")
            node.addField("f", t[0], false)
            node.f = t[1]
            writeField(node, "f", v, way, t[0])
        end for
    end for
end sub

sub writeField(node as object, name as string, v as dynamic, way as string, label as string)
    m.fires = 0
    node.observeField(name, "onFire")
    fields = {}
    fields[name] = v
    err = ""
    try
        if way = "append"
            node.append(fields)
        else
            node.update(fields)
        end if
    catch e
        err = "|error=" + e.message
    end try
    after = node[name]
    print "PROBE|ap|"; label; "|"; way; "|"; show(v); "|"; show(after); " "; type(after); "|n="; m.fires; err
end sub

sub onFire()
    m.fires++
end sub

' Built-in fields, a field the node doesn't have, and a node as the argument.
sub extras()
    for each c in [["Label", "visible", "no"], ["Label", "visible", "false"], ["Label", "visible", 0], ["Label", "text", 5], ["Label", "width", "abc"], ["Label", "width", "120"], ["Rectangle", "color", "abc"], ["Rectangle", "color", "0xFF0000FF"], ["Poster", "uri", "1.png"], ["Poster", "uri", "pkg:/images/poster.png"], ["Poster", "uri", ""], ["Group", "translation", "[10,20]"], ["Group", "translation", [10, 20]]]
        for each way in ["append", "update"]
            node = m.stage.createChild(c[0])
            if c[0] = "Poster" then node.uri = "pkg:/images/same-size.png"
            writeField(node, c[1], c[2], way, c[0] + "." + c[1])
            if c[0] = "Poster" then showPoster(node, way + " same step")
            m.stage.removeChild(node)
        end for
    end for
    for each way in ["append", "addFields"]
        added(way, "AA")
        added(way, "node")
    end for
end sub

' What `append` and `addFields` do with fields the node has and with new ones, given an AA or a node.
sub added(way as string, from as string)
    node = CreateObject("roSGNode", "Node")
    node.addField("f", "boolean", false)
    node.f = true
    inner = CreateObject("roSGNode", "ContentNode")
    values = { f: false, F2: 7, text: "x", flag: true, list: [1, 2], map: { a: 1 }, child: inner, none: invalid, id: "changed" }
    source = values
    if from = "node"
        source = CreateObject("roSGNode", "Node")
        source.addField("f", "boolean", false)
        source.addField("F2", "integer", true)
        source.addField("text", "string", false)
        source.addField("color", "color", false)
        source.f = false
        source.F2 = 7
        source.text = "x"
        source.color = "0xFF0000FF"
        source.id = "changed"
    end if
    m.fires = 0
    node.observeField("f", "onFire")
    ret = "-"
    err = ""
    try
        if way = "append"
            node.append(source)
        else
            ret = show(node.addFields(source))
        end if
    catch e
        err = "|error=" + e.message
    end try
    print "PROBE|ad|"; way; "|"; from; "|ret="; ret; "|f="; show(node.f); "|id="; show(node.id); "|n="; m.fires; err
    types = node.getFieldTypes()
    for each name in ["F2", "text", "flag", "list", "map", "child", "none", "color"]
        if node.hasField(name)
            print "PROBE|ad|"; way; "|"; from; "|"; name; "|"; show(node[name]); " "; type(node[name]); "|"; show(types[name])
        else
            print "PROBE|ad|"; way; "|"; from; "|"; name; "|not added"
        end if
    end for
    ' Does the added field notify an equal value, and does it follow the source?
    if node.hasField("F2")
        m.fires = 0
        node.observeField("F2", "onFire")
        node.F2 = 7
        equal = m.fires
        if from = "node" then source.F2 = 9
        print "PROBE|ad|"; way; "|"; from; "|equal write n="; equal; "|after source write "; show(node.F2)
    end if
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
