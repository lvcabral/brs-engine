' ZoomRowList Defaults Probe - entry point. See README.md.
sub Main()
    print "PROBE|boot|start"
    ' Gives a telnet client time to reattach after the launch drops the console connections.
    sleep(5000)
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    while not scene.probeExit
        wait(200, port)
    end while
    print "PROBE|done"
    sleep(3000)
end sub
