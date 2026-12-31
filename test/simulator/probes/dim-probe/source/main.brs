' Dim Probe: what an array made by dim holds, and how it enumerates and joins once written by index.
' Output: PROBE|<case>|<values...>
sub main()
    ' Gives time to reconnect to the debug console, which drops its clients when an app launches.
    sleep(5000)
    out("start", [])

    dim d[5]
    out("empty", [size(d), Type(d[0]), FormatJson(d), d.IsEmpty().toStr(), d.IsNext().toStr()])
    dim g[2, 3]
    out("nested", [size(g), size(g[0]), Type(g[0][0]), g.IsNext().toStr()])
    g[1, 2] = 7
    out("nestedSet", [FormatJson(g)])

    ' Fractional and negative maximum indexes
    dim f[2.9]
    out("fraction", [size(f)])
    dim h[2.9, 1]
    out("fractionOuter", [size(h)])
    out("minusHalf", [tryDim(-0.5)])
    out("minusOne", [tryDim(-1)])
    out("minusTwo", [tryDim(-2)])

    ' Enumeration after index writes, without Reset()
    dim a[2]
    a[0] = 1 : a[1] = 2 : a[2] = 3
    out("dimSet", [walk(a)])
    a = []
    a[0] = 1 : a[1] = 2
    out("literalSet", [walk(a)])
    a = []
    a.SetEntry(0, 1) : a.SetEntry(1, 2)
    out("setEntry", [walk(a)])
    a = []
    a[2] = 3
    out("holeSet", [walk(a)])
    a = [1, 2]
    walk(a)
    a[2] = 3
    out("endedGrow", [walk(a)])
    a = [1, 2]
    walk(a)
    a[0] = 9
    out("endedOverwrite", [walk(a)])
    a = [1, 2]
    a.Clear()
    a[0] = 1
    out("clearedSet", [walk(a)])
    l = CreateObject("roList")
    l[0] = 1
    out("listSet", [walk(l), l.Count().toStr()])
    b = CreateObject("roByteArray")
    b[0] = 1 : b[1] = 2
    out("byteSet", [walk(b)])

    ' Join with holes
    dim j[3]
    j[1] = "b"
    out("joinHole", ["<" + j.Join(",") + ">"])
    j[0] = "a"
    out("joinFull", ["<" + j.Join(",") + ">"])
    j[3] = "d"
    out("joinMiddle", ["<" + j.Join(",") + ">"])
    out("done", [])
end sub

function tryDim(i as dynamic) as string
    try
        dim t[i]
        return size(t)
    catch e
        return e.number.toStr() + ":" + e.message
    end try
end function

function size(a as object) as string
    return a.Count().toStr() + "/" + a.Capacity().toStr()
end function

function walk(a as object) as string
    s = ""
    n = 0
    while a.IsNext() and n < 8
        v = a.Next()
        if v = invalid then s = s + "invalid," else s = s + v.toStr() + ","
        n = n + 1
    end while
    return "<" + s + ">"
end function

sub out(name as string, values as object)
    line = "PROBE|" + name
    for each v in values
        line = line + "|" + v
    end for
    print line
end sub
