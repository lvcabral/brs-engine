' Part 1 (printed once): Label sizes for every font and string, and the height of three lines with lineSpacing 0.
' Part 2 (pages, Play shows the next one): ellipsizeOnBoundary on the left, the default cut on the right, both in
' MediumSystemFont over a box with the case's width. Every page prints its measurements one second after it is shown.
sub init()
    lf = chr(10)
    long = "A line that is far too long to fit the width"
    m.fonts = []
    for each name in ["SmallestSystemFont", "SmallestBoldSystemFont", "SmallSystemFont", "SmallBoldSystemFont", "MediumSystemFont", "MediumBoldSystemFont", "LargeSystemFont", "LargeBoldSystemFont", "ExtraLargeSystemFont", "ExtraLargeBoldSystemFont"]
        m.fonts.push({ id: name, font: "font:" + name })
    end for
    for each file in probeFontFiles()
        for each size in [24, 40]
            f = CreateObject("roSGNode", "Font")
            f.uri = "pkg:/fonts/" + file
            f.size = size
            m.fonts.push({ id: file + "@" + size.toStr(), font: f })
        end for
    end for
    m.cases = [
        { id: "city150", width: 150, text: "BIG CITY NIGHTS" }
        { id: "city180", width: 180, text: "BIG CITY NIGHTS" }
        { id: "city210", width: 210, text: "BIG CITY NIGHTS" }
        { id: "city240", width: 240, text: "BIG CITY NIGHTS" }
        { id: "citySp", width: 210, text: "BIG CITY    NIGHTS" }
        { id: "quick200", width: 200, text: "The quick brown fox jumps over" }
        { id: "quick260", width: 260, text: "The quick brown fox jumps over" }
        { id: "quick320", width: 320, text: "The quick brown fox jumps over" }
        { id: "first", width: 120, text: "Supercalifragilistic word" }
        { id: "firstOnly", width: 120, text: "Supercalifragilistic" }
        { id: "hyphen", width: 200, text: "Well-known world-wide web" }
        { id: "comma", width: 200, text: "Hello,world,again,and,again" }
        { id: "wrapMax2", width: 300, wrap: true, maxLines: 2, text: long + " " + long }
        { id: "wrapNum2", width: 300, wrap: true, numLines: 2, text: long + " " + long }
        { id: "wrapH80", width: 300, height: 80, wrap: true, text: long + " " + long }
        { id: "wrapFirst", width: 120, wrap: true, maxLines: 2, text: "Supercalifragilisticexpialidocious word" }
        { id: "wrapLastLong", width: 300, wrap: true, maxLines: 2, text: "One two" + lf + "Supercalifragilisticexpialidocious" }
        { id: "nl", width: 200, text: "BIG CITY NIGHTS" + lf + "Two" }
        { id: "center", width: 200, horizAlign: "center", text: "BIG CITY NIGHTS" }
        { id: "right", width: 200, horizAlign: "right", text: "BIG CITY NIGHTS" }
        { id: "cyr", width: 260, text: "Съешь же ещё этих мягких булок" }
        { id: "tabs", width: 200, text: "BIG" + chr(9) + "CITY NIGHTS" }
        { id: "nbsp", width: 200, text: "BIG CITY" + chr(160) + "NIGHTS" }
        { id: "exact", width: 2000, text: "BIG CITY NIGHTS" }
    ]
    m.perPage = 12
    m.page = -1
    m.timer = CreateObject("roSGNode", "Timer")
    m.timer.duration = 1
    m.timer.observeField("fire", "report")
    m.top.setFocus(true)
    buildMeasure()
    nextPage()
end sub

sub buildMeasure()
    root = m.top.findNode("measure")
    m.measured = []
    for each f in m.fonts
        for each s in probeStrings()
            n = root.createChild("Label")
            n.font = f.font
            n.text = s.text
            m.measured.push({ id: f.id + "|" + s.id, node: n })
        end for
        n = root.createChild("Label")
        n.font = f.font
        n.width = 1800
        n.wrap = true
        n.lineSpacing = 0
        n.text = "Hg" + chr(10) + "Hg" + chr(10) + "Hg"
        m.measured.push({ id: f.id + "|three", node: n })
    end for
end sub

sub nextPage()
    if (m.page + 1) * m.perPage >= m.cases.count() then return
    m.page = m.page + 1
    root = m.top.findNode("page")
    root.removeChildrenIndex(root.getChildCount(), 0)
    m.shown = []
    for i = 0 to m.perPage - 1
        index = m.page * m.perPage + i
        if index >= m.cases.count() then exit for
        c = m.cases[index]
        x = 20 + (i \ 6) * 960
        y = 10 + (i mod 6) * 178
        title = root.createChild("Label")
        title.translation = [x, y]
        title.font = "font:SmallestSystemFont"
        title.color = "0x80C0FFFF"
        title.text = c.id
        m.shown.push({ id: c.id, boundary: addCase(root, c, true, x, y + 34), plain: addCase(root, c, false, x + 475, y + 34) })
    end for
    m.timer.control = "start"
end sub

function addCase(root as object, c as object, boundary as boolean, x as integer, y as integer) as object
    area = root.createChild("Rectangle")
    area.translation = [x, y]
    area.color = "0x404080FF"
    area.width = c.width
    if area.width > 440 then area.width = 440
    area.height = 2
    if c.height <> invalid then area.height = c.height
    n = root.createChild("Label")
    n.translation = [x, y]
    n.color = "0xFFFFFFFF"
    n.font = "font:MediumSystemFont"
    n.ellipsizeOnBoundary = boundary
    for each field in ["width", "height", "wrap", "numLines", "maxLines", "horizAlign"]
        if c[field] <> invalid then n.setField(field, c[field])
    end for
    n.text = c.text
    return n
end function

sub report()
    if m.page = 0 then
        for each s in m.measured
            r = s.node.boundingRect()
            print "PROBE|sg|" + s.id + "|w=" + Int(r.width).toStr() + "|h=" + Int(r.height).toStr()
        end for
    end if
    for each s in m.shown
        print "PROBE|cut|" + s.id + "|boundary|" + rel(s.boundary)
        print "PROBE|cut|" + s.id + "|plain|" + rel(s.plain)
    end for
    print "PROBE|page" + (m.page + 1).toStr() + " done"
end sub

function rel(n as object) as string
    r = n.boundingRect()
    t = n.translation
    return "x=" + Int(r.x - t[0]).toStr() + "|y=" + Int(r.y - t[1]).toStr() + "|w=" + Int(r.width).toStr() + "|h=" + Int(r.height).toStr() + "|ellipsized=" + n.isTextEllipsized.toStr()
end function

function onKeyEvent(key as string, press as boolean) as boolean
    if press and key = "play" then nextPage()
    return key = "play"
end function
