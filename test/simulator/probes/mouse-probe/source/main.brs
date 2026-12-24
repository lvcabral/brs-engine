' Mouse probe (issue #1395): a crosshair moved by GetMouseMovement() and a square moved by WASD.
' Click the display to capture the mouse, Esc to release it. Prints every event to the console.
sub Main()
    screen = CreateObject("roScreen", true, 1280, 720)
    port = CreateObject("roMessagePort")
    screen.SetMessagePort(port)
    screen.SetAlphaEnable(true)
    font = CreateObject("roFontRegistry").GetDefaultFont(24, false, false)
    ri = CreateObject("roRemoteInfo")
    print "HasFeature(mouse_controls): "; ri.HasFeature("mouse_controls", 0)

    cx = 640.0 : cy = 360.0 : wheel = 0.0
    px = 200 : py = 360
    held = {}
    lastButton = "none"
    totalX = 0.0 : totalY = 0.0
    while true
        msg = port.GetMessage()
        while msg <> invalid
            if type(msg) = "roUniversalControlEvent"
                id = msg.GetID()
                remote = msg.GetRemoteID()
                print "event remote="; remote; " id="; id; " press="; msg.IsPress()
                if Left(remote, 3) = "MS:"
                    lastButton = id.ToStr() + iif(msg.IsPress(), " down", " up")
                else if id = 0 and msg.IsPress() ' back (Esc releases the capture first)
                    return
                else if id >= 32 ' GetID() is the key/character without the release offset
                    held[LCase(Chr(id))] = msg.IsPress()
                end if
            end if
            msg = port.GetMessage()
        end while
        move = ri.GetMouseMovement()
        if move.x <> 0 or move.y <> 0 or move.wheel <> 0
            print "move x="; move.x; " y="; move.y; " wheel="; move.wheel
        end if
        totalX += move.x : totalY += move.y
        cx = clamp(cx + move.x, 0, 1279) : cy = clamp(cy + move.y, 0, 719)
        wheel += move.wheel
        if held["w"] = true then py -= 4
        if held["s"] = true then py += 4
        if held["a"] = true then px -= 4
        if held["d"] = true then px += 4

        screen.Clear(&h101020FF)
        screen.DrawRect(px - 20, py - 20, 40, 40, &h40C040FF)
        screen.DrawRect(cx - 15, cy - 1, 30, 3, &hFF4040FF)
        screen.DrawRect(cx - 1, cy - 15, 3, 30, &hFF4040FF)
        screen.DrawText("total x=" + Int(totalX).ToStr() + " y=" + Int(totalY).ToStr() + " wheel=" + Int(wheel).ToStr(), 40, 30, &hFFFFFFFF, font)
        screen.DrawText("last mouse button: " + lastButton, 40, 64, &hFFFFFFFF, font)
        hint = iif(move.captured, "captured: Esc to release", "click to capture")
        screen.DrawText(hint + ", WASD moves the square", 40, 660, &hA0A0A0FF, font)
        screen.SwapBuffers()
    end while
end sub

function clamp(v as float, lo as float, hi as float) as float
    if v < lo then return lo
    if v > hi then return hi
    return v
end function

function iif(cond as boolean, a as dynamic, b as dynamic) as dynamic
    if cond then return a
    return b
end function
