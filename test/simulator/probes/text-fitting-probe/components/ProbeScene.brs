' Text fitting probe: three pages, Play advances. See README.md.
sub init()
    m.top.backgroundURI = ""
    m.top.backgroundColor = "0x101010FF"
    m.font = "font:LargeSystemFont"
    m.content = invalid
    m.acute = Chr(769) ' COMBINING ACUTE ACCENT
    showPage(1)
    m.top.setFocus(true)
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if press and key = "play"
        showPage(m.page mod 3 + 1)
        return true
    end if
    return false
end function

sub showPage(page as integer)
    if m.content <> invalid then m.top.removeChild(m.content)
    m.content = m.top.createChild("Group")
    m.page = page
    if page = 1
        pageScrolling()
    else if page = 2
        pageEllipsisMarks()
    else
        pageWrapMarks()
    end if
    print "PROBE|page|"; page
end sub

function addLabel(text as string, x as float, y as float, width as float, font as string) as object
    label = m.content.createChild("Label")
    label.font = font
    label.color = "0xFFFFFFFF"
    label.text = text
    label.translation = [x, y]
    label.width = width
    return label
end function

sub addMarker(x as float, y as float, width as float)
    rect = m.content.createChild("Rectangle")
    rect.color = "0x3080FFFF"
    rect.translation = [x, y]
    rect.width = width
    rect.height = 4
end sub

sub addCaption(text as string, x as float, y as float)
    addLabel(text, x, y, 0, "font:SmallestSystemFont").color = "0xA0A0A0FF"
end sub

' The width of `text` in `font` on this device: an unconstrained Label's bounding rect.
function textWidth(text as string, font as string) as float
    label = addLabel(text, -3000, -3000, 0, font)
    width = label.localBoundingRect().width
    m.content.removeChild(label)
    return width
end function

' Page 1: a Label (top) and a ScrollingLabel with repeatCount=0 (bottom) at the same width.
sub pageScrolling()
    addCaption("page 1: Label (top) vs ScrollingLabel repeatCount=0 (bottom), same width (blue bar)", 60, 30)
    texts = ["AVAWAY To Ty Yo Wa LT Te Fe P. V.", "The quick brown fox jumps over the lazy dog"]
    widths = [200, 300, 420]
    for c = 0 to 1
        x = 60 + c * 920
        for r = 0 to 2
            y = 90 + r * 160
            w = widths[r]
            addCaption("width " + w.toStr(), x, y)
            addMarker(x, y + 34, w)
            addLabel(texts[c], x, y + 40, w, m.font)
            sl = m.content.createChild("ScrollingLabel")
            sl.font = m.font
            sl.color = "0xFFFFFFFF"
            sl.text = texts[c]
            sl.maxWidth = w
            sl.repeatCount = 0
            sl.translation = [x, y + 95]
        end for
    end for
end sub

' Page 2: single-line Labels swept across the widths where "Café" is cut, decomposed (left)
' and precomposed (right). A left row showing "Cafe..." means the cut split e from its accent.
sub pageEllipsisMarks()
    decomposed = "Cafe" + m.acute + " Cafe" + m.acute + " Cafe" + m.acute
    precomposed = "Caf" + Chr(233) + " Caf" + Chr(233) + " Caf" + Chr(233)
    wShort = textWidth("Caf...", m.font)
    wBare = textWidth("Cafe...", m.font)
    wFull = textWidth("Cafe" + m.acute + "...", m.font)
    wPre = textWidth("Caf" + Chr(233) + "...", m.font)
    print "PROBE|widths|Caf...="; wShort; "|Cafe...="; wBare; "|Cafe+acute...="; wFull; "|Caf+e-acute...="; wPre
    addCaption("page 2: decomposed e+U+0301 (left) vs precomposed U+00E9 (right), width sweep", 60, 30)
    ' 1 px steps through the widths where "Cafe..." (e without its accent) fits but "Café..." does not
    first = Int(wBare) - 9
    for i = 0 to 14
        w = first + i
        y = 80 + i * 64
        addCaption(w.toStr(), 60, y + 12)
        addLabel(decomposed, 180, y, w, m.font)
        addLabel(precomposed, 1000, y, w, m.font)
    end for
end sub

' Page 3: long unbroken words wrapped, decomposed (left) and precomposed (right); the bottom
' row limits them to two lines so the last line is ellipsized.
sub pageWrapMarks()
    decomposed = String(24, "e" + m.acute)
    precomposed = String(24, Chr(233))
    print "PROBE|widths|eeee...="; textWidth(String(4, Chr(233)) + "...", m.font); "|eeeee="; textWidth(String(5, Chr(233)), m.font); "|eee...="; textWidth(String(3, Chr(233)) + "...", m.font)
    addCaption("page 3: wrapped long word, decomposed (left) vs precomposed (right); bottom: numLines=2", 60, 30)
    widths = [130, 210, 290]
    for c = 0 to 1
        text = decomposed
        if c = 1 then text = precomposed
        for r = 0 to 2
            x = 60 + c * 920 + r * 300
            addMarker(x, 74, widths[r])
            label = addLabel(text, x, 80, widths[r], m.font)
            label.wrap = true
            limited = addLabel(text, x, 700, widths[r], m.font)
            limited.wrap = true
            limited.numLines = 2
        end for
    end for
end sub
