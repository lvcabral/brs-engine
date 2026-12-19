' Runs the one case named by the launch parameter contentId, so a hang or a crash can't hide the others.
sub Main(args as dynamic)
    name = "A"
    if args <> invalid and args.contentId <> invalid then name = args.contentId
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    wait(4000, port)
    print "PROBE|start|"; name
    scene.observeField("finished", port)
    scene.caseName = name
    wait(5000, port)
    print "PROBE|done|"; name
    wait(1500, port)
end sub
