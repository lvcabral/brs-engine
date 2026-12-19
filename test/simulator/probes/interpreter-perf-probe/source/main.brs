' Times common BrightScript operations in tight loops: what a game's per-frame code spends its time on.
' See README.md.
sub Main()
    print "PROBE|start"
    cases = ["loop", "local", "fieldRead", "fieldWrite", "functionCall", "methodCall", "nativeCall", "newObject", "vectorMath"]
    for pass = 1 to 3
        for each name in cases
            print "PROBE|" + name + "|run" + pass.ToStr() + "|" + runCase(name, 100000).ToStr() + "ms"
        end for
    end for
    print "PROBE|done"
end sub

function runCase(name as string, n as integer) as integer
    obj = {x: 1, y: 2, z: 3, add: probeAdd}
    arr = [1, 2, 3]
    total = 0
    t = CreateObject("roTimespan")
    if name = "loop"
        for i = 1 to n
        end for
    else if name = "local"
        for i = 1 to n
            total = total + i * 2
        end for
    else if name = "fieldRead"
        for i = 1 to n
            total = obj.x + obj.y
        end for
    else if name = "fieldWrite"
        for i = 1 to n
            obj.x = i
        end for
    else if name = "functionCall"
        for i = 1 to n
            total = probeSquare(i)
        end for
    else if name = "methodCall"
        for i = 1 to n
            total = obj.add(i)
        end for
    else if name = "nativeCall"
        for i = 1 to n
            total = arr.Count() + Abs(i)
        end for
    else if name = "newObject"
        for i = 1 to n
            v = {x: i, y: i, z: i}
        end for
    else if name = "vectorMath"
        a = {x: 1.5, y: 2.5, z: 3.5}
        for i = 1 to n
            v = probeCross(a, {x: i, y: 1.0, z: 0.5})
            total = v.x + v.y + v.z
        end for
    end if
    return t.TotalMilliseconds()
end function

function probeSquare(i as integer) as integer
    return i * i
end function

function probeAdd(i as integer) as integer
    return m.x + i
end function

function probeCross(a as object, b as object) as object
    return {x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x}
end function
