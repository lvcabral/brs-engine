sub init()
    m.msl = m.top.findNode("msl")
    m.msl.drawingStyles = {
        "default": { "fontUri": "font:SystemFontFile", "fontSize": 30, "color": "#FFFFFFFF" }
        "big": { "fontUri": "font:SystemFontFile", "fontSize": 50, "color": "#FFFF00FF" }
        "bold": { "fontUri": "font:BoldSystemFontFile", "fontSize": 30, "color": "#00FFFFFF" }
    }
    dyn = m.top.findNode("dyn")
    y = 20
    ' Reference: the fixed system fonts' sizes, and the file fonts at the same sizes
    m.dynCases = []
    for each c in [
        { id: "refMedium", font: "font:MediumSystemFont" }
        { id: "refMediumBold", font: "font:MediumBoldSystemFont" }
        { id: "refLarge", font: "font:LargeSystemFont" }
        { id: "fileAtMedium", uri: "font:SystemFontFile", sizeOf: "refMedium" }
        { id: "boldFileAtMediumBold", uri: "font:BoldSystemFontFile", sizeOf: "refMediumBold" }
        { id: "fileAtLarge", uri: "font:SystemFontFile", sizeOf: "refLarge" }
        { id: "dynFile40", uri: "font:SystemFontFile", size: 40 }
        { id: "dynFileUpper", uri: "FONT:SYSTEMFONTFILE", size: 40 }
        { id: "dynFileNoSize", uri: "font:SystemFontFile" }
        { id: "dynPrefixCap", uri: "Font:SystemFontFile", size: 40 }
        { id: "dynNameUpper", uri: "font:SYSTEMFONTFILE", size: 40 }
        { id: "dynBoldLower", uri: "font:boldsystemfontfile", size: 40 }
        { id: "dynUnknownFile", uri: "font:NoSuchFontFile", size: 40 }
        { id: "dynUriMedium", uri: "font:MediumSystemFont", size: 40 }
        { id: "dynUriLargeBold", uri: "font:LargeBoldSystemFont", size: 20 }
        { id: "dynUriSmallestUpper", uri: "font:SMALLESTSYSTEMFONT", size: 60 }
        { id: "dynStrFile", fontStr: "font:SystemFontFile" }
        { id: "dynStrBoldFile", fontStr: "font:BoldSystemFontFile" }
    ]
        lbl = CreateObject("roSGNode", "Label")
        lbl.id = c.id
        lbl.text = "Probe Text 123"
        lbl.color = "0xFFFFFFFF"
        lbl.translation = [0, y]
        if c.font <> invalid
            lbl.font = c.font
        else if c.fontStr <> invalid
            lbl.font = c.fontStr
        else
            f = CreateObject("roSGNode", "Font")
            f.uri = c.uri
            if c.size <> invalid
                f.size = c.size
            else if c.sizeOf <> invalid
                f.size = dyn.findNode(c.sizeOf).font.size
            end if
            lbl.font = f
        end if
        dyn.appendChild(lbl)
        m.dynCases.push(c.id)
        y = y + 60
    end for
    m.timer = CreateObject("roSGNode", "Timer")
    m.timer.duration = 1
    m.timer.observeField("fire", "report")
    m.timer.control = "start"
end sub

function fontInfo(f as dynamic) as string
    if f = invalid then return "font=invalid"
    if type(f) <> "roSGNode" then return "font=" + type(f)
    return "uri=" + f.uri + "|size=" + f.size.toStr()
end function

function rectInfo(n as object) as string
    r = n.boundingRect()
    return "w=" + Int(r.width).toStr() + "|h=" + Int(r.height).toStr()
end function

sub report()
    print "PROBE|start"
    for each id in ["xmlDefault", "xmlMedium", "xmlFile40", "xmlBoldFile40", "xmlFileNoSize", "xmlFileLower", "xmlFontAttr"]
        n = m.top.findNode(id)
        print "PROBE|" + id + "|" + fontInfo(n.font) + "|" + rectInfo(n)
    end for
    for each id in ["slFile40", "slFile20", "slBoldFile40", "slFileNoSize", "slMedium40", "slMedium20", "slNoUri", "slNoUri40"]
        n = m.top.findNode(id)
        print "PROBE|" + id + "|fontUri=" + n.fontUri + "|fontSize=" + n.fontSize.toStr() + "|" + rectInfo(n)
    end for
    print "PROBE|msl|" + rectInfo(m.msl)
    for each id in m.dynCases
        n = m.top.findNode(id)
        print "PROBE|" + id + "|" + fontInfo(n.font) + "|" + rectInfo(n)
    end for
    print "PROBE|done"
end sub
