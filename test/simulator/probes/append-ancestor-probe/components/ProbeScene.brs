function make(id as string, kind = "Group" as string) as object
    node = CreateObject("roSGNode", kind)
    node.id = id
    return node
end function

' a > b > c, and a sibling x on its own. The case name's suffix picks a scene-mounted or ContentNode tree.
sub build(kind as string)
    m.a = make("a", kind)
    m.b = make("b", kind)
    m.c = make("c", kind)
    m.x = make("x", kind)
    m.a.appendChild(m.b)
    m.b.appendChild(m.c)
end sub

function parentOf(node as object) as string
    parent = node.getParent()
    if parent = invalid then return "none"
    if parent.id = "" then return parent.subtype()
    return parent.id
end function

function kids(node as object) as string
    text = ""
    for i = 0 to node.getChildCount() - 1
        child = node.getChild(i)
        if child = invalid
            text += "-"
        else
            text += child.id
        end if
    end for
    return text
end function

sub report(label as string, result as dynamic)
    if type(result) = "<uninitialized>" then result = "none"
    print "PROBE|"; label; "|result="; result
    for each node in [m.a, m.b, m.c, m.x]
        print "PROBE|"; label; "|"; node.id; "|parent="; parentOf(node); "|children="; kids(node)
    end for
end sub

sub onCase()
    name = m.top.caseName
    op = left(name, 1)
    kind = "Group"
    if right(name, 1) = "2" then kind = "ContentNode"
    build(kind)
    if right(name, 1) = "3" then m.top.appendChild(m.a)
    print "PROBE|"; name; "|before"
    result = invalid
    if op = "A"
        result = m.b.appendChild(m.a)
    else if op = "B"
        result = m.a.appendChild(m.a)
    else if op = "C"
        result = m.b.insertChild(m.a, 0)
    else if op = "D"
        result = m.b.replaceChild(m.a, 0)
    else if op = "E"
        result = m.a.reparent(m.b, false)
    else if op = "F"
        result = m.b.appendChildren([m.x, m.a])
    else if op = "G"
        result = m.c.appendChild(m.a)
    else if op = "H"
        result = m.b.insertChildren([m.x, m.a], 0)
    else if op = "I"
        result = m.b.replaceChildren([m.a], 0)
    else if op = "J"
        result = m.a.reparent(m.a, false)
    else if op = "K"
        result = m.a.insertChild(m.a, 0)
    end if
    report(name, result)
    m.top.finished = true
end sub
