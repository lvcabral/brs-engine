' Order and values of what a Poster notifies when its uri is cleared or fails to load, then what `append` does with
' values of every kind on a field of every type. Starts after 6s so the console can reconnect after the launch.
'   PROBE|po|<case>|event|<field>=<value> now=<bitmapWidth>x<bitmapHeight> <loadStatus>
'   PROBE|ad|<append or addFields>|<argument>|<field>|<value> <type>|<field type>
'   PROBE|bi|<append or addFields>|<node>.<field>|<before>|<value written>|ret=<returned>|<value after>|n=<observer calls>
'   PROBE|un|<append or addFields>|<node>.<field>|<value written>|<value after>
'   PROBE|to|<append or addFields>|<access before>|<title after writing "new">
'   PROBE|ot|<append or addFields>|<field>|<value written>|<value after> <type after>|<field type>
'   PROBE|li|<list>|<field of a drawn item>|<value after addFields>
'   PROBE|rd|<append or addFields>|<component>|...: metadata an XML interface redeclares, once or at two levels
'   PROBE|al|<append or addFields>|<access before>|<alias>|<value after>|<value of the child's field>
'   PROBE|ho|<append or addFields>|<fields written>|n=<times a field holding the ContentNode notified>
'   PROBE|rm|<fields removed>|ret=<returned>|<fields left>|<values after addFields>
'   PROBE|tk|<case>|ret=<returned>|<value the Task reads> <type>|again <second read>|<field type>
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
        else if p = m.types.count() + 1
            showLists()
        else if p = m.types.count() + 2
            declared()
        else if p = m.types.count() + 3
            startTask()
        else if p = m.types.count() + 10
            addToLists()
        else if p > m.types.count() + 10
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
        existing(way)
        untouched(way)
        touched(way)
        otherTypes(way)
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

