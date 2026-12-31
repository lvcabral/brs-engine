' Measures text with roFontRegistry (the roScreen path) before the scene starts, then shows ProbeScene.
sub Main()
    print "PROBE|start"
    reg = CreateObject("roFontRegistry")
    strings = probeStrings()
    for each spec in [{ name: "default", size: 24 }, { name: "default", size: 36 }, { name: "default", size: 48 }]
        reportFont("sys" + spec.size.toStr(), reg.GetDefaultFont(spec.size, false, false), strings)
    end for
    for each file in probeFontFiles()
        before = reg.GetFamilies()
        reg.Register("pkg:/fonts/" + file)
        family = invalid
        for each f in reg.GetFamilies()
            known = false
            for each b in before
                if b = f then known = true
            end for
            if not known then family = f
        end for
        if family = invalid then family = familyOf(file, reg.GetFamilies())
        if family = invalid then
            print "PROBE|reg|" + file + "|no family"
        else
            for each size in [24, 40]
                reportFont(file + "@" + size.toStr(), reg.GetFont(family, size, false, false), strings)
            end for
        end if
    end for
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    screen.CreateScene("ProbeScene")
    screen.show()
    while true
        msg = wait(0, port)
        if type(msg) = "roSGScreenEvent" and msg.isScreenClosed() then return
    end while
end sub

sub reportFont(id as string, font as object, strings as object)
    if font = invalid then
        print "PROBE|reg|" + id + "|no font"
        return
    end if
    print "PROBE|reg|" + id + "|lineHeight=" + font.GetOneLineHeight().toStr() + "|ascent=" + font.GetAscent().toStr() + "|descent=" + font.GetDescent().toStr() + "|maxAdvance=" + font.GetMaxAdvance().toStr()
    for each s in strings
        print "PROBE|reg|" + id + "|" + s.id + "|w=" + font.GetOneLineWidth(s.text, 10000).toStr()
    end for
end sub

' A font that was already registered (the engine bundles DejaVu) adds no family: match the file name instead.
function familyOf(file as string, families as object) as dynamic
    key = squash(file)
    best = invalid
    for each f in families
        k = squash(f)
        if k <> "" and Left(key, Len(k)) = k and (best = invalid or Len(k) > Len(squash(best))) then best = f
    end for
    return best
end function

function squash(s as string) as string
    r = CreateObject("roRegex", "[^a-z0-9]", "g")
    return r.ReplaceAll(LCase(s), "")
end function
