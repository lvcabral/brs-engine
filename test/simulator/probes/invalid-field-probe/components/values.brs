' Shared by the scene and the tasks.
function addedKinds() as object
    return ["integer", "longinteger", "float", "double", "boolean", "string", "uri", "time", "color", "vector2d", "rect2d", "intarray", "floatarray", "boolarray", "stringarray", "colorarray", "timearray", "vector2darray", "array", "assocarray"]
end function

' Needs `m.enums` (MainScene.brs): the values of the fields that only take some strings.
function sampleFor(key as string, kind as string) as dynamic
    if kind = "integer" or kind = "int" or kind = "longinteger" then return 3
    if kind = "float" or kind = "double" then return 0.5
    if kind = "time" then return 12345
    if kind = "boolean" or kind = "bool" then return true
    if kind = "color" then return &h11223344
    if kind = "vector2d" then return [11, 12]
    if kind = "rect2d" then return { x: 1, y: 2, width: 3, height: 4 }
    if kind = "intarray" or kind = "timearray" or kind = "colorarray" then return [5, 6]
    if kind = "floatarray" then return [1.5, 2.5]
    if kind = "boolarray" then return [true, false]
    if kind = "stringarray" then return ["a", "b"]
    if kind = "vector2darray" then return [[1, 2], [3, 4]]
    if kind = "array" or kind = "roarray" then return [1, 2]
    if kind = "assocarray" or kind = "associativearray" or kind = "roassociativearray" then return { a: 1 }
    if kind = "node" or kind = "font" or kind = "nodearray" then return invalid
    if m.enums[LCase(key)] <> invalid then return m.enums[LCase(key)]
    if Right(LCase(key), 3) = "uri" or Right(LCase(key), 3) = "url" then return "pkg:/images/poster.png"
    return "probe"
end function

function show(value as dynamic) as string
    kind = LCase(type(value))
    if value = invalid then return "invalid"
    if kind = "rostring" or kind = "string" then return Chr(34) + value + Chr(34)
    if kind = "roarray"
        text = ""
        for each item in value
            text += "," + show(item)
        end for
        return "[" + Mid(text, 2) + "]"
    end if
    if kind = "roassociativearray"
        text = ""
        for each item in value.items()
            text += "," + item.key + "=" + show(item.value)
        end for
        return "{" + Mid(text, 2) + "}"
    end if
    if kind = "rosgnode" then return "<" + value.subtype() + ">"
    return value.toStr()
end function
