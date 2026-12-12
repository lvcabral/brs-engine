' Each case runs through a Label and a MultiStyleLabel side by side, both in SmallSystemFont.
' Play shows the next page. Every page prints its measurements one second after it is shown.
sub init()
    lf = chr(10)
    long = "A line that is far too long to fit the width"
    m.cases = [
        { id: "w0", text: "One" + lf + "Two longer" }
        { id: "w440", width: 440, text: "One" + lf + "Two longer" }
        { id: "w440three", width: 440, text: "One" + lf + "Two" + lf + "Three" }
        { id: "w440wrap", width: 440, wrap: true, text: "One" + lf + "Two longer" }
        { id: "longFirst", width: 440, text: long + lf + "Two" }
        { id: "longSecond", width: 440, text: "One" + lf + long }
        { id: "longBoth", width: 440, text: long + lf + long }
        { id: "longMiddle", width: 440, text: "One" + lf + long + lf + "Three" }
        { id: "longBoundary", width: 440, ellipsizeOnBoundary: true, text: long + lf + "Two" }
        { id: "fitsJoined", width: 90, text: "One" + lf + "Two" }
        { id: "leading", width: 440, text: lf + "Two" }
        { id: "blank", width: 440, text: "One" + lf + lf + "Three" }
        { id: "trailing", width: 440, text: "One" + lf }
        { id: "only", width: 440, text: lf }
        { id: "crlf", width: 440, text: "One" + chr(13) + lf + "Two" }
        { id: "noNewline", width: 440, text: "One Two" }
        { id: "h40", width: 440, height: 40, text: "One" + lf + "Two" + lf + "Three" }
        { id: "h80", width: 440, height: 80, text: "One" + lf + "Two" + lf + "Three" }
        { id: "h95partial", width: 440, height: 95, displayPartialLines: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "h20", width: 440, height: 20, text: "One" + lf + "Two" }
        { id: "num1", width: 440, numLines: 1, text: "One" + lf + "Two" + lf + "Three" }
        { id: "num2", width: 440, numLines: 2, text: "One" + lf + "Two" + lf + "Three" }
        { id: "num3of2", width: 440, numLines: 3, text: "One" + lf + "Two" }
        { id: "max1", width: 440, maxLines: 1, text: "One" + lf + "Two" + lf + "Three" }
        { id: "max2", width: 440, maxLines: 2, text: "One" + lf + "Two" + lf + "Three" }
        { id: "max2wrap", width: 440, maxLines: 2, wrap: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "center", width: 440, horizAlign: "center", text: "One" + lf + "Two longer" }
        { id: "right", width: 440, horizAlign: "right", text: "One" + lf + "Two longer" }
        { id: "vcenter", width: 440, height: 120, vertAlign: "center", text: "One" + lf + "Two longer" }
        { id: "vbottom", width: 440, height: 120, vertAlign: "bottom", text: "One" + lf + "Two longer" }
        { id: "w0h120", height: 120, text: "One" + lf + "Two longer" }
        { id: "w0num2", numLines: 2, text: "One" + lf + "Two longer" }
        { id: "w0long", text: long + lf + "Two" }
        { id: "spacing30", width: 440, lineSpacing: 30, text: "One" + lf + "Two longer" }
        { id: "spacing0", width: 440, lineSpacing: 0, text: "One" + lf + "Two longer" }
        { id: "wrapMax1", width: 440, wrap: true, maxLines: 1, text: long }
        { id: "wrapNum1", width: 440, wrap: true, numLines: 1, text: long }
        { id: "wrapH40", width: 440, wrap: true, height: 40, text: long }
        { id: "wrapMaxMid", width: 440, wrap: true, maxLines: 2, text: "One" + lf + long }
        { id: "wrapNum3", width: 440, wrap: true, numLines: 3, text: long }
        { id: "wrapW0", wrap: true, text: "One" + lf + "Two" }
        { id: "wrapTrailing", width: 440, wrap: true, text: "One" + lf }
        { id: "wrapBlank", width: 440, wrap: true, text: "One" + lf + lf + "Three" }
        { id: "wrapH20", width: 440, wrap: true, height: 20, text: "One" + lf + "Two" }
        { id: "trailing2", width: 440, text: "One" + lf + lf }
        { id: "h20one", width: 440, height: 20, text: "One" }
        { id: "h70partial", width: 440, height: 70, displayPartialLines: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "h20partial", width: 440, height: 20, displayPartialLines: true, text: "One" + lf + "Two" }
        { id: "h70wrapPart", width: 440, height: 70, wrap: true, displayPartialLines: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "h70partBottom", width: 440, height: 70, vertAlign: "bottom", displayPartialLines: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "h70partCenter", width: 440, height: 70, vertAlign: "center", displayPartialLines: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "num3bottom", width: 440, numLines: 3, vertAlign: "bottom", text: "One" + lf + "Two" }
        { id: "num3center", width: 440, numLines: 3, vertAlign: "center", text: "One" + lf + "Two" }
        { id: "w0center", horizAlign: "center", text: "One" + lf + "Two longer" }
        { id: "w0right", horizAlign: "right", text: "One" + lf + "Two longer" }
        { id: "max2long", width: 440, maxLines: 2, text: "One" + lf + long + lf + "Three" }
        { id: "h82", width: 440, height: 82, text: "One" + lf + "Two" }
        { id: "h81", width: 440, height: 81, text: "One" + lf + "Two" }
        { id: "styled", width: 440, styled: true, text: "One <big>big" + lf + "Two</big> end" }
        { id: "wrapH40nl", width: 440, wrap: true, height: 40, text: "One" + lf + "Two" }
        { id: "wrapH80nl", width: 440, wrap: true, height: 90, text: "One" + lf + "Two" + lf + "Three" }
        { id: "wrapH90mid", width: 440, wrap: true, height: 90, text: "One" + lf + long + lf + "Three" }
        { id: "h40long", width: 440, height: 40, text: long + lf + "Two" }
        { id: "h40max3", width: 440, height: 40, maxLines: 3, numLines: 3, text: "One" + lf + "Two" + lf + "Three" }
        { id: "trailBottom", width: 440, height: 120, vertAlign: "bottom", text: "One" + lf }
        { id: "trailH40bottom", width: 440, height: 40, vertAlign: "bottom", text: "One" + lf }
        { id: "trailH40center", width: 440, height: 40, vertAlign: "center", text: "One" + lf }
        { id: "bigLine2", width: 440, styled: true, text: "One" + lf + "<big>Two</big>" }
        { id: "bigLine2h85", width: 440, height: 85, styled: true, text: "One" + lf + "<big>Two</big>" }
        { id: "bigLine2h95", width: 440, height: 95, styled: true, text: "One" + lf + "<big>Two</big>" }
        { id: "bigNum3", width: 440, numLines: 3, styled: true, text: "<big>One</big>" + lf + "Two" }
        { id: "bigNum3last", width: 440, numLines: 3, styled: true, text: "One" + lf + "<big>Two</big>" }
        { id: "rot30", width: 440, rotation: -0.3, styled: true, text: "One <big>big</big> end" + lf + "Two" }
        { id: "rot90", width: 150, rotation: -1.5708, text: "One" + lf + "Two" }
        { id: "rotPart", width: 200, height: 50, rotation: -0.3, displayPartialLines: true, text: "One" + lf + "Two" + lf + "Three" }
        { id: "rotCenter", width: 300, rotation: -0.3, horizAlign: "center", text: "One" + lf + "Two longer" }
        { id: "rotWrap", width: 200, rotation: -0.3, wrap: true, text: "One" + lf + "Two" }
        { id: "wrapBoth", width: 440, wrap: true, text: long + lf + long }
    ]
    m.perPage = 12
    m.page = -1
    m.timer = CreateObject("roSGNode", "Timer")
    m.timer.duration = 1
    m.timer.observeField("fire", "report")
    m.top.setFocus(true)
    nextPage()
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
        m.shown.push({ id: c.id, label: addCase(root, "Label", c, x, y + 34), msl: addCase(root, "MultiStyleLabel", c, x + 475, y + 34) })
    end for
    m.timer.control = "start"
