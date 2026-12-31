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

    ' Growing by other means, after the enumeration ended or on an empty collection
    for each kind in ["roArray", "roByteArray", "roList"]
        for each op in ["push", "append", "set", "hole", "overwrite", "popPush", "popSet", "clearPush", "clearAppend", "popPush2", "shiftPush2", "deletePush", "unshiftPush"]
            c = make(kind)
            walk(c)
            grow(c, op)
            out(kind + ".ended." + op, [walk(c), c.Count().toStr()])
        end for
        for each op in ["push", "append", "set", "hole", "clearPush", "unshiftPush"]
            c = empty(kind)
            grow(c, op)
            out(kind + ".empty." + op, [walk(c), c.Count().toStr()])
            c = make(kind)
            c.Next()
            grow(c, op)
            out(kind + ".during." + op, [walk(c), c.Count().toStr()])
        end for
    end for

    ' New contents for a byte array
    for each op in ["hex", "ascii", "resize", "shorter"]
        c = make("roByteArray")
        walk(c)
        grow(c, op)
        out("bytes.ended." + op, [walk(c), c.Count().toStr()])
        c = empty("roByteArray")
        grow(c, op)
        out("bytes.empty." + op, [walk(c), c.Count().toStr()])
    end for
    l = make("roList")
    walk(l)
    l.AddTail(8)
    out("listAddTail", [walk(l)])
    l = CreateObject("roList")
    l.AddTail(8)
    out("listEmptyAddTail", [walk(l)])

    ' Unshift during an enumeration: entries read before it, on a full array and on one with spare capacity
    for each spare in [false, true]
        for read = 0 to 4
            c = [1, 2, 3, 4]
            if spare then c.Reserve(20)
            for i = 1 to read
                c.Next()
            end for
            c.Unshift(7)
            out("unshift." + spare.toStr() + "." + read.toStr(), [walk(c)])
        end for
    end for
    c = [1, 2, 3, 4]
    c.Next()
    c.Unshift(7) : c.Unshift(6)
    out("unshiftTwice", [walk(c)])
    ' The same on an array filled by Push, as in test/e2e/resources/components/ifEnum.brs
    c = [1, 2, 3]
    c.Clear()
    c.Push("a") : c.Push("b") : c.Push("c") : c.Push("d")
    c.Reset()
    for i = 1 to 3
        c.Next()
    end for
    c.Unshift("x")
    out("unshiftPushed", [walk(c)])
    c = [1]
    c.Unshift(7)
    out("unshiftSingle", [walk(c)])
    c = [1]
    for each x in c
        if c.Count() < 5 then c.Push(x + 1)
    end for
    out("pushOnLast", [FormatJson(c)])
    s = ""
    c = [1, 2, 3, 4]
    for each x in c
        s = s + x.toStr() + ","
        if x = 1 and c.Count() < 6 then c.Unshift(7)
    end for
    out("unshiftForEach", [s])

    ' A roList enumerates only after Reset()
    for each op in ["push", "append", "set", "overwrite", "popPush", "clearPush", "unshiftPush"]
        c = make("roList")
        c.Reset()
        walk(c)
        grow(c, op)
        out("listReset.ended." + op, [walk(c)])
        c = make("roList")
        c.Reset()
        c.Next()
        grow(c, op)
        out("listReset.during." + op, [walk(c)])
    end for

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

function empty(kind as string) as object
    if kind = "roArray" then return []
    return CreateObject(kind)
end function

function make(kind as string) as object
    if kind = "roArray" then return [1, 2]
    c = CreateObject(kind)
    if kind = "roList"
        c.AddTail(1) : c.AddTail(2)
    else
        c.Push(1) : c.Push(2)
    end if
    return c
end function

sub grow(c as object, op as string)
    n = c.Count()
    if op = "push"
        c.Push(8) : c.Push(9)
    else if op = "append"
        o = make(Type(c))
        c.Append(o)
    else if op = "set"
        c[n] = 8
    else if op = "hole"
        c[n + 1] = 8
    else if op = "overwrite"
        c[0] = 8
    else if op = "popPush"
        c.Pop() : c.Push(8)
    else if op = "popSet"
        c.Pop() : c[n - 1] = 8
    else if op = "clearPush"
        c.Clear() : c.Push(8)
    else if op = "clearAppend"
        c.Clear() : c.Append(make(Type(c)))
    else if op = "popPush2"
        c.Pop() : c.Push(8) : c.Push(9)
    else if op = "shiftPush2"
        c.Shift() : c.Push(8) : c.Push(9)
    else if op = "deletePush"
        c.Delete(0) : c.Push(8)
    else if op = "unshiftPush"
        c.Unshift(7) : c.Push(8)
    else if op = "hex"
        c.FromHexString("0A0B0C0D")
    else if op = "ascii"
        c.FromAsciiString("abcd")
    else if op = "resize"
        c.SetResize(4, true)
    else if op = "shorter"
        c.FromHexString("0A")
    end if
end sub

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
