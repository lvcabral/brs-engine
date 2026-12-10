' The type() of a field value's numeric members, in a fixed order.
function memberTypes(value as dynamic) as string
    if type(value) = "roAssociativeArray"
        return "x=" + type(value.x) + " y=" + type(value.y) + " width=" + type(value.width) + " height=" + type(value.height)
    else if type(value) = "roArray"
        out = ""
        for each item in value
            if type(item) = "roArray"
                out = out + "[" + memberTypes(item) + "]"
            else
                out = out + type(item) + " "
            end if
        end for
        return out.trim()
    end if
    return "<" + type(value) + ">"
end function
