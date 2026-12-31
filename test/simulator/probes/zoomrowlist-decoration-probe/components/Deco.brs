' Shared by DecoA and DecoB: prints every field the list writes. The record's case is <component>#<instance>.
sub init()
    n = m.global.decoCount + 1
    m.global.decoCount = n
    m.name = m.top.subtype() + "#" + n.toStr()
    rec("init", "")
end sub

sub rec(field as string, value as string)
    m.global.seq = m.global.seq + 1
    s = m.global.seq.toStr()
    while len(s) < 3
        s = "0" + s
    end while
    title = ""
    if m.top.rowContent <> invalid then title = m.top.rowContent.title
    print "PROBE|" + s + "|deco|" + m.name + "|" + field + "=" + value + " row=" + title
end sub

sub onWidth()
    rec("width", m.top.width.toStr())
end sub

sub onHeight()
    rec("height", m.top.height.toStr())
end sub

sub onFocused()
    rec("rowFocused", m.top.rowFocused.toStr())
end sub

sub onCounter()
    rec("rowCounterText", m.top.rowCounterText)
end sub

sub onFocusPercent()
    rec("rowFocusPercent", m.top.rowFocusPercent.toStr())
end sub

sub onHeightPercent()
    rec("rowHeightPercent", m.top.rowHeightPercent.toStr())
end sub

sub onContent()
    c = m.top.rowContent
    if c = invalid
        rec("rowContent", "invalid")
        return
    end if
    parent = m.top.getParent()
    parentType = "invalid"
    if parent <> invalid then parentType = parent.subtype()
    rec("rowContent", c.title + " parent=" + parentType)
    ' A write from inside the notification of the previous one.
    if c.title = "nested-go" then c.title = "nested-done"
end sub
