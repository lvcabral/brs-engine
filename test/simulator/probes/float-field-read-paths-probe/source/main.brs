' Prints the type() of rect2d, vector2d, floatarray and vector2darray members, set from whole numbers,
' through every read path: direct, getField, getFields, observer getData (function and port), Task thread.
sub Main()
    ' Lets the console reconnect after launch before anything is printed.
    sleep(8000)
    print "PROBE|start"
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    scene.observeField("done", port)

    n = CreateObject("roSGNode", "Node")
    n.addField("r", "rect2d", false)
    n.addField("v", "vector2d", false)
    n.addField("fa", "floatarray", false)
    n.addField("va", "vector2darray", false)
    for each f in ["r", "v", "fa", "va"]
        n.observeField(f, port)
    end for
    n.r = {x: 1, y: 2, width: 3, height: 4}
    n.v = [5, 6]
    n.fa = [7, 8]
    n.va = [[9, 10]]
    while true
        msg = wait(0, port)
        if type(msg) = "roSGNodeEvent"
            if msg.getField() = "done" then exit while
            print "PROBE|port.getData|" + msg.getField() + "|" + memberTypes(msg.getData())
        end if
    end while
    print "PROBE|done"
end sub
