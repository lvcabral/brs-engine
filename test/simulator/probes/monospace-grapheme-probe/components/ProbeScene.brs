' MonospaceLabel grapheme probe: how many cells combining marks, emoji and flags take,
' and where the ellipsis cuts them. See README.md.
sub init()
    m.top.backgroundURI = ""
    m.top.backgroundColor = "0x101010FF"
    acute = Chr(769) ' COMBINING ACUTE ACCENT
    smile = Chr(&h1F600) ' GRINNING FACE (outside the BMP)
    flag = Chr(&h1F1E7) + Chr(&h1F1F7) ' regional indicators B + R
    cases = [
        ["plain", "CafeX", 0],
        ["decomposed", "Cafe" + acute + "X", 0],
        ["precomposed", "Caf" + Chr(233) + "X", 0],
        ["emoji", "A" + smile + "B", 0],
        ["flag", "A" + flag + "B", 0],
        ["cut-decomposed", String(12, "e" + acute), 280],
        ["cut-precomposed", String(12, Chr(233)), 280],
        ["cut-emoji", String(12, "A" + smile), 280],
        ["cut-flag", String(12, flag), 280],
        ["cut-ascii", "abcdefghijkl", 280],
        ["cut-ellipsis-char", "abcdefghijkl", 280, Chr(8230)], ' ellipsisText = U+2026
        ["cut-ellipsis-ascii", "abcdefghijkl", 280, "~~"],
        ' ellipsizeOnBoundary: [name, text, width, ellipsisText, wordBreakChars]
        ["boundary-space", "ab cdefghijkl", 280, invalid, ""],
        ["boundary-hyphen", "ab-cdefghijkl", 280, invalid, ""],
        ' en dash break char (E2 80 93); right single quote (E2 80 99) shares its 0x80 byte
        ["boundary-dash", "ab" + Chr(8217) + "cdefgh", 400, invalid, Chr(8211)],
    ]
    ' ellipsizeOnBoundary rows, second column. Break bytes are matched one byte at a time:
    ' U+07DF (DF 9F) shares its 9F byte with the emoji's F0 9F 98 80.
    boundary = [
        ["boundary-early-hyphen", "a-bcdefghij", 280, invalid, ""],
        ["boundary-last-hyphen", "abc-efghij", 280, invalid, ""],
        ["boundary-none", "abcdefghijkl", 280, invalid, ""],
        ["boundary-emoji", "ab" + smile + "cdefghij", 400, invalid, Chr(&h7DF)],
    ]
    m.labels = []
    y = 40
    for each c in cases
        addRow(c, 60, 360, y)
        y = y + 70
    end for
    y = 180
    for each c in boundary
        addRow(c, 960, 1300, y)
        y = y + 90
    end for
    ' A plain Label as a control for when isTextEllipsized is set.
    plain = m.top.createChild("Label")
    plain.font = "font:LargeSystemFont"
    plain.width = 280
    plain.text = "abcdefghijklmnopqrstuvwxyz"
    plain.translation = [1100, 40]
    print "PROBE|label|ellipsized="; plain.isTextEllipsized
    m.labels.push(["label", plain])
    m.timer = m.top.createChild("Timer")
    m.timer.duration = 1
    m.timer.observeField("fire", "onRendered")
    m.timer.control = "start"
end sub

' One captioned MonospaceLabel: [name, text, width, ellipsisText, wordBreakChars]. A width
' draws a bar above the label; a wordBreakChars entry turns on ellipsizeOnBoundary.
sub addRow(c as object, captionX as integer, x as integer, y as integer)
    caption = m.top.createChild("Label")
    caption.font = "font:SmallestSystemFont"
    caption.color = "0xA0A0A0FF"
    caption.text = c[0]
    caption.translation = [captionX, y + 10]
    if c[2] > 0
        bar = m.top.createChild("Rectangle")
        bar.color = "0x3080FFFF"
        bar.translation = [x, y - 4]
        bar.width = c[2]
        bar.height = 4
    end if
    label = m.top.createChild("MonospaceLabel")
    label.font = "font:LargeSystemFont"
    label.color = "0xFFFFFFFF"
    label.characterWidth = 40
    label.width = c[2]
    if c.Count() > 3 and c[3] <> invalid then label.ellipsisText = c[3]
    if c.Count() > 4
        label.ellipsizeOnBoundary = true
        label.wordBreakChars = c[4]
    end if
    label.text = c[1]
    label.translation = [x, y]
    print "PROBE|"; c[0]; "|width="; label.localBoundingRect().width; "|ellipsized="; label.isTextEllipsized
    m.labels.push([c[0], label])
end sub

' isTextEllipsized again after the labels have been rendered.
sub onRendered()
    for each entry in m.labels
        print "PROBE|rendered|"; entry[0]; "|ellipsized="; entry[1].isTextEllipsized
    end for
    print "PROBE|done"
end sub
