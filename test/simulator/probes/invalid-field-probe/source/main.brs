' Launch parameters (see README): `from=<n>` starts at that sweep step, `skip=<Node>.<field>` (several joined by
' `-`) leaves those fields out, `pass=behave` skips the sweep.
sub Main(args as dynamic)
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    from = 0
    if args <> invalid and args.from <> invalid then from = args.from.toInt()
    if args <> invalid and args.pass = "behave" then from = 9999
    without = ""
    if args <> invalid and args.skip <> invalid then without = args.skip
    screen.getGlobalNode().addFields({ sweepFrom: from, sweepSkip: without })
    screen.CreateScene("MainScene")
    screen.show()
    while true
        msg = wait(0, port)
        if type(msg) = "roSGScreenEvent"
            if msg.isScreenClosed() then return
        end if
    end while
end sub
