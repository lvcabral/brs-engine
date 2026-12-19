sub init()
    m.bmp = redBitmap()
    m.list = [redBitmap()]
    m.keys = 0
    m.first = m.top.createChild("Item")
    m.second = m.top.createChild("Item")
    m.first.callFunc("setup", {name: "first", sibling: m.second})
    m.second.callFunc("setup", {name: "second", sibling: m.first})
    report("init")
end sub

sub onCheck()
    report(m.top.check)
end sub

sub report(when as string)
    print "PROBE|bitmap|" + when + "|base init=" + intact(m.baseBmp) + "|init=" + intact(m.bmp) + "|in array=" + intact(m.list[0]) + "|child=" + m.first.callFunc("checkBitmap", {})
end sub

function touch(args as object) as dynamic
    bmp = m.bmp
    return invalid
end function

function askSibling(args as object) as string
    return m.first.callFunc("askSibling", {})
end function

sub onQueueRun()
    m.queue = CreateObject("roRenderThreadQueue")
    m.queue.AddMessageHandler("probe", "onQueueMessage")
    for i = 1 to 3
        m.queue.PostMessage("probe", {n: i})
    end for
end sub

sub onQueueMessage(data as object, info as object)
    print "PROBE|queue|" + data.n.ToStr() + "|leftover=" + type(leftover) + "|keys=" + type(m.keys)
    leftover = m.bmp
end sub
