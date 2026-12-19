' Each line is PROBE|<group>|<case>|...; a string value is printed between [ ] so whitespace shows.
sub init()
    m.lines = []
    m.visual = []
    m.uri = "pkg:/images/wide.png"
    runReads()
    runPaths()
    runObservers()
    runAlias()
    runExtends()
    runAnimatedImage()
    buildVisual()
    startTask()
    m.report = m.top.findNode("report")
    m.report.observeField("fire", "onReport")
    m.report.control = "start"
end sub

sub out(s as string)
    m.lines.push("PROBE|" + s)
end sub

function q(v as dynamic) as string
    t = type(v)
    if t = "roString" or t = "String" then return "[" + v + "]"
    return "<" + t + ">"
end function

sub runReads()
    p = CreateObject("roSGNode", "Poster")
    out("rd|default|" + q(p.loadDisplayMode))
    cases = ["ScaleToFit", "scaleToFill", "SCALETOZOOM", "limitSize", "noScale", "NoScale", "scaletofit"]
    cases.append([" scaleToFit", "scaleToFit ", " scaleToFit ", chr(9) + "scaleToFit", "scaleToFit" + chr(10)])
    cases.append(["scale to fit", "Bogus", "", "fill", "zoom", "stretch", "scaleToFitX", "scaleToFil"])
    for i = 0 to cases.count() - 1
        p = CreateObject("roSGNode", "Poster")
        p.loadDisplayMode = cases[i]
        out("rd|" + i.toStr() + "|" + q(cases[i]) + "|" + q(p.loadDisplayMode))
    end for
    p = CreateObject("roSGNode", "Poster")
    p.loadDisplayMode = "scaleToZoom"
    p.loadDisplayMode = "Bogus"
    out("rd|clobber|" + q(p.loadDisplayMode))
    s = CreateObject("roString")
    s.setString("ScaleToFit")
    p.loadDisplayMode = s
    out("rd|boxed|" + q(p.loadDisplayMode))
end sub

sub runPaths()
    p = CreateObject("roSGNode", "Poster")
    p.setField("loadDisplayMode", "ScaleToZoom")
    out("path|setField|" + q(p.loadDisplayMode) + "|getField=" + q(p.getField("loadDisplayMode")))
    p.setFields({ loadDisplayMode: "LimitSize" })
    out("path|setFields|" + q(p.loadDisplayMode) + "|getFields=" + q(p.getFields().loadDisplayMode))
    p.update({ loadDisplayMode: "ScaleToFill" })
    out("path|update|" + q(p.loadDisplayMode))
    p.update({ loadDisplayMode: " Bogus" })
    out("path|updateBogus|" + q(p.loadDisplayMode))
    c = CreateObject("roSGNode", "Poster")
    c.loadDisplayMode = "ScaleToFit"
    d = c.clone(false)
    out("path|clone|" + q(d.loadDisplayMode))
    for each id in ["xmlDefault", "xmlFit", "xmlPad", "xmlFill", "xmlZoom", "xmlBogus"]
        out("xml|" + id + "|" + q(m.top.findNode(id).loadDisplayMode))
    end for
end sub

sub runObservers()
    m.op = CreateObject("roSGNode", "Poster")
    m.op.observeField("loadDisplayMode", "onDirect")
    m.totalDirect = 0
    seq = ["ScaleToFit", "ScaleToFit", "scaletofit", "SCALETOFIT", "Bogus", "Other", "", "noScale", " noScale"]
    for i = 0 to seq.count() - 1
        m.n = 0
        m.seen = ""
        m.op.loadDisplayMode = seq[i]
        out("ob|" + i.toStr() + "|" + q(seq[i]) + "|n=" + m.n.toStr() + "|seen=" + m.seen + "|read=" + q(m.op.loadDisplayMode))
    end for
end sub

sub onDirect(event as object)
    m.n = m.n + 1
    m.totalDirect = m.totalDirect + 1
    m.seen = m.seen + q(event.getData())
end sub

sub runAlias()
    m.host = CreateObject("roSGNode", "AliasHost")
    for each f in ["mode", "modeDef", "modePad", "modeBogus", "modeFill"]
        out("al|default|" + f + "|" + q(m.host[f]))
    end for
    for each id in ["thumb", "thumb2", "thumb3", "thumb4", "thumb5"]
        out("al|child|" + id + "|" + q(m.host.findNode(id).loadDisplayMode))
    end for
    m.thumb = m.host.findNode("thumb")
    m.host.observeField("mode", "onAliasTop")
    m.thumb.observeField("loadDisplayMode", "onAliasChild")
    m.totalTop = 0
    m.totalChild = 0
    seq = ["ScaleToFit", "ScaleToFit", "scaletofit", "Bogus", "Other"]
    for i = 0 to seq.count() - 1
        aliasReset()
        m.host.mode = seq[i]
        out("al|top|" + i.toStr() + "|" + q(seq[i]) + aliasState())
    end for
    aliasReset()
    m.thumb.loadDisplayMode = "ScaleToZoom"
    out("al|child|0|[ScaleToZoom]" + aliasState())
    aliasReset()
    m.host.setField("mode", "LimitSize")
    out("al|setField|0|[LimitSize]" + aliasState())
end sub

sub aliasReset()
    m.nt = 0
    m.nc = 0
    m.seenT = ""
    m.seenC = ""
end sub

function aliasState() as string
    s = "|top n=" + m.nt.toStr() + " seen=" + m.seenT + "|child n=" + m.nc.toStr() + " seen=" + m.seenC
    return s + "|read top=" + q(m.host.mode) + " child=" + q(m.thumb.loadDisplayMode)
end function