' `append` and `addFields` on fields a node has by its type: a ContentNode's metadata (never written, or written
' before), other built-in nodes, a component's interface, and `m.global`.
sub existing(way as string)
    cases = [["ContentNode", "title", "new", invalid], ["ContentNode", "title", "new", "old"], ["ContentNode", "TITLE", "new", invalid], ["ContentNode", "HDPosterUrl", "pkg:/new.png", invalid], ["ContentNode", "url", "http://new", invalid], ["ContentNode", "url", "http://new", "http://old"], ["ContentNode", "length", 7, invalid], ["ContentNode", "length", "abc", invalid], ["ContentNode", "actors", ["a"], invalid], ["ContentNode", "live", true, invalid], ["ContentNode", "code", "c", invalid], ["ContentNode", "id", "new", invalid], ["ContentNode", "id", "new", "old"], ["Label", "text", "new", invalid], ["Label", "text", "new", "old"], ["Label", "visible", false, invalid], ["Poster", "uri", "pkg:/images/poster.png", invalid], ["Timer", "duration", 5, invalid], ["Declared", "plain", "new", invalid], ["Declared", "plain", "new", "old"], ["Declared", "count", 7, invalid], ["DeclaredContent", "title", "new", invalid], ["DeclaredContent", "extra", "new", invalid], ["global", "g1", "new", invalid], ["global", "g1", "newer", invalid]]
    for each c in cases
        name = c[1]
        if c[0] = "global"
            node = m.global
            name += way
        else
            node = CreateObject("roSGNode", c[0])
        end if
        if c[3] <> invalid then node[name] = c[3]
        had = node.hasField(name)
        listed = node.keys()
        inKeys = false
        for each k in listed
            if LCase(k) = LCase(name) then inKeys = true
        end for
        before = node[name]
        m.fires = 0
        node.observeField(name, "onFire")
        fields = {}
        fields[name] = c[2]
        ret = "-"
        if way = "append"
            node.append(fields)
        else
            ret = show(node.addFields(fields))
        end if
        print "PROBE|bi|"; way; "|"; c[0]; "."; name; "|before "; show(before); " hasField="; had; " inKeys="; inKeys; "|"; show(c[2]); "|ret="; ret; "|"; show(node[name]); "|n="; m.fires
    end for
end sub

' The same on nodes whose fields nothing read or wrote before.
sub untouched(way as string)
    for each c in [["ContentNode", { title: "new", HDPosterUrl: "pkg:/new.png", url: "http://new", length: 7, live: true, actors: ["a"], id: "new", code: "c" }], ["DeclaredContent", { title: "new", extra: "new", code: "c" }], ["Declared", { plain: "new", count: 7, visible: false }], ["Label", { text: "new", visible: false }]]
        node = CreateObject("roSGNode", c[0])
        addTo(node, way, c[1])
        for each item in c[1].items()
            print "PROBE|un|"; way; "|"; c[0]; "."; item.key; "|"; show(item.value); "|"; show(node[item.key])
        end for
    end for
end sub

' What makes a ContentNode's metadata field count as one the node has: does the same write after each access.
sub touched(way as string)
    for each touch in ["none", "hasField", "hasField other", "keys", "count", "items", "doesExist", "getFields", "getFieldTypes", "getField", "read", "read other", "observeField", "write", "write same", "setField", "setFields", "update", "addField", "threadInfo", "appendChild", "clone", "second add"]
        node = CreateObject("roSGNode", "ContentNode")
        err = ""
        try
            if touch = "hasField"
                x = node.hasField("title")
            else if touch = "hasField other"
                x = node.hasField("url")
            else if touch = "keys"
                x = node.keys()
            else if touch = "count"
                x = node.count()
            else if touch = "items"
                x = node.items()
            else if touch = "doesExist"
                x = node.doesExist("title")
                y = node.doesExist("title")
                z = CreateObject("roSGNode", "ContentNode").doesExist("noSuchField")
                err = "|returned " + show(x) + ", then " + show(y) + ", unknown " + show(z)
            else if touch = "getFields"
                x = node.getFields()
            else if touch = "getFieldTypes"
                x = node.getFieldTypes()
            else if touch = "getField"
                x = node.getField("title")
            else if touch = "read"
                x = node.title
            else if touch = "read other"
                x = node.url
            else if touch = "observeField"
                node.observeField("title", "onFire")
            else if touch = "write"
                node.title = "old"
            else if touch = "write same"
                node.title = ""
            else if touch = "setField"
                node.setField("title", "old")
            else if touch = "setFields"
                node.setFields({ title: "old" })
            else if touch = "update"
                node.update({ title: "old" })
            else if touch = "addField"
                node.addField("title", "string", false)
            else if touch = "threadInfo"
                x = node.threadInfo()
            else if touch = "appendChild"
                CreateObject("roSGNode", "ContentNode").appendChild(node)
            else if touch = "clone"
                node = node.clone(true)
            else if touch = "second add"
                node.addFields({ title: "old" })
            end if
        catch e
            err = "|error=" + e.message
        end try
        addTo(node, way, { title: "new" })
        print "PROBE|to|"; way; "|"; touch; "|"; show(node.title); err
    end for
end sub

' Values of another type written to metadata fields nothing accessed before.
sub otherTypes(way as string)
    for each c in [["title", 5], ["title", true], ["title", ["a"]], ["title", { a: 1 }], ["length", "abc"], ["length", "7"], ["length", 7.5], ["live", "true"], ["live", 1], ["actors", "x"], ["id", 5], ["title", invalid]]
        node = CreateObject("roSGNode", "ContentNode")
        fields = {}
        fields[c[0]] = c[1]
        addTo(node, way, fields)
        print "PROBE|ot|"; way; "|"; c[0]; "|"; show(c[1]); "|"; show(node[c[0]]); " "; type(node[c[0]]); "|"; show(node.getFieldTypes()[c[0]])
    end for
end sub

' Metadata that XML interfaces redeclare, aliases to metadata, and `removeFields`.
sub declared()
    for each way in ["append", "addFields"]
        for each kind in ["Redeclared", "RedeclaredAgain", "RedeclaredOnce"]
            redeclared(way, kind)
        end for
        for each fields in [{ added: 1 }, { added: 1, other: 2 }, { title: "new" }, { title: "new", url: "new" }, { id: "new" }]
            held(way, fields)
        end for
        for each touch in ["none", "read alias", "hasField alias", "read child", "write child", "from child"]
            aliased(way, touch)
        end for
    end for
    for each names in [["a", "b", "c"], ["a", "none", "b"], ["none", "a"], ["none"], ["visible", "a"], ["a", 5, "b"], ["title", "a"], []]
        removed(names)
    end for
end sub

sub redeclared(way as string, kind as string)
    prefix = "PROBE|rd|" + way + "|" + kind + "|"
    node = CreateObject("roSGNode", kind)
    if node = invalid
        print prefix; "not created"
        return
    end if
    print prefix; "keys|"; show(node.keys())
    addTo(node, way, { title: "new", url: "new", length: "new" })
    print prefix; "untouched|"; show(node.title); "|"; show(node.url); "|"; show(node.length)
    node = CreateObject("roSGNode", kind)
    types = node.getFieldTypes()
    print prefix; "types|"; show(types.title); "|"; show(types.url); "|"; show(types.length)
    print prefix; "defaults|"; show(node.title); "|"; show(node.url); "|"; show(node.length); "|"; show(node.afterBase); "|"; show(node.afterDerived)
    node.title = "written"
    print prefix; "written|"; show(node.title)
end sub

sub aliased(way as string, touch as string)
    node = CreateObject("roSGNode", "Aliased")
    content = node.findNode("content")
    if touch = "read alias"
        x = node.aliasTitle
    else if touch = "hasField alias"
        x = node.hasField("aliasTitle")
    else if touch = "read child"
        x = content.title
    else if touch = "write child"
        content.title = "old"
    end if
    if touch = "from child"
        print "PROBE|al|"; way; "|"; touch; "|keys "; show(content.keys())
        addTo(content, way, { title: "new" })
    else
        addTo(node, way, { aliasTitle: "new", aliasText: "new" })
    end if
    print "PROBE|al|"; way; "|"; touch; "|aliasTitle|"; show(node.aliasTitle); "|"; show(content.title)
    print "PROBE|al|"; way; "|"; touch; "|aliasText|"; show(node.aliasText); "|"; show(node.findNode("label").text)
end sub

sub held(way as string, fields as object)
    holder = CreateObject("roSGNode", "Node")
    holder.addField("content", "node", false)
    content = CreateObject("roSGNode", "ContentNode")
    holder.content = content
    m.fires = 0
    holder.observeField("content", "onFire")
    addTo(content, way, fields)
    print "PROBE|ho|"; way; "|"; show(fields); "|n="; m.fires
end sub

sub removed(names as object)
    node = CreateObject("roSGNode", "ContentNode")
    node.addFields({ a: 1, b: 1, c: 1, title: "old" })
    ret = show(node.removeFields(names))
    left = show(node.keys())
    node.addFields({ a: 2, b: 2, c: 2, title: "new" })
    print "PROBE|rm|"; show(names); "|ret="; ret; "|"; left; "|"; node.a; node.b; node.c; " "; show(node.title)
end sub

sub addTo(node as object, way as string, fields as object)
    if way = "append"
        node.append(fields)
    else
        node.addFields(fields)
    end if
end sub

' A Task adds fields the render thread added after the Task took the nodes.
sub startTask()
    m.task = CreateObject("roSGNode", "AddTask")
    m.task.node = CreateObject("roSGNode", "Node")
    m.task.content = CreateObject("roSGNode", "ContentNode")
    m.task.observeField("ready", "onTaskReady")
    m.task.control = "RUN"
end sub

sub onTaskReady()
    m.task.node.addFields({ same: 5, other: 5, list: [1, 2], viaFields: 5, viaAppend: 5, written: 5 })
    m.task.content.title = "old"
    m.task.content.url = "old"
    m.task.go = true
end sub

' Whether the nodes that draw a ContentNode make its unset metadata count as fields it has.
sub showLists()
    m.lists = {}
    for each kind in ["LabelList", "PosterGrid", "MarkupGrid", "RowList"]
        list = m.stage.createChild(kind)
        list.itemSize = [200, 60]
        if kind = "MarkupGrid" or kind = "RowList" then list.itemComponentName = "Item"
        if kind = "RowList"
            list.numRows = 1
            list.rowItemSize = [[100, 60]]
        end if
        content = CreateObject("roSGNode", "ContentNode")
        item = content.createChild("ContentNode")
        if kind = "RowList" then item = item.createChild("ContentNode")
        list.content = content
        m.lists[kind] = item
    end for
end sub

sub addToLists()
    for each kind in ["LabelList", "PosterGrid", "MarkupGrid", "RowList"]
        item = m.lists[kind]
        values = { title: "new", hdPosterUrl: "pkg:/images/poster.png", hdGridPosterUrl: "pkg:/images/poster.png", shortDescriptionLine1: "new", hdListItemIconUrl: "pkg:/images/poster.png", description: "new" }
        item.addFields(values)
        for each v in values.items()
            print "PROBE|li|"; kind; "|"; v.key; "|"; show(item[v.key])
        end for
    end for
end sub

function show(value as dynamic) as string
    kind = LCase(type(value))
    if value = invalid then return "invalid"
    if kind = "rostring" or kind = "string" then return Chr(34) + value + Chr(34)
    if kind = "roarray" or kind = "rolist"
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
