' Cases run one after another, each on a new list. A step is an array: [op, argument...].
sub init()
    m.seq = 0
    m.kase = ""
    m.nodes = []
    m.made = 0
    m.added = 0
    top0 = { x: 0, y: 0, width: 1620, height: 880 }
    above = { x: 0, y: -300, width: 1620, height: 1180 }
    #if motionShots
        m.rowCount = 12
        m.steps = [
            ["list", "def", {translation: [100, 500]}], ["loop"], ["shot", "def1"], ["shot", "def2"], ["shot", "def3"], ["stop"],
            ["list", "remainNever", { translation: [100, 500], remainZoomedAboveFocus: "never" }], ["loop"], ["shot", "remainNever1"], ["shot", "remainNever2"], ["shot", "remainNever3"], ["stop"],
            ["list", "fadeNever", { translation: [100, 500], fadeOutAboveFocus: "never" }], ["loop"], ["shot", "fadeNever1"], ["shot", "fadeNever2"], ["shot", "fadeNever3"], ["stop"],
            ["list", "above", { translation: [100, 500], itemClippingRect: { x: 0, y: -400, width: 1620, height: 980 } }], ["loop"], ["shot", "above1"], ["shot", "above2"], ["shot", "above3"], ["stop"],
            ["done"]
        ]
    #else
        m.rowCount = 5
        m.steps = [
            ["list", "default", {}], ["chain"], ["go", 1], ["go", 2], ["go", 1], ["go", 0],
            ["list", "wrap", { wrap: true }], ["go", 1], ["go", 0],
            ["list", "never", { remainZoomedAboveFocus: "never", fadeOutAboveFocus: "never" }], ["go", 1], ["go", 0],
            ["list", "clipTop0", { itemClippingRect: top0 }], ["go", 1],
            ["list", "clipAbove", { itemClippingRect: above, translation: [100, 400] }], ["go", 1], ["go", 2], ["shot", "clipAbove"], ["go", 1],
            ["list", "alwaysAbove", { itemClippingRect: above, translation: [100, 400], remainZoomedAboveFocus: "always", fadeOutAboveFocus: "always" }],
            ["go", 1], ["go", 2], ["shot", "alwaysAbove"], ["go", 1],
            ["list", "neverAbove", { itemClippingRect: above, translation: [100, 400], remainZoomedAboveFocus: "never", fadeOutAboveFocus: "never" }],
            ["go", 1], ["go", 2], ["shot", "neverAbove"],
            ["list", "sameHeight", { rowZoomHeight: [200], rowItemZoomHeight: [140] }], ["go", 1],
            ["list", "offsetZoom", { rowItemYOffset: [20], rowItemZoomYOffset: [70] }], ["go", 1],
            ["list", "counterTrue", { showRowCounter: [true] }], ["shot", "counterTrue"],
            ["list", "counterFalse", { showRowCounter: [false] }], ["shot", "counterFalse"],
            ["list", "alwaysWrap", { wrap: true, remainZoomedAboveFocus: "always", fadeOutAboveFocus: "always", itemClippingRect: above, translation: [100, 400] }], ["go", 1], ["go", 2], ["shot", "alwaysWrap"],
            ["list", "fadeAlways", { fadeOutAboveFocus: "always", itemClippingRect: above, translation: [100, 400] }], ["go", 1], ["go", 2], ["shot", "fadeAlways"],
            ["list", "contentFocused", {}], ["jump", 2, 5], ["content", 5, 8], ["content", 5, 3], ["content", 2, 8], ["content", 5, 8],
            ["empty"], ["content", 5, 8],
            ["list", "contentUnfocused", {}], ["jump", 2, 5], ["blur"], ["content", 5, 8], ["content", 5, 3], ["focus"],
            ["list", "contentNever", { nofocus: true }], ["content", 5, 8], ["focus"],
            ["list", "contentAfterRight", {}], ["jump", 0, 3], ["content", 5, 8],
            ["list", "lifetime", {}], ["rowTitle", 0], ["itemTitle", 0], ["addItem", 0], ["insertRow"], ["removeRow"],
            ["list", "editFocused", {}], ["jump", 1, 4], ["jump", 2, 5], ["insert", 0, 1], ["insert", 3, 1], ["insert", 5, 1], ["insert", 0, 2],
            ["jumpRow", 5], ["jumpRow", 6], ["remove", 0, 2], ["remove", 6, 1],
            ["list", "editRemoveFocused", {}], ["jump", 2, 5], ["remove", 2, 1], ["remove", 1, 2], ["jump", 1, 3], ["remove", 1, 1], ["insert", 0, 1],
            ["list", "editRemoveLast", {}], ["jump", 4, 5], ["remove", 4, 1], ["remove", 2, 2],
            ["list", "editReplace", {}], ["jump", 2, 5], ["replace", 2], ["replace", 0],
            ["list", "editRefill", {}], ["jump", 2, 5], ["refill"], ["clear"], ["insert", 0, 2],
            ["list", "editUnfocused", {}], ["jump", 2, 5], ["blur"], ["insert", 0, 1], ["remove", 0, 1], ["remove", 2, 1], ["insert", 0, 1], ["focus"],
            ["list", "editNever", { nofocus: true }], ["insert", 0, 1], ["focus"],
            ["list", "editMotion", {}], ["goInsert", 3, 0], ["goRemove", 1, 0],
            ["list", "editMotionLeft", {}], ["goInsert", 1, 1],
            ["list", "editWrap", { wrap: true }], ["jump", 2, 5], ["insert", 0, 1], ["remove", 0, 1],
            ["list", "editMove", {}], ["jump", 2, 5], ["move", 2, 0], ["jump", 2, 5], ["move", 0, 4], ["jump", 2, 5], ["move", 4, 0], ["jump", 2, 5], ["append", 2],
            ["list", "editEmpty", {}], ["jump", 2, 5], ["clear"], ["insert", 0, 1], ["insert", 1, 1], ["clear"], ["blur"], ["insert", 0, 1], ["insert", 0, 1], ["focus"],
            ["list", "editToOne", {}], ["jump", 0, 3], ["remove", 1, 4], ["insert", 0, 1], ["jump", 1, 2], ["remove", 0, 1],
            ["list", "editFirst", {}], ["jump", 0, 3], ["remove", 0, 1], ["jump", 3, 2], ["remove", 1, 3],
            ["list", "editMotionTop", {}], ["goRemove", 3, 1], ["go", 0], ["goInsert", 3, 1],
            ["list", "editMotionEnd", {}], ["goRemove", 4, 4], ["go", 0], ["goRemove", 2, 0],
            ["list", "bandUnzoomed", { rowItemHeight: [200] }], ["go", 1],
            ["list", "bandZoomed", { rowItemZoomHeight: [320] }], ["go", 1],
            ["list", "bandBoth", { rowItemHeight: [200], rowItemZoomHeight: [320] }], ["go", 1],
            ["list", "bandZero", { rowItemYOffset: [0], rowItemZoomYOffset: [0] }], ["go", 1],
            ["list", "hookGainAnimate", { nofocus: true }], ["hook", "rowItemFocused", "animateToRow", 3], ["focus"], ["idle"],
            ["list", "hookGainJump", { nofocus: true }], ["hook", "rowItemFocused", "jumpToRow", 3], ["focus"],
            ["list", "hookEditAnimate", {}], ["hook", "rowFocused", "animateToRow", 4], ["goInsert", 3, 0], ["idle"],
            ["list", "hookEditJump", {}], ["hook", "rowFocused", "jumpToRow", 4], ["goInsert", 3, 0],
            ["list", "hookRestAnimate", {}], ["hook", "rowFocused", "animateToRow", 4], ["insert", 0, 1], ["idle"],
            ["list", "hookRestJump", {}], ["hook", "rowFocused", "jumpToRow", 4], ["insert", 0, 1],
            ["list", "hookUnfocusedJump", {}], ["hook", "rowUnfocused", "jumpToRow", 4], ["insert", 0, 1],
            ["list", "hookContentJump", {}], ["hook", "rowFocused", "jumpToRow", 4], ["content", 5, 8],
            ["list", "hookContentAnimate", {}], ["hook", "rowFocused", "animateToRow", 4], ["content", 5, 8], ["idle"],
            ["done"]
        ]
    #end if
    m.timer = m.top.findNode("stepTimer")
    m.timer.observeField("fire", "runSteps")
    m.top.findNode("loopTimer").observeField("fire", "onLoop")
    m.top.findNode("editTimer").observeField("fire", "onEdit")
    pause(1)
