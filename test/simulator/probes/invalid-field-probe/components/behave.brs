' Steps run 0.4s apart. Each prints the state before it writes the next value, so a result shows up one
' step (or more) after the write that caused it.
function behaveStep() as boolean
    if m.b = invalid then m.b = -1
    m.b++
    b = m.b
    if b = 0
        setters()
        mismatches()
    else if b = 1
        aliases()
    else if b = 2
        m.poster = add("Poster", { uri: "pkg:/images/poster.png" })
    else if b = 5
        showPoster("loaded")
        m.poster.observeField("loadStatus", "onStatus")
        m.poster.uri = invalid
        showPoster("invalid, same step")
    else if b = 8
        showPoster("invalid, later")
        m.poster.uri = ""
        showPoster("empty, same step")
    else if b = 9
        showPoster("empty, later")
        m.label = add("Label", { text: "some text", translation: [0, 200] })
    else if b = 10
        say("label", "text", rect(m.label))
        m.label.text = invalid
        say("label", "invalid, same step", rect(m.label))
    else if b = 11
        say("label", "invalid, later", rect(m.label))
        m.label.text = "again"
        m.label.translation = invalid
        m.label.scale = invalid
        say("label", "translation invalid", show(m.label.translation) + " " + rect(m.label))
    else if b = 12
        m.overhang = add("Overhang", {})
    else if b = 13
        say("overhang", "default", show(m.overhang.height) + " " + rect(m.overhang))
        m.overhang.height = 200
    else if b = 14
        say("overhang", "200", show(m.overhang.height) + " " + rect(m.overhang))
        m.overhang.height = invalid
    else if b = 15
        say("overhang", "invalid", show(m.overhang.height) + " " + rect(m.overhang))
        m.stage.removeChild(m.overhang)
        m.list = add("LabelList", { content: items(8), itemSize: [200, 30], numRows: 4, translation: [300, 100] })
        watchList(m.list)
    else if b >= 16 and b <= 39
        listStep(b - 16)
    else if b >= 40 and b <= 55
        gridStep(b - 40)
    else if b >= 56 and b <= 67
        controlStep(b - 56)
    else if b >= 68 and b <= 75
        buttonStep(b - 68)
    else if b = 76
        m.target = add("Label", { text: "task", horizAlign: "center", numLines: 3, translation: [9, 9] })
        m.taskContent = CreateObject("roSGNode", "ContentNode")
        m.taskContent.title = "task"
        m.writer = CreateObject("roSGNode", "WriterTask")
        m.writer.target = m.target
        m.writer.content = m.taskContent
        m.writer.control = "run"
    else if b = 81
        say("task", "finished", show(m.writer.finished))
        say("task", "text", show(m.target.text))
        say("task", "horizAlign", show(m.target.horizAlign))
        say("task", "numLines", show(m.target.numLines))
        say("task", "translation", show(m.target.translation))
        say("task", "content.title", show(m.taskContent.title))
    else if b = 82
        startAdder()
    else if b = 83
        if not m.adder.finished
            m.b-- ' still running: look again at the next step
        else
            showAdded()
        end if
    else if b > 83
        return false
    end if
    return true
end function

' Fields added with addField(), then `invalid` written from a Task. The Task adds the fields to `node`, `label` and
' `layout`, which render created, and to a node of its own. Render adds the fields of `shared`
' and of `global`, which the Task reads from m.global.
sub startAdder()
    m.adder = CreateObject("roSGNode", "AdderTask")
    m.adder.node = CreateObject("roSGNode", "Node")
    m.adder.label = add("Label", {})
    m.adder.layout = add("LayoutGroup", {})
    m.adder.shared = nodeWithFields()
    m.global.addFields({ probeNode: nodeWithFields() })
    m.adder.control = "run"
end sub

' One field per type, plus two that hold a whole number: their type doesn't show in the value.
function nodeWithFields() as object
    node = CreateObject("roSGNode", "Node")
    for each kind in addedKinds()
        node.addField("f_" + kind, kind, false)
        node["f_" + kind] = sampleFor("f_" + kind, kind)
    end for
    node.addField("wholeFloat", "float", false)
    node.addField("wholeDouble", "double", false)
    node.wholeFloat = 3
    node.wholeDouble = 3
    return node
end function

' What render reads afterwards, and again after render writes a value and `invalid` itself.
sub showAdded()
    for each where in ["node", "label", "layout", "shared", "global", "own"]
        node = m.adder[where]
        if where = "global" then node = m.global.probeNode
        say("added", where + ".whole", show(node.wholeFloat) + " " + show(node.wholeDouble))
        for each kind in addedKinds()
            key = "f_" + kind
            before = show(node[key])
            node[key] = sampleFor(key, kind)
            node[key] = invalid
            say("added", where + "." + kind, "render reads " + before + " then " + show(node[key]))
        end for
    end for
end sub

