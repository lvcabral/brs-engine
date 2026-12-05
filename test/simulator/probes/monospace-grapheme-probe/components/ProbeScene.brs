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
    ]
    m.labels = []
    y = 40
    for each c in cases
        caption = m.top.createChild("Label")
        caption.font = "font:SmallestSystemFont"
        caption.color = "0xA0A0A0FF"
        caption.text = c[0]
        caption.translation = [60, y + 14]
        if c[2] > 0
            bar = m.top.createChild("Rectangle")
            bar.color = "0x3080FFFF"
            bar.translation = [360, y - 4]
            bar.width = c[2]
            bar.height = 4
        end if
        label = m.top.createChild("MonospaceLabel")
        label.font = "font:LargeSystemFont"
        label.color = "0xFFFFFFFF"
        label.characterWidth = 40
        label.width = c[2]
        if c.Count() > 3 then label.ellipsisText = c[3]
        label.text = c[1]
        label.translation = [360, y]
        print "PROBE|"; c[0]; "|width="; label.localBoundingRect().width; "|ellipsized="; label.isTextEllipsized
        m.labels.push([c[0], label])
        y = y + 86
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

' isTextEllipsized again after the labels have been rendered.
sub onRendered()
    for each entry in m.labels
        print "PROBE|rendered|"; entry[0]; "|ellipsized="; entry[1].isTextEllipsized
    end for
    print "PROBE|done"
end sub
