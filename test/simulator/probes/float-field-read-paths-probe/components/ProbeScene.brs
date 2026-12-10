sub init()
    n = CreateObject("roSGNode", "Group")
    n.addField("r", "rect2d", false)
    n.addField("v", "vector2d", false)
    n.addField("fa", "floatarray", false)
    n.addField("va", "vector2darray", false)
    m.fields = ["r", "v", "fa", "va", "translation", "scale", "clippingRect"]
    for each f in m.fields
        n.observeField(f, "onChange")
    end for
    n.r = {x: 1, y: 2, width: 3, height: 4}
    n.v = [5, 6]
    n.fa = [7, 8]
    n.va = [[9, 10]]
    n.translation = [11, 12]
    n.scale = [2, 3]
    n.clippingRect = [0, 0, 100, 50]
    m.node = n
    m.top.appendChild(n)

    all = n.getFields()
    for each f in m.fields
        print "PROBE|render.direct|" + f + "|" + memberTypes(n[f])
        print "PROBE|render.getField|" + f + "|" + memberTypes(n.getField(f))
        print "PROBE|render.getFields|" + f + "|" + memberTypes(all[f])
    end for
    ' type(x, 3) reports the boxed type of an intrinsic, so it tells an roFloat object from a Float.
    print "PROBE|render.type3|translation|" + type(n.translation[0], 3) + " getFields=" + type(all.translation[0], 3)
    print "PROBE|render.type3|r|" + type(n.r.x, 3) + " getFields=" + type(all.r.x, 3)
    print "PROBE|render.type3|fa|" + type(n.fa[0], 3) + " getFields=" + type(all.fa[0], 3)
    lit = [1.5]
    print "PROBE|render.type3|literal|" + type(lit[0], 3) + " boxed=" + type(box(1.5), 3)

    ' The array form of a rect2d.
    n.r = [1, 2, 3, 4]
    print "PROBE|render.direct|r(array)|" + memberTypes(n.r)

    m.task = CreateObject("roSGNode", "ProbeTask")
    m.task.target = n
    m.task.observeField("state", "onTaskState")
    m.task.control = "run"
end sub

sub onChange(event as object)
    print "PROBE|fn.getData|" + event.getField() + "|" + memberTypes(event.getData())
end sub

sub onTaskState(event as object)
    if event.getData() = "stop"
        m.top.done = true
    end if
end sub