end sub

' Edits the rows while an animateToRow is under way.
sub onEdit()
    rec("edit", num(m.list.currFocusRow))
    if m.edit[0] = "goInsert"
        insertRows(m.edit[2], 1)
    else
        m.list.content.removeChildIndex(m.edit[2])
        sync()
    end if
end sub

function newRow() as object
    m.added = m.added + 1
    row = CreateObject("roSGNode", "ContentNode")
    row.title = "N" + m.added.toStr()
    for c = 0 to 7
        row.createChild("ContentNode").title = row.title + "C" + c.toStr()
    end for
    return row
end function

sub insertRows(index as integer, count as integer)
    for i = 1 to count
        m.list.content.insertChild(newRow(), index)
    end for
    sync()
end sub

' The focus fields right after an edit, before the list has seen another frame.
sub sync()
    rec("sync", "rowItemFocused=" + formatJson(m.list.rowItemFocused) + " rowFocused=" + m.list.rowFocused.toStr() + " cur=" + num(m.list.currFocusRow))
end sub

sub onLoop()
    m.goal = 11 - m.goal
    m.list.animateToRow = m.goal
end sub

sub rec(phase as string, body as string)
    m.seq = m.seq + 1
    s = m.seq.toStr()
    while len(s) < 3
        s = "0" + s
    end while
    print "PROBE|" + s + "|" + phase + "|" + m.kase + "|" + body
