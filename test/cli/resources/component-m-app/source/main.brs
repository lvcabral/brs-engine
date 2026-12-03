' Runs test/simulator/probes/component-m-probe's cases that need no key (its device trace is the expectation).
sub Main()
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    scene.check = "field change"
    for i = 1 to 5
        scene.callFunc("touch", {})
    end for
    scene.check = "after callFunc"
    print "PROBE|callFunc|" + scene.callFunc("askSibling", {})
    scene.queueRun = true
    wait(200, port)
    scene.check = "after queue"
end sub
