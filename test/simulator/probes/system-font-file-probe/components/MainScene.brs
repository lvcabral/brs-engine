sub init()
    m.msl = m.top.findNode("msl")
    m.msl.drawingStyles = {
        "default": { "fontUri": "font:SystemFontFile", "fontSize": 30, "color": "#FFFFFFFF" }
        "big": { "fontUri": "font:SystemFontFile", "fontSize": 50, "color": "#FFFF00FF" }
        "bold": { "fontUri": "font:BoldSystemFontFile", "fontSize": 30, "color": "#00FFFFFF" }
    }
    ' MultiStyleLabel styles with a font name that does not resolve, and with only a fontSize
    m.mslCases = []
    y = 20
    for each c in [
        { id: "mslRef", style: { "fontUri": "font:MediumSystemFont", "fontSize": 30 } }
        { id: "mslUnknown", style: { "fontUri": "font:NoSuchFont", "fontSize": 30 } }
        { id: "mslPrefixCap", style: { "fontUri": "Font:SystemFontFile", "fontSize": 30 } }
        { id: "mslSizeOnly", style: { "fontSize": 60 } }
        { id: "mslNoStyle", style: invalid }
    ]
        msl = CreateObject("roSGNode", "MultiStyleLabel")
        msl.id = c.id
        msl.translation = [480, y]
        msl.width = 440
        styles = { "default": { "fontUri": "font:SmallSystemFont", "color": "#FFFFFFFF" } }
        if c.style <> invalid
            c.style.color = "#FFFF00FF"
            styles.x = c.style
        end if
        msl.drawingStyles = styles
        msl.text = "A <x>one" + chr(10) + "two</x> B"
        m.top.appendChild(msl)
        m.mslCases.push(c.id)
        y = y + 130
    end for
    ' One-line MultiStyleLabels sized to their text: the width tells which font a style resolved to
    y = 660
    for each c in [
        { id: "mswSmall", def: "font:SmallSystemFont", style: { "fontUri": "font:SmallSystemFont", "fontSize": 50 } }
        { id: "mswUnknown30", def: "font:SmallSystemFont", style: { "fontUri": "font:NoSuchFont", "fontSize": 30 } }
        { id: "mswUnknown50", def: "font:SmallSystemFont", style: { "fontUri": "font:NoSuchFont", "fontSize": 50 } }
        { id: "mswUnknownLargeDef", def: "font:LargeSystemFont", style: { "fontUri": "font:NoSuchFont", "fontSize": 50 } }
        { id: "mswPrefixCap50", def: "font:SmallSystemFont", style: { "fontUri": "Font:SystemFontFile", "fontSize": 50 } }
        { id: "mswMissingFile50", def: "font:SmallSystemFont", style: { "fontUri": "pkg:/fonts/none.ttf", "fontSize": 50 } }
        { id: "mswFile50", def: "font:SmallSystemFont", style: { "fontUri": "font:SystemFontFile", "fontSize": 50 } }
    ]
        msl = CreateObject("roSGNode", "MultiStyleLabel")
        msl.id = c.id
        msl.translation = [480, y]
        c.style.color = "#FFFF00FF"
        msl.drawingStyles = { "default": { "fontUri": c.def, "color": "#FFFFFFFF" }, "x": c.style }
        msl.text = "<x>Probe Text 123</x>"
        m.top.appendChild(msl)
        m.mslCases.push(c.id)
        y = y + 60
    end for
    ' What makes a style valid, and the font text uses without one
    y = 20
    for each c in [
        { id: "msvColorOnly", styles: { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "color": "#FFFF00FF" } }, text: "<x>Probe Text 123</x>" }
        { id: "msvUriOnly", styles: { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "fontUri": "font:LargeSystemFont" } }, text: "<x>Probe Text 123</x>" }
        { id: "msvUnknownUri", styles: { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "fontUri": "font:NoSuchFont" } }, text: "<x>Probe Text 123</x>" }
        { id: "msvEmptyUri", styles: { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "fontUri": "", "fontSize": 50 } }, text: "<x>Probe Text 123</x>" }
        { id: "msvNoStyles", styles: {}, text: "Probe Text 123" }
        { id: "msvNoDefault", styles: { "x": { "fontUri": "font:LargeSystemFont" } }, text: "Probe Text 123" }
        { id: "msvDefaultUnknown", styles: { "default": { "fontUri": "font:NoSuchFont" } }, text: "Probe Text 123" }
        { id: "msvDefaultSizeOnly", styles: { "default": { "fontSize": 50 } }, text: "Probe Text 123" }
        { id: "msvEmptyUriNoSize", styles: { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "fontUri": "" } }, text: "<x>Probe Text 123</x>" }
        { id: "msvUpperFixed", styles: { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "fontUri": "FONT:LARGESYSTEMFONT" } }, text: "<x>Probe Text 123</x>" }
        { id: "msvLiteralRef", styles: { "default": { "fontUri": "font:SmallSystemFont" } }, text: "<x>Probe Text 123</x>" }
    ]
        msl = CreateObject("roSGNode", "MultiStyleLabel")
        msl.id = c.id
        msl.translation = [1400, y]
        msl.color = "0xFFFFFFFF"
        msl.drawingStyles = c.styles
        msl.text = c.text
        m.top.appendChild(msl)
        m.mslCases.push(c.id)
        y = y + 70
    end for
    ' SimpleLabel fontUri spellings
    for each c in [
        { id: "slvPrefixCap", uri: "Font:SystemFontFile" }
        { id: "slvUnknown", uri: "font:NoSuchFont" }
        { id: "slvMissingFile", uri: "pkg:/fonts/none.ttf" }
    ]
        sl = CreateObject("roSGNode", "SimpleLabel")
        sl.id = c.id
        sl.translation = [1400, y]
        sl.text = "Probe Text 123"
        sl.fontUri = c.uri
        sl.fontSize = 40
        m.top.appendChild(sl)
        m.mslCases.push(c.id)
        y = y + 60
    end for
    ' Spelling grid: each uri through Font.uri, SimpleLabel.fontUri and a MultiStyleLabel style, all at size 50
    m.gridCases = []
    gy = 700
    for each uri in ["font:SystemFontFile", "Font:SystemFontFile", "FONT:SystemFontFile", "font:SYSTEMFONTFILE", "FONT:SYSTEMFONTFILE", "font:LargeSystemFont", "Font:LargeSystemFont", "FONT:LargeSystemFont", "font:LARGESYSTEMFONT", "FONT:LARGESYSTEMFONT", "font:NoSuchFont", "font:NoSuchFontFile", "font:BoldSystemFontFILE", "font:Whatever", "font:", "font:SmallSystemFontFile", "font:BoldSystemFont", "font:systemfontfile"]
        f = CreateObject("roSGNode", "Font")
        f.uri = uri
        f.size = 50
        lbl = CreateObject("roSGNode", "Label")
        lbl.text = "Probe Text 123"
        lbl.font = f
        sl = CreateObject("roSGNode", "SimpleLabel")
        sl.text = "Probe Text 123"
        sl.fontUri = uri
        sl.fontSize = 50
        msl = CreateObject("roSGNode", "MultiStyleLabel")
        msl.drawingStyles = { "default": { "fontUri": "font:SmallSystemFont" }, "x": { "fontUri": uri, "fontSize": 50 } }
        msl.text = "<x>Probe Text 123</x>"
        for each n in [lbl, sl, msl]
            n.translation = [1920, gy]
            m.top.appendChild(n)
        end for
        m.gridCases.push({ uri: uri, nodes: [lbl, sl, msl] })
    end for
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
    for each id in m.mslCases
        print "PROBE|" + id + "|" + rectInfo(m.top.findNode(id))
    end for
    for each g in m.gridCases
        print "PROBE|grid|" + g.uri + "|font=" + rectInfo(g.nodes[0]) + "|simple=" + rectInfo(g.nodes[1]) + "|msl=" + rectInfo(g.nodes[2])
    end for
    for each id in m.dynCases
        n = m.top.findNode(id)
        print "PROBE|" + id + "|" + fontInfo(n.font) + "|" + rectInfo(n)
    end for
    print "PROBE|done"
end sub
