sub addTyped(node as object)
    node.addField("tint", "color", false)
    node.addField("image", "uri", false)
    node.addField("area", "rect2d", false)
    node.addField("sizes", "floatarray", false)
    node.addField("number", "float", false)
    fill(node)
end sub

sub fill(node as object)
    node.tint = &h11223344
    node.image = "pkg:/a.png"
    node.area = { x: 1, y: 2, width: 3, height: 4 }
    node.sizes = [1.5, 2.5]
    node.number = 3
end sub

sub clear(node as object)
    node.tint = invalid
    node.image = invalid
    node.area = invalid
    node.sizes = invalid
end sub

function describe(node as object) as string
    return FormatJson([node.tint, node.image, node.area.width, node.sizes, node.number])
end function