' Every way to write a field, for one field of each kind. Type mismatch messages show up between the lines.
sub setters()
    cases = [
        ["Label", "text", "abc"], ["Label", "horizAlign", "center"], ["Label", "numLines", 3]
        ["Label", "color", &h11223344], ["Group", "translation", [3, 4]], ["Group", "visible", true]
        ["LabelList", "rowHeights", [30, 40]], ["LabelList", "jumpToItem", 3], ["Poster", "uri", "pkg:/images/poster.png"]
        ["TimeGrid", "jumpToTime", "probe"]
    ]
    for each c in cases
        for each way in ["index", "setField", "setFields", "addReplace", "update"]
            node = CreateObject("roSGNode", c[0])
            node[c[1]] = c[2]
            print "PROBE|set|"; c[0]; "."; c[1]; "|"; way; "|writing"
            result = "-"
            fields = {}
            fields[c[1]] = invalid
            if way = "index"
                node[c[1]] = invalid
            else if way = "setField"
                result = show(node.setField(c[1], invalid))
            else if way = "setFields"
                result = show(node.setFields(fields))
            else if way = "addReplace"
                node.addReplace(c[1], invalid)
            else
                node.update(fields)
            end if
            print "PROBE|set|"; c[0]; "."; c[1]; "|"; way; "|returns="; result; "|"; show(node[c[1]])
        end for
    end for
end sub

' What setField() returns when the value is of another type.
sub mismatches()
    for each c in [["integer", 5, "1"], ["integer", 5, "abc"], ["integer", 5, {}], ["boolean", true, "abc"], ["boolean", true, {}], ["string", "abc", {}], ["assocarray", { a: 1 }, 5], ["vector2d", [1, 2], "abc"]]
        node = CreateObject("roSGNode", "Node")
        node.addField("f", c[0], false)
        node.f = c[1]
        result = node.setField("f", c[2])
        say("setField", c[0] + " <- " + show(c[2]), "returns=" + show(result) + " " + show(node.f))
    end for
end sub

sub aliases()
    node = CreateObject("roSGNode", "Fields")
    node.setFields({ aliasText: "abc", aliasAlign: "center", aliasLines: 3, aliasUri: "pkg:/images/poster.png" })
    for each pair in [["aliasText", "lbl", "text"], ["aliasAlign", "lbl", "horizAlign"], ["aliasLines", "lbl", "numLines"], ["aliasUri", "pst", "uri"]]
        node[pair[0]] = invalid
        say("alias", pair[0], show(node[pair[0]]) + " child=" + show(node.findNode(pair[1])[pair[2]]))
    end for
end sub

sub listStep(s as integer)
    if s = 0
        m.list.setFocus(true)
    else if s = 1
        showList("start")
        m.list.jumpToItem = 5
    else if s = 3
        showList("jumpToItem 5")
        m.list.jumpToItem = invalid
    else if s = 5
        showList("jumpToItem invalid")
        m.list.jumpToItem = 5
    else if s = 7
        m.list.animateToItem = 3
    else if s = 11
        showList("animateToItem 3")
        m.list.animateToItem = invalid
    else if s = 15
        showList("animateToItem invalid")
        for each key in ["rowHeights", "rowSpacings"]
            m.list[key] = [50, 60, 70]
        end for
    else if s = 16
        showList("rowHeights set")
        m.list.rowHeights = invalid
    else if s = 17
        showList("rowHeights invalid " + show(m.list.rowHeights))
        m.list.rowSpacings = invalid
    else if s = 18
        showList("rowSpacings invalid " + show(m.list.rowSpacings))
        m.list.numRows = invalid
    else if s = 19
        showList("numRows invalid " + show(m.list.numRows))
        m.list.numRows = 4
        m.list.itemSize = invalid
    else if s = 20
        showList("itemSize invalid " + show(m.list.itemSize))
        m.stage.removeChild(m.list)
    end if
end sub

sub gridStep(s as integer)
    if s = 0
        m.list = add("MarkupGrid", { itemComponentName: "GridItem", itemSize: [90, 30], numColumns: 3, numRows: 3, content: items(9), translation: [300, 100] })
        watchList(m.list)
        m.list.setFocus(true)
    else if s = 2
        showList("grid start")
        m.list.setFields({ rowHeights: [50, 60, 70], rowSpacings: [5, 6, 7], columnWidths: [100, 110, 120], columnSpacings: [5, 6, 7] })
    else if s = 3
        showList("grid arrays set")
        m.list.rowHeights = invalid
    else if s = 4
        showList("grid rowHeights invalid")
        m.list.rowSpacings = invalid
    else if s = 5
        showList("grid rowSpacings invalid")
        m.list.columnWidths = invalid
    else if s = 6
        showList("grid columnWidths invalid")
        m.list.columnSpacings = invalid
    else if s = 7
        showList("grid columnSpacings invalid")
        m.stage.removeChild(m.list)
        rows = CreateObject("roSGNode", "ContentNode")
        for i = 1 to 4
            rows.appendChild(items(5))
        end for
        m.list = add("RowList", { itemComponentName: "GridItem", itemSize: [400, 40], rowItemSize: [[90, 30]], rowItemSpacing: [[5, 0]], numRows: 3, content: rows, translation: [300, 100] })
        watchList(m.list)
        m.list.setFocus(true)
    else if s = 9
        showList("rowlist start " + show(m.list.rowItemFocused))
        m.list.jumpToRowItem = [2, 3]
    else if s = 11
        showList("rowlist jump " + show(m.list.rowItemFocused))
        m.list.jumpToRowItem = invalid
    else if s = 13
        showList("rowlist jump invalid " + show(m.list.rowItemFocused))
        m.list.rowItemSize = invalid
        m.list.rowHeights = invalid
    else if s = 14
        showList("rowlist rowItemSize invalid " + show(m.list.rowItemSize))
        m.stage.removeChild(m.list)
    end if
