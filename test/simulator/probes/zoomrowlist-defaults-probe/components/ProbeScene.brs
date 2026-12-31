' Each case builds a ZoomRowList with only the listed fields set, then prints where its rows and items are.
sub init()
    m.cases = [
        ["none", {}],
        ["noTitle", { showRowTitle: [false] }],
        ["noTitleNoCounter", { showRowTitle: [false], showRowCounter: [false] }],
        ["emptyTitles", {}],
        ["bigTitleFont", { rowTitleFont: "font:LargeBoldSystemFont" }],
        ["titleOffset", { rowTitleOffset: [[0, 40]] }],
        ["rowHeight300", { rowHeight: [300] }],
        ["rowHeight100", { rowHeight: [100] }],
        ["rowZoomHeight500", { rowZoomHeight: [500] }],
        ["rowZoomHeight200", { rowZoomHeight: [200] }],
        ["rowBoth", { rowHeight: [300], rowZoomHeight: [500] }],
        ["rowBothSmall", { rowHeight: [100], rowZoomHeight: [150] }],
        ["itemHeight100", { rowItemHeight: [100] }],
        ["itemHeight300", { rowItemHeight: [300] }],
        ["itemZoom200", { rowItemZoomHeight: [200] }],
        ["itemZoom400", { rowItemZoomHeight: [400] }],
        ["itemBoth", { rowItemHeight: [100], rowItemZoomHeight: [200] }],
        ["rowAndItem", { rowHeight: [300], rowItemHeight: [100] }],
        ["zoomRowAndItem", { rowZoomHeight: [500], rowItemZoomHeight: [200] }],
        ["allHeights", { rowHeight: [300], rowZoomHeight: [500], rowItemHeight: [100], rowItemZoomHeight: [200] }],
        ["allHeightsTight", { rowHeight: [150], rowZoomHeight: [250], rowItemHeight: [200], rowItemZoomHeight: [300] }],
        ["yOffset", { rowItemYOffset: [10] }],
        ["yZoomOffset", { rowItemZoomYOffset: [70] }],
        ["yOffsetsZero", { rowItemYOffset: [0], rowItemZoomYOffset: [0] }],
        ["spacingRow20", { spacingAfterRow: 20 }],
        ["spacingRow0", { spacingAfterRow: 0 }],
        ["spacingItem20", { spacingAfterRowItem: [20] }],
        ["spacingItem20Heights", { spacingAfterRowItem: [20], rowItemHeight: [100], rowItemZoomHeight: [200] }],
        ["spacingItem0", { spacingAfterRowItem: [0] }],
        ["titleOnly", { showRowCounter: [false] }],
        ["counterFontBig", { rowCounterFont: "font:LargeBoldSystemFont" }],
        ["titleOnlyCounterFontBig", { showRowCounter: [false], rowCounterFont: "font:LargeBoldSystemFont" }],
        ["counterOnlyTitleFontBig", { showRowTitle: [false], rowTitleFont: "font:LargeBoldSystemFont" }],
        ["bothFontsBig", { rowTitleFont: "font:LargeBoldSystemFont", rowCounterFont: "font:LargeBoldSystemFont" }],
        ["titleMedium", { rowTitleFont: "font:MediumSystemFont" }],
        ["titleSmall", { rowTitleFont: "font:SmallSystemFont" }],
        ["titleTiny", { rowTitleFont: "font:TinySystemFont" }],
        ["titleSize20", { titleSize: 20 }],
        ["titleSize60", { titleSize: 60 }],
        ["titleSize90", { titleSize: 90 }],
        ["counterOffset", { rowCounterOffset: [[900, 40]] }],
        ["perRowTitle", { showRowTitle: [true, false, true], showRowCounter: [false] }],
        ["perRowNone", { showRowTitle: [false, true], showRowCounter: [false] }],
        ["perRowHeight", { rowHeight: [300, 250], rowItemHeight: [100, 120, 140] }],
        ["spacingItemNeg", { spacingAfterRowItem: [-10], spacingAfterRow: -10 }],
        ["noDecoration", { rowDecorationComponentName: [] }]
    ]
    m.nodes = []
    m.at = -1
    m.timer = m.top.findNode("timer")
    m.timer.observeField("fire", "nextCase")
    m.timer.control = "start"
end sub

sub register(entry as object)
    m.nodes.push(entry)
end sub

function num(v as dynamic) as string
    return (cint(v * 100) / 100).toStr()
end function

sub nextCase()
    if m.at >= 0 then dump()
    m.at++
    if m.at >= m.cases.count()
        m.timer.control = "stop"
        m.top.probeExit = true
        return
    end if
    holder = m.top.findNode("holder")
    holder.removeChildrenIndex(holder.getChildCount(), 0)
    m.nodes = []
    root = CreateObject("roSGNode", "ContentNode")
    for r = 0 to 5
        row = root.createChild("ContentNode")
        if m.cases[m.at][0] <> "emptyTitles" then row.title = "R" + r.toStr()
        for c = 0 to 7
            row.createChild("ContentNode").title = "x"
        end for
    end for
    list = holder.createChild("ZoomRowList")
    list.setFields({ itemComponentName: "RowItem", rowDecorationComponentName: ["Deco"], wrap: false })
    fields = m.cases[m.at][1]
    if fields.titleSize <> invalid
        font = m.top.findNode("ruler").font
        font.size = fields.titleSize
        fields = { rowTitleFont: font }
    end if
    list.setFields(fields)
    m.list = list
    list.content = root
    list.setFocus(true)
end sub

sub dump()
    rows = {}
    for each n in m.nodes
        r = n.node.sceneBoundingRect()
        if n.kind = "deco" and n.node.rowContent <> invalid
            for i = 0 to 2
                if n.node.rowContent.isSameNode(m.list.content.getChild(i)) then rows["r" + i.toStr() + "a"] = "y=" + num(r.y) + ",h=" + num(n.node.height)
            end for
        else if n.kind = "item" and n.node.index < 2 and n.node.rowIndex < 3
            rows["r" + n.node.rowIndex.toStr() + "i" + n.node.index.toStr()] = "x=" + num(r.x) + ",y=" + num(r.y) + ",w=" + num(n.node.width) + ",h=" + num(n.node.height)
        end if
    end for
    text = ""
    for each part in ["item0", "item1", "item2", "rowItem0_0", "rowItem0_1", "rowItem1_0", "rowItem1_1", "rowItem2_0"]
        r = m.list.subBoundingRect(part)
        text = text + " " + part + "=[" + num(r.x) + "," + num(r.y) + "," + num(r.width) + "," + num(r.height) + "]"
    end for
    ruler = m.top.findNode("ruler")
    if type(m.list.rowTitleFont) = "roSGNode" then ruler.font = m.list.rowTitleFont
    text = text + " titleLine=" + num(ruler.boundingRect().height)
    for each key in rows
        text = text + " " + key + ":" + rows[key]
    end for
    print "PROBE|"; m.cases[m.at][0]; "|"; text
end sub
