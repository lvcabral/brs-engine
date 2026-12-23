' Each case starts from a parent with children A,B,C,D,E and makes one call. X and Y are new nodes.
sub runCases()
    cases = [
        ["insertChild", "A", 0], ["insertChild", "A", 1], ["insertChild", "A", 3], ["insertChild", "A", 4], ["insertChild", "A", 5]
        ["insertChild", "A", 9], ["insertChild", "A", -1], ["insertChild", "C", 0], ["insertChild", "C", 2], ["insertChild", "C", 3]
        ["insertChild", "C", 4], ["insertChild", "E", 1], ["insertChild", "E", 4], ["insertChild", "E", 5], ["insertChild", "E", -1]
        ["insertChild", "X", 2], ["insertChild", "X", 9], ["insertChild", "X", -1]
        ["replaceChild", "A", 0], ["replaceChild", "A", 1], ["replaceChild", "A", 3], ["replaceChild", "A", 4], ["replaceChild", "C", 3]
        ["replaceChild", "C", 1], ["replaceChild", "D", 0], ["replaceChild", "E", 3], ["replaceChild", "X", 5], ["replaceChild", "X", -1]
        ["insertChildren", "AB", 3], ["insertChildren", "AB", 5], ["insertChildren", "AB", 0], ["insertChildren", "DE", 0]
        ["insertChildren", "BD", 2], ["insertChildren", "XA", 4], ["insertChildren", "AX", 4], ["insertChildren", "XY", -1]
        ["insertChildren", "XY", 9], ["insertChildren", "AB", -1]
        ["replaceChildren", "AB", 2], ["replaceChildren", "DE", 0], ["replaceChildren", "DE", 3], ["replaceChildren", "CD", 1]
        ["replaceChildren", "XA", 3], ["replaceChildren", "XY", 4], ["replaceChildren", "AB", 4]
        ["appendChildren", "AC", 0], ["appendChild", "A", 0], ["appendChild", "E", 0]
    ]
    for each kind in ["Group", "ContentNode"]
        for each c in cases
            runCase(kind, c)
        end for
    end for
    runReattach()
    runFocus()
    startPanels()
end sub

' The moved child holds the focus.
sub runFocus()
    for each c in [["insertChild", "A", 3], ["insertChild", "A", 0], ["replaceChild", "A", 2], ["replaceChild", "A", 0], ["appendChild", "A", 0], ["appendChild", "E", 0]]
        parent = CreateObject("roSGNode", "Group")
        m.top.appendChild(parent)
        nodes = {}
        for each id in ["A", "B", "C", "D", "E"]
            nodes[id] = CreateObject("roSGNode", "Group")
            nodes[id].id = id
            parent.appendChild(nodes[id])
        end for
        child = nodes[c[1]]
        child.setFocus(true)
        before = child.hasFocus().toStr()
        if c[0] = "insertChild"
            parent.insertChild(child, c[2])
        else if c[0] = "replaceChild"
            parent.replaceChild(child, c[2])
        else
            parent.appendChild(child)
        end if
        print "PROBE|focus|"; c[0]; "("; c[1]; ","; c[2].toStr(); ")|"; orderOf(parent); "|"; before; " -> "; child.hasFocus().toStr(); " parentInChain="; parent.isInFocusChain().toStr()
        m.top.removeChild(parent)
    end for
end sub

' A PanelSet's replaceChild addresses panels. Every panel is tried at every index of a set of 2, 3 or 4 panels, and so is
' a new one (X). The call is made after the panels settle; the order is read right after it and again 3 seconds later.
sub startPanels()
    m.sets = []
    for size = 2 to 4
        ids = mid("ABCD", 1, size)
        for each id in (ids + "X").split("")
            for index = 0 to size - 1
                if id <> "" then m.sets.push(newPanelCase(ids, id, index))
            end for
        end for
    end for
    m.step = 0
    m.timer = CreateObject("roSGNode", "Timer")
    m.timer.duration = 3
    m.timer.repeat = true
    m.timer.observeField("fire", "onPanelTimer")
    m.timer.control = "start"
end sub

function newPanelCase(ids as string, id as string, index as integer) as object
    set = CreateObject("roSGNode", "PanelSet")
    m.top.appendChild(set)
    nodes = {}
    for each name in ["A", "B", "C", "D", "X"]
        nodes[name] = CreateObject("roSGNode", "Panel")
        nodes[name].id = name
        if instr(1, ids, name) > 0 then set.appendChild(nodes[name])
    end for
    return { set: set, nodes: nodes, id: id, index: index, before: ids }
end function

sub onPanelTimer()
    m.step++
    for each item in m.sets
        name = "PROBE|PanelSet " + item.before + "|replaceChild(" + item.id + "," + item.index.toStr() + ")|"
        if m.step = 1
            m.changes = ""
            item.set.observeField("change", "onChange")
            result = item.set.replaceChild(item.nodes[item.id], item.index)
            item.set.unobserveField("change")
            print name; result.toStr(); "|"; panelsOf(item); "|"; m.changes
        else if m.step = 2
            print name; "later|"; panelsOf(item)
        end if
    end for
    if m.step >= 2 then focusedPanelStep(m.step - 2)
end sub

