sub Main()
    print "=== ZoomRowList Row Decoration ==="
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("DecoScene")
    screen.show()
    root = CreateObject("roSGNode", "ContentNode")
    for r = 0 to 1
        row = root.createChild("ContentNode")
        row.title = "Row " + r.toStr()
        for c = 0 to 2
            row.createChild("ContentNode").title = "Item " + c.toStr()
        end for
    end for
    list = scene.findNode("list")
    list.content = root
    list.setFocus(true)
    timer = CreateObject("roTimespan")
    while timer.TotalMilliseconds() < 1500
        msg = wait(100, port)
    end while
    print "=== Test Complete ==="
end sub
