sub init()
    tall = { rowHeight: [100], rowZoomHeight: [150], rowItemHeight: [200], rowItemZoomHeight: [214] }
    m.lists = []
    add(40, tall, {})
    add(290, { rowHeight: [100], rowZoomHeight: [150], rowItemHeight: [100], rowItemZoomHeight: [150] }, {})
    add(540, tall, { itemClippingRect: { x: -10, y: -30, width: 180, height: 400 } })
    add(790, tall, { showRowTitle: [true], rowTitleOffset: [[0, -60]] })
    add(1040, tall, { rowDecorationComponentName: ["Deco"] })
    m.lists[0].setFocus(true)
    m.timer = m.top.findNode("timer")
    m.timer.observeField("fire", "go")
    m.timer.control = "start"
end sub
sub add(x as integer, h as object, f as object)
    root = CreateObject("roSGNode", "ContentNode")
    for r = 0 to 59
        row = root.createChild("ContentNode")
        row.title = "Title" + r.toStr()
        item = row.createChild("ContentNode")
        if r mod 2 = 1 then item.title = "R" else item.title = "B"
    end for
    list = m.top.findNode("holder").createChild("ZoomRowList")
    list.setFields({ itemComponentName: "RowItem", wrap: false, translation: [x, 200], rowItemAspectRatio: [0.8], showRowCounter: [false], showRowTitle: [false], drawFocusFeedback: false, fadeOutAboveFocus: "never" })
    list.setFields(h)
    list.setFields(f)
    list.content = root
    m.lists.push(list)
end sub
sub go()
    for each list in m.lists
        list.setFocus(true)
        list.animateToRow = 50
    end for
end sub
sub register(entry as object)
end sub
