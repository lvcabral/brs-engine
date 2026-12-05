sub init()
    m.name = "component"
end sub

sub onGo()
    callbackM()
    callbackLocals()
    heldObjects()
    timing()
    m.top.finished = true
end sub

' --- The `m` a callback gets, by who called observeField ---
sub callbackM()
    m.helperObject = newHelper(m.top)
    m.top.observeField("direct", "onDirect")
    m.helperObject.start("helper", "onHelper")
    m.helperObject.startScoped("scoped", "onScoped")
    m.helperObject.child = newHelper(m.top)
    m.helperObject.startChild("nested", "onNested")
    m.top.direct = 1
    m.top.helper = 1
    m.top.scoped = 1
    m.top.nested = 1
    m.top.helper = 2
end sub

function newHelper(top as object) as object
    return {
        name: "helper object"
        top: top
        start: sub(field as string, callback as string)
            m.top.observeField(field, callback)
        end sub
        startScoped: sub(field as string, callback as string)
            m.top.observeFieldScoped(field, callback)
        end sub
        startChild: sub(field as string, callback as string)
            m.child.start(field, callback)
        end sub
        nothing: sub()
        end sub
    }
end function

sub printM(id as string, mm as object, rootM as object)
    print "PROBE|m|" + id + "|name=" + mm.name + "|global=" + type(mm.global) + "|GetGlobalAA=" + rootM.name
end sub

sub onDirect()
    printM("direct", m, GetGlobalAA())
end sub

sub onHelper()
    printM("helper", m, GetGlobalAA())
end sub

sub onScoped()
    printM("scoped", m, GetGlobalAA())
end sub

sub onNested()
    printM("nested", m, GetGlobalAA())
end sub

' --- A callback's variables on its next run, and observeField's own parameter names ---
sub callbackLocals()
    m.top.observeField("locals", "onLocals")
    m.top.locals = 1
    m.top.locals = 2
    m.top.locals = 3
end sub

sub onLocals()
    print "PROBE|locals|leftover=" + type(leftover) + "|fieldName=" + type(fieldName) + "|functionName=" + type(functionName)
    leftover = "set"
end sub

' --- Objects the component still holds, after many dispatches ---
sub heldObjects()
    m.bmp = redBitmap()
    m.top.observeField("holdLocal", "onHoldLocal")
    for i = 1 to 20
        m.top.holdLocal = i
    end for
    held("local", m.bmp)

    m.holder = newHelper(m.top)
    m.holder.bmp = redBitmap()
    m.holder.start("holdHelper", "onHoldNothing")
    for i = 1 to 20
        m.top.holdHelper = i
    end for
    m.holder.nothing()
    held("helper", m.holder.bmp)

    m.rootBmp = redBitmap()
    m.back = {component: m} ' a reference to the component's m, which apps make for callbacks
    m.top.observeField("holdRoot", "onHoldNothing")
    for i = 1 to 20
        m.top.holdRoot = i
    end for
    m.back = invalid
    held("root", m.rootBmp)
end sub

sub onHoldLocal()
    bmp = m.bmp
end sub

sub onHoldNothing()
end sub

function redBitmap() as object
    bmp = CreateObject("roBitmap", {width: 16, height: 16, AlphaEnable: false})
    bmp.Clear(&hFF0000FF)
    return bmp
end function

' A bitmap drawn over a blue one: reading it back tells whether its pixels are still there.
sub held(id as string, bmp as object)
    print "PROBE|held|" + id + "|intact=" + (pixels(bmp) = pixels(redBitmap())).ToStr()
end sub

function pixels(source as object) as string
    target = CreateObject("roBitmap", {width: 16, height: 16, AlphaEnable: false})
    target.Clear(&h0000FFFF)
    target.DrawObject(0, 0, source)
    target.Finish()
    png = target.GetPng(0, 0, 16, 16)
    if png = invalid then return "invalid"
    return png.ToHexString()
end function

' --- The cost of a dispatch: the same writes with and without an observer ---
sub timing()
    m.calls = 0
    m.top.observeField("timed", "onTimed")
    for pass = 1 to 3
        t = CreateObject("roTimespan")
        for i = 1 to 20000
            m.top.plain = i
        end for
        print "PROBE|time|SetField|run" + pass.ToStr() + "|" + t.TotalMilliseconds().ToStr() + "ms"
        t.Mark()
        for i = 1 to 20000
            m.top.timed = i
        end for
        print "PROBE|time|SetFieldObserved|run" + pass.ToStr() + "|" + t.TotalMilliseconds().ToStr() + "ms"
    end for
    print "PROBE|time|calls=" + m.calls.ToStr()
end sub

sub onTimed(event as object)
    value = event.getData()
    if value > 0 then m.calls++
end sub