' The same with the focus on the first panel, for X at each index of a set of 3.
sub focusedPanelStep(index as integer)
    if index > 0
        item = m.focusedCase
        focused = item.set.isInFocusChain().toStr() + " leftPanelIndex=" + item.set.leftPanelIndex.toStr()
        m.changes = ""
        item.set.observeField("change", "onChange")
        result = item.set.replaceChild(item.nodes[item.id], item.index)
        item.set.unobserveField("change")
        print "PROBE|PanelSet focused on A|replaceChild(X,"; item.index.toStr(); ")|"; result.toStr(); "|"; panelsOf(item); " focused="; focused; "|"; m.changes
    end if
    if index = 3
        m.timer.control = "stop"
        m.top.finished = true
        return
    end if
    m.focusedCase = newPanelCase("ABC", "X", index)
    m.focusedCase.set.setFocus(true)
    m.focusedCase.nodes["A"].setFocus(true)
end sub

function panelsOf(item as object) as string
    parents = ""
    for each id in ["A", "B", "C", "D", "X"]
        parent = item.nodes[id].getParent()
        if parent <> invalid and parent.isSameNode(item.set) then parents += id
    end for
    return orderOf(item.set) + " attached=" + parents + " numPanels=" + item.set.numPanels.toStr()
end function

' An observer of `change` attaches the moved child somewhere else while it is being moved.
sub runReattach()
    for each kind in ["Group", "ContentNode"]
        for each c in [["insertChild", "A", 3], ["insertChild", "A", 0], ["insertChild", "A", -1], ["replaceChild", "A", 2], ["replaceChild", "A", 4], ["appendChild", "A", 0]]
            for each action in ["none", "toOther", "toEnd", "toStart", "remove", "removeE"]
                runReattachCase(kind, c, action, "parent")
            end for
        end for
        for each c in [["insertChild", "X", 2], ["replaceChild", "X", 2], ["appendChild", "X", 0]]
            for each action in ["none", "toOther", "toEnd", "toThird"]
                runReattachCase(kind, c, action, "other")
            end for
        end for
    end for
end sub

sub runReattachCase(kind as string, c as object, action as string, observed as string)
    m.parent = CreateObject("roSGNode", kind)
    m.parent.id = "parent"
    m.other = CreateObject("roSGNode", kind)
    m.other.id = "other"
    m.third = CreateObject("roSGNode", kind)
    m.third.id = "third"
    nodes = {}
    for each id in ["A", "B", "C", "D", "E", "X"]
        nodes[id] = CreateObject("roSGNode", kind)
        nodes[id].id = id
        if id = "X" then m.other.appendChild(nodes[id]) else m.parent.appendChild(nodes[id])
    end for
    m.child = nodes[c[1]]
    m.last = nodes["E"]
    m.action = action
    m.changes = ""
    if observed = "parent" then m.parent.observeField("change", "onReattach") else m.other.observeField("change", "onReattach")
    if c[0] = "insertChild"
        result = m.parent.insertChild(m.child, c[2])
    else if c[0] = "replaceChild"
        result = m.parent.replaceChild(m.child, c[2])
    else
        result = m.parent.appendChild(m.child)
    end if
    print "PROBE|"; kind; "|"; c[0]; "("; c[1]; ","; c[2].toStr(); ") "; action; "|"; result.toStr(); "|"; places(); "|"; m.changes
end sub

sub onReattach(event as object)
    c = event.getData()
    m.changes += c.Operation + ":" + c.Index1.toStr() + " "
    if c.Operation <> "remove" or m.action = "" then return
    action = m.action
    m.action = "" ' once
    m.changes += "{" + places() + "} "
    if action = "toOther"
        m.other.appendChild(m.child)
    else if action = "toEnd"
        m.parent.appendChild(m.child)
    else if action = "toStart"
        m.parent.insertChild(m.child, 0)
    else if action = "toThird"
        m.third.appendChild(m.child)
    else if action = "remove"
        m.parent.removeChild(m.child)
    else if action = "removeE"
        m.parent.removeChild(m.last)
    end if
    m.changes += "{" + places() + "} "
end sub

function places() as string
    owner = m.child.getParent()
    if owner = invalid then name = "none" else name = owner.id
    return orderOf(m.parent) + "/" + orderOf(m.other) + "/" + orderOf(m.third) + " in " + name
end function

function orderOf(parent as object) as string
    order = ""
    for i = 0 to parent.getChildCount() - 1
        child = parent.getChild(i)
        if child = invalid then order += "-" else order += child.id
    end for
    return order
end function

sub runCase(kind as string, c as object)
    parent = CreateObject("roSGNode", kind)
    nodes = {}
    for each id in ["A", "B", "C", "D", "E", "X", "Y"]
        node = CreateObject("roSGNode", kind)
        node.id = id
        nodes[id] = node
        if id < "X" then parent.appendChild(node)
    end for
    m.changes = ""
    parent.observeField("change", "onChange")
    list = []
    for i = 1 to len(c[1])
        list.push(nodes[mid(c[1], i, 1)])
    end for
    op = c[0]
    if op = "insertChild"
        result = parent.insertChild(list[0], c[2])
    else if op = "replaceChild"
        result = parent.replaceChild(list[0], c[2])
    else if op = "insertChildren"
        result = parent.insertChildren(list, c[2])
    else if op = "replaceChildren"
        result = parent.replaceChildren(list, c[2])
    else if op = "appendChildren"
        result = parent.appendChildren(list)
    else
        result = parent.appendChild(list[0])
    end if
    order = ""
    for i = 0 to parent.getChildCount() - 1
        child = parent.getChild(i)
        if child = invalid then order += "-" else order += child.id
    end for
    print "PROBE|"; kind; "|"; op; "("; c[1]; ","; c[2].toStr(); ")|"; result.toStr(); "|"; order; "|"; m.changes
end sub

sub onChange(event as object)
    c = event.getData()
    m.changes += c.Operation + ":" + c.Index1.toStr() + "-" + c.Index2.toStr() + " "
end sub