end sub

sub controlStep(s as integer)
    if s = 0
        m.fires = 0
        m.ticker = CreateObject("roSGNode", "Timer")
        m.ticker.setFields({ duration: 0.1, repeat: true })
        m.ticker.observeField("fire", "onFire")
        m.ticker.control = "start"
        m.box = add("Rectangle", { width: 50, height: 50, id: "box" })
        m.anim = add("Animation", { duration: 30 })
        interp = m.anim.createChild("FloatFieldInterpolator")
        interp.setFields({ key: [0, 1], keyValue: [0.1, 0.9], fieldToInterp: "box.opacity" })
        m.anim.control = "start"
        m.idle = CreateObject("roSGNode", "IdleTask")
        m.idle.control = "run"
    else if s = 3
        say("timer", "running", show(m.ticker.control) + " fired=" + show(m.fires > 0))
        say("anim", "running", show(m.anim.control) + " " + show(m.anim.state))
        say("idle", "running", show(m.idle.control) + " " + show(m.idle.state))
        m.ticker.control = invalid
        m.anim.control = invalid
        m.idle.control = invalid
        m.fires = 0
    else if s = 6
        say("timer", "invalid", show(m.ticker.control) + " fired=" + show(m.fires > 0))
        say("anim", "invalid", show(m.anim.control) + " " + show(m.anim.state))
        say("idle", "invalid", show(m.idle.control) + " " + show(m.idle.state))
        m.ticker.duration = invalid
        m.fires = 0
    else if s = 9
        say("timer", "duration invalid", show(m.ticker.duration) + " fired=" + show(m.fires > 0))
        m.ticker.control = "stop"
        m.anim.control = "stop"
        m.idle.control = "stop"
    end if
end sub

sub buttonStep(s as integer)
    if s = 0
        m.group = add("ButtonGroup", { buttons: ["one", "two", "three"], translation: [300, 300] })
        m.group.setFocus(true)
    else if s = 1
        m.group.focusButton = 2
    else if s = 2
        say("buttons", "focusButton 2", show(m.group.focusButton) + " focused=" + show(m.group.buttonFocused))
        m.group.focusButton = invalid
    else if s = 3
        say("buttons", "focusButton invalid", show(m.group.focusButton) + " focused=" + show(m.group.buttonFocused))
        m.stage.removeChild(m.group)
        m.pad = add("PinPad", {})
        m.pad.pinLength = 6
    else if s = 4
        say("pinpad", "6", show(m.pad.pinLength) + " " + rect(m.pad))
        m.pad.pinLength = invalid
    else if s = 5
        say("pinpad", "invalid", show(m.pad.pinLength) + " " + rect(m.pad))
        m.stage.removeChild(m.pad)
    end if
end sub

sub onFire()
    m.fires++
end sub

sub onStatus(event as object)
    say("poster", "loadStatus event", show(event.getData()))
end sub

sub onFocusEvent(event as object)
    say("list", "event", event.getField() + "=" + show(event.getData()))
end sub

sub watchList(list as object)
    list.observeField("itemFocused", "onFocusEvent")
end sub

sub showList(label as string)
    say("list", label, "itemFocused=" + show(m.list.itemFocused) + " jump=" + show(m.list.jumpToItem) + " " + rect(m.list))
end sub

sub showPoster(label as string)
    p = m.poster
    say("poster", label, show(p.uri) + " " + show(p.loadStatus) + " bitmap=" + show(p.bitmapWidth) + "x" + show(p.bitmapHeight) + " " + rect(p))
end sub

function add(kind as string, fields as object) as object
    node = m.stage.createChild(kind)
    node.setFields(fields)
    return node
end function

function items(count as integer) as object
    root = CreateObject("roSGNode", "ContentNode")
    for i = 1 to count
        root.createChild("ContentNode").title = "Item " + i.toStr()
    end for
    return root
end function

function rect(node as object) as string
    r = node.boundingRect()
    return "rect=" + show(Int(r.x)) + "," + show(Int(r.y)) + "," + show(Int(r.width)) + "," + show(Int(r.height))
end function

sub say(name as string, label as string, value as string)
    print "PROBE|bh|"; name; "|"; label; "|"; value
end sub