end sub

function register(args as object) as object
    m.made = m.made + 1
    args.id = m.made
    m.nodes.push(args)
    if args.kind = "deco" and m.life = true then rec("create", "deco#" + args.id.toStr())
    return invalid
end function

function noteContent(args as object) as object
    if m.life <> true then return invalid
    for each n in m.nodes
        if n.node.isSameNode(args.node) and args.node.rowContent <> invalid
            rec("rowContent", "deco#" + n.id.toStr() + " row=" + args.node.rowContent.title)
        end if
    end for
    return invalid
end function

function num(v as dynamic) as string
    return (cint(v * 1000) / 1000).toStr()
end function

' One entry per live row: y of the row, its height, rowFocusPercent, rowHeightPercent, opacity of the row's
' parents multiplied, then the first item's height and percents.
sub dump(phase as string)
    rows = {}
    for each n in m.nodes
        if n.kind = "deco" and n.node.rowContent <> invalid and n.node.getParent() <> invalid
            opacity = n.node.opacity
            p = n.node.getParent()
            while p <> invalid and p.subtype() <> "ZoomRowList"
                opacity = opacity * p.opacity
                p = p.getParent()
            end while
            r = n.node.sceneBoundingRect()
            d = n.node
            rows["a" + d.rowContent.title] = d.rowContent.title + ":y=" + num(r.y) + ",h=" + num(d.height) + ",fp=" + num(d.rowFocusPercent) + ",hp=" + num(d.rowHeightPercent) + ",o=" + num(opacity)
        end if
    end for
    for each n in m.nodes
        if n.kind = "item" and m.titles[n.node.rowIndex] <> invalid
            d = n.node
            title = "a" + m.titles[d.rowIndex]
            r = d.sceneBoundingRect()
            if rows[title] <> invalid then rows[title] = rows[title] + ",iy=" + num(r.y) + ",ih=" + num(d.height) + ",ifp=" + num(d.rowFocusPercent) + ",ihp=" + num(d.rowHeightPercent)
        end if
    end for
    text = "cur=" + num(m.list.currFocusRow)
    for each key in rows
        text = text + " " + rows[key]
    end for
    rec(phase, text)
end sub

sub onRow()
    m.top.findNode("cur").text = m.kase + " " + num(m.list.currFocusRow)
    if m.trace = true then dump("frame")
end sub

sub onField(event as object)
    if m.loop = true then return
    data = event.getData()
    if type(data) = "roArray" then data = formatJson(data) else data = data.toStr()
    rec("event", event.getField() + "=" + data)
    if m.hook <> invalid and m.hook[1] = event.getField()
        hook = m.hook
        m.hook = invalid
        m.trace = true
        rec("hook", formatJson(hook))
        m.list.setField(hook[2], hook[3])
        rec("hooked", "")
    end if
end sub

function makeContent(rows as integer, cols as integer) as object
    root = CreateObject("roSGNode", "ContentNode")
    m.titles = []
    for r = 0 to rows - 1
        row = root.createChild("ContentNode")
        row.title = "R" + r.toStr()
        m.titles.push(row.title)
        for c = 0 to cols - 1
            row.createChild("ContentNode").title = "R" + r.toStr() + "C" + c.toStr()
        end for
    end for
    return root
end function

sub makeList(fields as object)
    holder = m.top.findNode("holder")
    holder.removeChildrenIndex(holder.getChildCount(), 0)
    m.nodes = []
    m.made = 0
    list = holder.createChild("ZoomRowList")
    list.setFields({ itemComponentName: "RowItem", rowDecorationComponentName: ["Deco"], translation: [100, 100], rowWidth: 1620, rowHeight: [200], rowZoomHeight: [320], rowItemHeight: [140], rowItemZoomHeight: [240], rowItemAspectRatio: [1.5], spacingAfterRow: 20, spacingAfterRowItem: [20], wrap: false })
    nofocus = fields.nofocus = true
    fields.delete("nofocus")
    list.setFields(fields)
    m.list = list
    list.content = makeContent(m.rowCount, 8)
    if nofocus then m.top.findNode("other").setFocus(true) else list.setFocus(true)
    list.observeField("currFocusRow", "onRow")
    for each f in ["rowFocused", "rowUnfocused", "rowItemFocused"]
        list.observeField(f, "onField")
    end for
