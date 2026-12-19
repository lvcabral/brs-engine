' Runs test/simulator/probes/native-call-scope-probe's observer cases (its device trace is the expectation).
sub Main()
    screen = CreateObject("roSGScreen")
    screen.setMessagePort(CreateObject("roMessagePort"))
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    scene.go = true
end sub
