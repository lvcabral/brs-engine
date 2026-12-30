sub p(tag, name, value)
    print "PROBE|" + tag + "|" + name + "|" + value
end sub
sub runChecks(tag, n)
    for each f in ["fInt", "fFloat", "fDouble", "fLong", "fBool", "fFalse", "fStr", "fInv", "fDyn", "fDynStr", "fVoid", "fArr", "fAA", "fNode",
        "fObjInt", "fObjFloat", "fObjDouble", "fObjBool", "fObjStr", "fObjInv", "fDynFloat", "fDynBool", "fRoInt", "fRoFloat", "fRoBool", "fRoStr", "fRoInv", "fDynRoFloat", "fDynRoBool", "fFltRoFloat", "fBoolRoBool"]
        x = n.callFunc(f)
        p(tag, f, type(n.callFunc(f)) + "|var=" + type(x) + "|v3=" + type(x, 3))
    end for
    a = n.callFunc("fArr")
    p(tag, "arrMembers", type(a[0]) + "," + type(a[1]) + "," + type(a[2]) + "," + type(a[3]))
    i = n.callFunc("fInt")
    b = n.callFunc("fBool")
    f = n.callFunc("fFalse")
    s = n.callFunc("fStr")
    v = n.callFunc("fInv")
    p(tag, "ifTrue", yes(b)) : p(tag, "ifFalse", yes(f))
    if n.callFunc("fFalse") then p(tag, "ifDirect", "T") else p(tag, "ifDirect", "F")
    if not n.callFunc("fFalse") then p(tag, "ifNot", "T") else p(tag, "ifNot", "F")
    if v = invalid then p(tag, "eqInvalid", "T") else p(tag, "eqInvalid", "F")
    if i <> invalid then p(tag, "neInvalid", "T") else p(tag, "neInvalid", "F")
    if s = "abc" then p(tag, "strEq", "T") else p(tag, "strEq", "F")
    p(tag, "sum", type(i + 1)) : p(tag, "concat", type(s + "d"))
    j = i : j++ : p(tag, "inc", type(j) + "|" + i.toStr() + "|" + j.toStr())
    k = i : k += 1 : p(tag, "plusEq", type(k))
    p(tag, "typedArg", typed(i, s, b))
    p(tag, "json", FormatJson({ i: i, s: s, b: b, v: v }))
    arr = [10, 20, 30, 40, 50, 60]
    p(tag, "index", arr[i].toStr())
    c = 0
    for q = 1 to i : c++ : end for
    p(tag, "forTo", c.toStr() + "|" + type(q))
    p(tag, "aaKey", ({ abc: "hit" })[s])
    p(tag, "ifaces", type(GetInterface(i, "ifInt")) + "," + type(GetInterface(b, "ifBoolean")) + "," + type(GetInterface(s, "ifString")))
    ms = [i, s] : p(tag, "literalArr", type(ms[0]) + "," + type(ms[1]))
    n.addField("x" + tag, "integer", false) : n["x" + tag] = i : p(tag, "field", type(n["x" + tag]))
    boxedUse(tag, n)
    p(tag, "strFn", str(i) + "|" + left(s, 2) + "|" + chr(65 + i))
end sub
function yes(x) as string
    if x then return "T"
    return "F"
end function
function typed(i as integer, s as string, b as boolean) as string
    return type(i) + "," + type(s) + "," + type(b)
end function
function t(x) as string
    return type(x) + "/" + type(x, 3)
end function
function typedFloat(x as float) as string
    return t(x)
end function
function typedBool(x as boolean) as string
    return t(x)
end function
function typedInt(x as integer) as string
    return t(x)
end function
function typedStr(x as string) as string
    return t(x)
end function
function typedObj(x as object) as string
    return t(x)
end function
function same(x) as dynamic
    return x
end function
function sameFloat(x) as float
    return x
end function
function sameBool(x) as boolean
    return x
end function
' What happens to a result after the call: arguments, returns, copies, containers, fields, print.
sub boxedUse(tag, n)
    for each f in ["fInt", "fFloat", "fBool", "fStr", "fInv", "fDouble"]
        x = n.callFunc(f)
        y = x
        m.held = x
        a = [x]
        a.push(x)
        a[2] = x
        aa = { x: x }
        p(tag, "use|" + f, "copy=" + t(y) + "|m=" + t(m.held) + "|untyped=" + t(x) + "|obj=" + typedObj(x) + "|ret=" + t(same(x)) + "|arr=" + t(a[0]) + "," + t(a[1]) + "," + t(a[2]) + "|aa=" + t(aa.x))
        print "PROBE|" + tag + "|print|" + f + "|"; x
    end for
    p(tag, "typed", typedInt(n.callFunc("fInt")) + "|" + typedFloat(n.callFunc("fFloat")) + "|" + typedBool(n.callFunc("fBool")) + "|" + typedStr(n.callFunc("fStr")))
    p(tag, "typedRet", t(sameFloat(n.callFunc("fFloat"))) + "|" + t(sameBool(n.callFunc("fBool"))))
    lit = [1.5, true, 1]
    p(tag, "typedMember", t(lit[0]) + "->" + typedFloat(lit[0]) + "|" + t(lit[1]) + "->" + typedBool(lit[1]) + "|" + t(lit[2]) + "->" + typedInt(lit[2]))
    p(tag, "typedMemberRet", t(sameFloat(lit[0])) + "|" + t(sameBool(lit[1])))
    more = [1.5, true, 1, "s", 2.5#]
    dst = [0, 0, 0, 0, 0]
    for q = 0 to 4 : dst[q] = more[q] : end for
    p(tag, "memberAssign", t(dst[0]) + "|" + t(dst[1]) + "|" + t(dst[2]) + "|" + t(dst[3]) + "|" + t(dst[4]))
    p(tag, "typedMemberStr", t(more[3]) + "->" + typedStr(more[3]) + "|" + t(sameStr(more[3])) + "|" + t(sameStr("s")) + "|" + typedStr("s"))
    p(tag, "typedMemberDbl", t(more[4]) + "->" + typedDouble(more[4]))
    p(tag, "missing", t(n.callFunc("nope")))
    b = n.callFunc("fBool") : fl = n.callFunc("fFloat")
    p(tag, "ops", t(not b) + "|" + t(b and true) + "|" + t(-fl) + "|" + t(fl * 2))
    try
        p(tag, "methods", b.toStr() + "|" + fl.toStr() + "|" + b.getBoolean().toStr() + "|" + fl.getFloat().toStr())
    catch e
        p(tag, "methods", "error: " + e.message)
    end try
    p(tag, "json2", FormatJson([b, fl]))
end sub
function sameStr(x) as string
    return x
end function
function typedDouble(x as double) as string
    return t(x)
end function
