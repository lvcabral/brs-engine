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
    m.top.finished = true
end sub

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
