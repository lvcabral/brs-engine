' Times calls to built-in functions and Draw2D methods in tight loops, where the cost of each call (more than the
' drawing) adds up the way it does in a game drawing thousands of small things a frame. See README.md.
sub Main()
    print "PROBE|start"
    target = CreateObject("roBitmap", {width: 256, height: 256, AlphaEnable: false})
    sprite = CreateObject("roBitmap", {width: 8, height: 8, AlphaEnable: false})
    sprite.Clear(&h00FF00FF)
    arr = [1, 2, 3]
    cases = ["DrawRect", "DrawLine", "DrawObject", "Count", "DrawTempRegion"]
    for pass = 1 to 3
        for each name in cases
            t = CreateObject("roTimespan")
            if name = "DrawRect"
                for i = 1 to 100000
                    target.DrawRect(i mod 200, i mod 100, 8, 8, &hFF0000FF)
                end for
            else if name = "DrawLine"
                for i = 1 to 100000
                    target.DrawLine(i mod 200, 10, i mod 200, 20, &hFF0000FF)
                end for
            else if name = "DrawObject"
                for i = 1 to 100000
                    target.DrawObject(i mod 200, i mod 100, sprite)
                end for
            else if name = "Count"
                for i = 1 to 100000
                    n = arr.Count()
                end for
            else if name = "DrawTempRegion"
                for i = 1 to 100000
                    target.DrawObject(i mod 200, i mod 100, CreateObject("roRegion", sprite, 0, 0, 8, 8))
                end for
            end if
            print "PROBE|" + name + "|run" + pass.ToStr() + "|" + t.TotalMilliseconds().ToStr() + "ms"
        end for
    end for
    print "PROBE|done"
end sub
