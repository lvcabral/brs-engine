sub Main()
    print "=== Poster Display Mode ==="
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("DisplayModeScene")
    screen.show()

    print "modeFit = "; scene.modeFit; " thumbFit = "; scene.findNode("thumbFit").loadDisplayMode
    print "modeBogus = ["; scene.modeBogus; "] thumbBogus = ["; scene.findNode("thumbBogus").loadDisplayMode; "]"
    print "xmlFill = "; scene.findNode("xmlFill").loadDisplayMode
    print "redeclared = "; scene.findNode("redeclared").loadDisplayMode

    ' One notification per write that changes the normalized value, carrying that value.
    events = CreateObject("roMessagePort")
    scene.observeField("mode", events)
    scene.findNode("thumb").observeField("loadDisplayMode", events)
    for each value in ["ScaleToFit", "SCALETOFIT", "scale to fit", "Bogus", "Other", "noScale"]
        scene.mode = value
        seen = ""
        msg = events.getMessage()
        while msg <> invalid
            seen = seen + " " + msg.getField() + "=[" + msg.getData() + "]"
            msg = events.getMessage()
        end while
        print value; " ->"; seen
    end for
    print "=== Poster Display Mode Complete ==="
end sub
