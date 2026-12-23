sub Main()
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    wait(4000, port)
    print "PROBE|start"
    scene.observeField("finished", port)
    scene.run = true
    wait(40000, port)
    print "PROBE|done"
    wait(1000, port)
end sub
