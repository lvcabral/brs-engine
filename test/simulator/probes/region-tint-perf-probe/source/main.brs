' Times tinted draws of regions from one atlas bitmap, each preceded by an roRegion/roBitmap setting that leaves
' the pixels alone (the way a game steps sprite frames out of an atlas), and prints an MD5 of the drawn pixels
' so engine builds can be compared for identical output. See README.md.
sub Main()
    screen = CreateObject("roScreen", true, 1280, 720)
    atlas = makeAtlas()
    regions = []
    ' Columns 0-30 only, so the Offset case can always step one cell right and back.
    for i = 0 to 30
        regions.Push(CreateObject("roRegion", atlas, i * 64, 0, 64, 64))
    end for
    target = CreateObject("roBitmap", {width: 1280, height: 720, AlphaEnable: true})
    tints = [&hFF8080FF, &h80FF80FF]
    cases = ["none", "SetPretranslation", "Offset", "SetScaleMode", "SetWrap", "region.SetAlphaEnable", "bitmap.SetAlphaEnable", "scaled.smooth", "rotated.smooth", "transformed.smooth", "distinct.tints"]
    print "PROBE|start"
    for each name in cases
        for each rgn in regions
            rgn.SetScaleMode(0)
        end for
        for pass = 1 to 3
            target.Clear(&h000000FF)
            ms = drawCase(name, target, atlas, regions, tints)
            print "PROBE|" + name + "|run" + pass.ToStr() + "|" + ms.ToStr() + "ms|md5=" + digest(target)
        end for
        screen.DrawObject(0, 0, target)
        screen.SwapBuffers()
    end for
    print "PROBE|done"
end sub

function drawCase(name as string, target as object, atlas as object, regions as object, tints as object) as integer
    draws = 400
    t = CreateObject("roTimespan")
    for i = 0 to draws - 1
        rgn = regions[i mod regions.Count()]
        if name = "SetPretranslation"
            rgn.SetPretranslation(0, 0)
        else if name = "Offset"
            ' Step to the next frame and back, as an animation stepping through a strip does.
            rgn.Offset(64, 0, 0, 0)
            rgn.Offset(-64, 0, 0, 0)
        else if name = "SetScaleMode"
            rgn.SetScaleMode(1)
        else if name = "SetWrap"
            rgn.SetWrap(false)
        else if name = "region.SetAlphaEnable"
            rgn.SetAlphaEnable(true)
        else if name = "bitmap.SetAlphaEnable"
            atlas.SetAlphaEnable(true)
        end if
        x = (i * 37) mod 1216 + 32
        y = (i * 53) mod 656 + 32
        if name = "scaled.smooth"
            rgn.SetScaleMode(1)
            target.DrawScaledObject(x, y, 1.37, 0.81, rgn, tints[i mod 2])
        else if name = "rotated.smooth"
            rgn.SetScaleMode(1)
            target.DrawRotatedObject(x, y, 30, rgn, tints[i mod 2])
        else if name = "transformed.smooth"
            rgn.SetScaleMode(1)
            target.DrawTransformedObject(x, y, 15, 1.6, 2.3, rgn, tints[i mod 2])
        else if name = "distinct.tints"
            ' A new color on every draw, as lighting or fog by distance gives.
            target.DrawObject(x, y, rgn, &hFF0000FF - ((i mod 200) << 16))
        else
            target.DrawObject(x, y, rgn, tints[i mod 2])
        end if
    end for
    return t.TotalMilliseconds()
end function

' A 2048x1024 atlas of 64x64 cells, each a different color with a lighter inner square.
function makeAtlas() as object
    atlas = CreateObject("roBitmap", {width: 2048, height: 1024, AlphaEnable: true})
    for row = 0 to 15
        for col = 0 to 31
            c = (((col * 8) and &hFF) << 24) + (((row * 16) and &hFF) << 16) + ((((col + row) * 4) and &hFF) << 8) + &hFF
            atlas.DrawRect(col * 64, row * 64, 64, 64, c)
            atlas.DrawRect(col * 64 + 16, row * 64 + 16, 32, 32, c or &hC0C0C000)
        end for
    end for
    return atlas
end function

function digest(bmp as object) as string
    ba = bmp.GetPng(0, 0, bmp.GetWidth(), bmp.GetHeight())
    d = CreateObject("roEVPDigest")
    d.Setup("md5")
    return d.Process(ba)
end function
