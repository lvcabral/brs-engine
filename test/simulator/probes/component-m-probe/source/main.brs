' How long a component's `m` and its members live, and which `m` each entry point of a component runs with.
' See README.md.
sub Main()
    sleep(8000) ' lets the console client reconnect after the launch
    print "PROBE|start"
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    scene.observeField("finished", port)
    sleep(500)
    scene.check = "field change"
    sleep(500)
    scene.check = "later field change"
    for i = 1 to 5
        scene.callFunc("touch", {})
    end for
    scene.check = "after callFunc"
    print "PROBE|callFunc|" + scene.callFunc("askSibling", {})
    scene.queueRun = true
    wait(500, port)
    scene.check = "after queue"
    print "PROBE|await|Right"
    wait(15000, port)
    scene.check = "after keys"
    sleep(500)
    print "PROBE|done"
    sleep(1000)
end sub
