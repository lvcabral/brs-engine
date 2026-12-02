' Times roScreen.SwapBuffers on a double-buffered 1920x1080 roScreen, with enough drawing per frame to stay
' under the frame rate cap, then holds a fixed final frame for 10s for a screenshot. See README.md.
sub Main()
    screen = CreateObject("roScreen", true, 1920, 1080)
    w = screen.GetWidth()
    h = screen.GetHeight()
    print "PROBE|start|" + w.ToStr() + "x" + h.ToStr()
    for pass = 1 to 3
        frames = 120
        swapMs = 0
        t = CreateObject("roTimespan")
        s = CreateObject("roTimespan")
        for f = 1 to frames
            drawFrame(screen, w, h, f)
            s.Mark()
            screen.SwapBuffers()
            swapMs = swapMs + s.TotalMilliseconds()
        end for
        total = t.TotalMilliseconds()
        print "PROBE|run" + pass.ToStr() + "|frame=" + Str(total / frames).Trim() + "ms|swap=" + Str(swapMs / frames).Trim() + "ms"
    end for
    ' Final frame: the same pixels every run, for comparing screenshots.
    drawFrame(screen, w, h, 0)
    screen.SwapBuffers()
    print "PROBE|done"
    ' Long enough to take a screenshot of it.
    sleep(10000)
end sub

' 8000 rects in a grid, some translucent, shifted by the frame number.
sub drawFrame(screen as object, w as integer, h as integer, f as integer)
    screen.Clear(&h102030FF)
    screen.SetAlphaEnable(true)
    for i = 0 to 7999
        x = ((i * 47) + f * 7) mod (w - 40)
        y = ((i * 29) + f * 3) mod (h - 40)
        if i mod 3 = 0
            screen.DrawRect(x, y, 40, 40, ((i * 2654435761) and &hFFFFFF00) or &h80)
        else
            screen.DrawRect(x, y, 24, 24, ((i * 2246822519) and &hFFFFFF00) or &hFF)
        end if
    end for
end sub