end sub

function addCase(root as object, nodeType as string, c as object, x as integer, y as integer) as object
    area = root.createChild("Rectangle")
    area.translation = [x, y]
    area.color = "0x404080FF"
    area.width = 440
    if c.width <> invalid then area.width = c.width
    area.height = 2
    if c.height <> invalid then area.height = c.height
    if c.rotation <> invalid then area.rotation = c.rotation
    n = root.createChild(nodeType)
    n.translation = [x, y]
    n.color = "0xFFFFFFFF"
    if nodeType = "Label"
        n.font = "font:SmallSystemFont"
        if c.lineSpacing <> invalid then n.lineSpacing = c.lineSpacing
    else
        styles = { "default": { "fontUri": "font:SmallSystemFont", "color": "#FFFFFFFF" } }
        if c.styled = true then styles.big = { "fontUri": "font:LargeSystemFont", "color": "#FFFF00FF" }
        n.drawingStyles = styles
    end if
    for each field in ["width", "height", "wrap", "numLines", "maxLines", "horizAlign", "vertAlign", "displayPartialLines", "ellipsizeOnBoundary", "rotation"]
        if c[field] <> invalid then n.setField(field, c[field])
    end for
    n.text = c.text
    return n
end function

sub report()
    if m.page = 0 then print "PROBE|start"
    for each s in m.shown
        ' Relative to the node's translation
        print "PROBE|" + s.id + "|label|" + rel(s.label)
        print "PROBE|" + s.id + "|msl|" + rel(s.msl)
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