sub onAliasTop(event as object)
    m.nt = m.nt + 1
    m.totalTop = m.totalTop + 1
    m.seenT = m.seenT + q(event.getData())
end sub

sub onAliasChild(event as object)
    m.nc = m.nc + 1
    m.totalChild = m.totalChild + 1
    m.seenC = m.seenC + q(event.getData())
end sub

sub runExtends()
    for each n in ["MyPosterFit", "MyPosterPad", "MyPosterBogus", "MyPosterFill"]
        p = CreateObject("roSGNode", n)
        if p = invalid
            out("ext|" + n + "|<create failed>")
        else
            out("ext|" + n + "|" + q(p.loadDisplayMode))
        end if
    end for
    p = CreateObject("roSGNode", "MyPosterMixed")
    out("ext|MyPosterMixed|mode=" + q(p.loadDisplayMode) + "|opacity=" + p.opacity.toStr() + "|width=" + p.width.toStr() + "|after=" + q(p.after))
    p = CreateObject("roSGNode", "MyPosterInit")
    out("ext|MyPosterInit|" + q(p.loadDisplayMode))
    l = CreateObject("roSGNode", "MyLabelAlign")
    out("ext|MyLabelAlign|horizAlign=" + q(l.horizAlign) + "|opacity=" + l.opacity.toStr())
    g = CreateObject("roSGNode", "MyGroupRedecl")
    t = g.translation
    s = "opacity=" + g.opacity.toStr() + "|visible=" + g.visible.toStr() + "|translation=" + t[0].toStr() + "," + t[1].toStr()
    s = s + "|inheritParentOpacity=" + type(g.inheritParentOpacity) + ":" + g.inheritParentOpacity.toStr() + "|custom=" + q(g.customField)
    g.rotation = 1.5
    g.control = 1.5
    out("ext|MyGroupRedecl|" + s + "|rotationCalls=" + g.rotationCalls.toStr() + "|controlCalls=" + g.controlCalls.toStr())
    m.redecl = g
end sub

sub runAnimatedImage()
    a = CreateObject("roSGNode", "AnimatedImage")
    out("ai|default|" + q(a.loadDisplayMode))
    a.loadDisplayMode = "ScaleToFit"
    out("ai|ScaleToFit|" + q(a.loadDisplayMode))
    a.loadDisplayMode = "Bogus"
    out("ai|Bogus|" + q(a.loadDisplayMode))
end sub

' Each frame is a gray square with the poster drawn over it and a label below with its tag and read-back.
sub addBox(row as string, col as integer, tag as string, p as object)
    frame = CreateObject("roSGNode", "Rectangle")
    frame.width = 120
    frame.height = 120
    frame.color = "0x606060FF"
    frame.translation = [col * 136, 0]
    p.width = 120
    p.height = 120
    p.uri = m.uri
    if p.getParent() <> invalid then p.getParent().removeChild(p)
    frame.appendChild(p)
    lbl = CreateObject("roSGNode", "Label")
    lbl.translation = [0, 126]
    lbl.width = 130
    lbl.font = "font:SmallestSystemFont"
    lbl.wrap = true
    lbl.text = tag
    frame.appendChild(lbl)
    m.top.findNode(row).appendChild(frame)
    m.visual.push({ tag: tag, poster: p, label: lbl })
end sub

sub buildVisual()
    modes = ["noScale", "scaleToFit", " scaleToFit", "scaleToFill", "scaleToZoom", "limitSize", "Bogus", ""]
    for i = 0 to modes.count() - 1
        p = CreateObject("roSGNode", "Poster")
        p.loadDisplayMode = modes[i]
        addBox("row1", i, "rt" + q(modes[i]), p)
    end for
    ids = ["xmlDefault", "xmlFit", "xmlPad", "xmlFill", "xmlZoom", "xmlBogus"]
    for i = 0 to ids.count() - 1
        addBox("row2", i, ids[i], m.top.findNode(ids[i]))
    end for
    hosts = [["modeDef", "thumb2"], ["modePad", "thumb3"], ["modeBogus", "thumb4"]]
    for i = 0 to hosts.count() - 1
        h = CreateObject("roSGNode", "AliasHost")
        addBox("row2", 6 + i, "al." + hosts[i][0], h.findNode(hosts[i][1]))
    end for
    names = ["MyPosterFit", "MyPosterPad", "MyPosterBogus", "MyPosterFill"]
    for i = 0 to names.count() - 1
        addBox("row3", i, names[i], CreateObject("roSGNode", names[i]))
    end for
    m.taskPoster = CreateObject("roSGNode", "Poster")
    addBox("row3", 4, "task", m.taskPoster)
end sub

sub startTask()
    m.task = CreateObject("roSGNode", "WriterTask")
    m.task.target = m.taskPoster
    m.task.control = "run"
end sub

sub onReport()
    out("task|" + m.task.result + "|render=" + q(m.taskPoster.loadDisplayMode))
    out("ext|MyGroupRedecl|later|rotationCalls=" + m.redecl.rotationCalls.toStr() + "|controlCalls=" + m.redecl.controlCalls.toStr())
    out("ob|total|direct=" + m.totalDirect.toStr() + "|top=" + m.totalTop.toStr() + "|child=" + m.totalChild.toStr())
    for each v in m.visual
        v.label.text = v.tag + " " + q(v.poster.loadDisplayMode)
        out("vis|" + v.tag + "|" + q(v.poster.loadDisplayMode) + "|status=" + v.poster.loadStatus + "|bmp=" + v.poster.bitmapWidth.toStr() + "x" + v.poster.bitmapHeight.toStr())
    end for
    for each l in m.lines
        print l
    end for
    print "PROBE|done"
end sub