end sub

function rowTitles() as string
    text = ""
    if m.list.content = invalid then return text
    for each row in m.list.content.getChildren(-1, 0)
        text = text + row.title + ","
    end for
    return text
end function

sub state()
    rec("state", "rowItemFocused=" + formatJson(m.list.rowItemFocused) + " rowFocused=" + m.list.rowFocused.toStr() + " cur=" + num(m.list.currFocusRow) + " rows=" + rowTitles())
    dump("rest")
end sub

sub pause(seconds as float)
    m.timer.duration = seconds
    m.timer.control = "start"
end sub

sub runSteps()
    if m.started = true then state()
    m.trace = false
    s = m.steps.shift()
    op = s[0]
    if op = "done"
        rec("done", "")
        m.top.probeExit = true
        return
    end if
    wait = 0.5
    if op = "list"
        m.kase = s[1]
        m.life = m.kase = "lifetime"
        rec("case", formatJson(s[2]))
        makeList(s[2])
        m.started = true
    else if op = "shot"
        print "PROBE|" + right("00" + (m.seq + 1).toStr(), 3) + "|await|shot|name=" + s[1]
        m.seq = m.seq + 1
        wait = 2.5
    else
        rec("step", formatJson(s))
        if op = "loop"
            m.loop = true
            m.goal = 11
            m.list.animateToRow = 11
            m.top.findNode("loopTimer").control = "start"
        else if op = "stop"
            m.loop = false
            m.top.findNode("loopTimer").control = "stop"
            wait = 1.5
        else if op = "chain"
            for each n in m.nodes
                if n.id <= 2
                    text = n.kind + ": "
                    p = n.node.getParent()
                    while p <> invalid
                        text = text + p.subtype() + "(" + p.getChildCount().toStr() + ") > "
                        p = p.getParent()
                    end while
                    rec("chain", text)
                end if
            end for
        else if op = "go"
            m.trace = true
            m.list.animateToRow = s[1]
            wait = 0.8
        else if op = "jump"
            m.list.jumpToRowItem = [s[1], s[2]]
        else if op = "content"
            m.list.content = makeContent(s[1], s[2])
        else if op = "empty"
            m.list.content = invalid
        else if op = "blur"
            m.top.findNode("other").setFocus(true)
        else if op = "focus"
            m.list.setFocus(true)
        else if op = "rowTitle"
            m.list.content.getChild(s[1]).title = "changed"
        else if op = "itemTitle"
            m.list.content.getChild(s[1]).getChild(0).title = "changed"
        else if op = "addItem"
            m.list.content.getChild(s[1]).createChild("ContentNode").title = "added"
        else if op = "hook"
            ' The next event of this field writes a row into another field of the list, once.
            m.hook = s
        else if op = "idle"
            wait = 1.5
        else if op = "jumpRow"
            m.list.jumpToRow = s[1]
        else if op = "insert"
            insertRows(s[1], s[2])
        else if op = "remove"
            m.list.content.removeChildrenIndex(s[2], s[1])
            sync()
        else if op = "replace"
            m.list.content.replaceChild(newRow(), s[1])
            sync()
        else if op = "move"
            m.list.content.insertChild(m.list.content.getChild(s[1]), s[2])
            sync()
        else if op = "append"
            m.list.content.appendChild(m.list.content.getChild(s[1]))
            sync()
        else if op = "clear"
            m.list.content.removeChildrenIndex(m.list.content.getChildCount(), 0)
            sync()
        else if op = "refill"
            m.list.content.removeChildrenIndex(m.list.content.getChildCount(), 0)
            insertRows(0, 5)
        else if op = "goInsert" or op = "goRemove"
            m.edit = s
            m.trace = true
            m.list.animateToRow = s[1]
            m.top.findNode("editTimer").control = "start"
            wait = 1.5
        else if op = "insertRow"
            row = CreateObject("roSGNode", "ContentNode")
            row.title = "inserted"
            row.createChild("ContentNode").title = "x"
            m.list.content.insertChild(row, 0)
        else if op = "removeRow"
            m.list.content.removeChildIndex(0)
        end if
    end if
    pause(wait)
end sub
