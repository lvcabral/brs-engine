sub init()
    m.bmp = redBitmap()
end sub

function setup(args as object) as dynamic
    m.name = args.name
    m.sibling = args.sibling
    return invalid
end function

function getName(args as object) as string
    return m.name
end function

function checkBitmap(args as object) as string
    return intact(m.bmp)
end function

' The sibling runs the same component's script in between.
function askSibling(args as object) as string
    before = m.name
    other = m.sibling.callFunc("getName", {})
    return "before=" + before + "|sibling=" + other + "|after=" + m.name
end function

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    before = m.name
    other = m.sibling.callFunc("getName", {})
    print "PROBE|key|item|" + key + "|before=" + before + "|sibling=" + other + "|after=" + m.name + "|leftover=" + type(leftover)
    leftover = m.bmp
    return false
end function
