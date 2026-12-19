' Pass 1 (sweep): for every field of every node type, writes a non-default value, then `invalid`, and
' prints what the field reads each time and how many times an observer ran for the `invalid` write.
' Pass 2 (behave, behave.brs): what the node does after the write, not only what the field reads.
sub init()
    m.types = [
        "Node", "ContentNode", "Fields", "Group", "LayoutGroup", "MaskGroup", "TargetGroup", "TargetList", "TargetSet"
        "ButtonGroup", "Button", "Panel", "PanelSet", "ListPanel", "GridPanel", "Dialog", "KeyboardDialog", "PinPad"
        "PinDialog", "ParentalControlPinPad", "ProgressDialog", "StandardDialog", "StandardKeyboardDialog"
        "StandardMessageDialog", "StandardPinPadDialog", "StandardProgressDialog", "StdDlgActionCardItem"
        "StdDlgBulletTextItem", "StdDlgButton", "StdDlgContentArea", "StdDlgDeterminateProgressItem"
        "StdDlgGraphicItem", "StdDlgKeyboardItem", "StdDlgMultiStyleTextItem", "StdDlgProgressItem"
        "StdDlgSideCardArea", "StdDlgTextItem", "StdDlgTitleArea", "Rectangle", "Poster", "AnimatedImage", "Label"
        "SimpleLabel", "MultiStyleLabel", "MonospaceLabel", "ScrollingLabel", "ScrollableText", "InfoPane", "Font"
        "PosterGrid", "LabelList", "CheckList", "RadioButtonList", "MarkupList", "MarkupGrid", "RowList"
        "ZoomRowList", "TimeGrid", "Timer", "Keyboard", "MiniKeyboard", "DynamicKeyboard", "DynamicMiniKeyboard"
        "DynamicCustomKeyboard", "DynamicPinPad", "DynamicKeyGrid", "TextEditBox", "VoiceTextEditBox", "Overhang"
        "RSGPalette", "Video", "Audio", "SoundEffect", "TrickPlayBar", "ProgressBar", "Animation"
        "SequentialAnimation", "ParallelAnimation", "FloatFieldInterpolator", "Vector2DFieldInterpolator"
        "ColorFieldInterpolator", "BusySpinner"
    ]
    ' Not written: they start something, belong to the device user, or are maintained by the node itself.
    m.skip = {
        focusedchild: 1, change: 1, control: 1, close: 1, goback: 1, globalcaptionmode: 1, captionstyle: 1
        enabletts: 1, wasclosed: 1, sharedcontent: 1
    }
    ' A valid, non-default value for the fields that only take some strings.
    m.enums = {
        horizalign: "center", aliasalign: "center", vertalign: "center", loaddisplaymode: "limitSize", layoutdirection: "horiz"
        horizalignment: "center", vertalignment: "center", childrenderorder: "renderFirst", easefunction: "linear"
        vertfocusanimationstyle: "floatingFocus", rowfocusanimationstyle: "floatingFocus"
        horizfocusanimationstyle: "floatingFocus", horizfocusdirection: "left", vertfocusdirection: "up"
        panelsize: "wide", posterdisplaymode: "scaleToFit", captionhorizalignment: "left"
        captionvertalignment: "center", bullettype: "numbered", icontype: "wifi", namedtextstyle: "bold"
        fieldtointerp: "x.opacity", keylayout: "uppercase", texthorizalign: "center", seekmode: "accurate"
        compositionmode: "video", channelinfoalignment: "right", voiceentrytype: "email", domain: "email"
        keyboarddomain: "email", vertorigin: "center", horizorigin: "center", gradientstyle: "linear"
        infopanealign: "right", contenttype: "movie", streamformat: "hls", rendertracking: "full"
    }
    m.base = {}
    m.without = {}
    for each key in m.global.sweepSkip.split("-")
        m.without[key] = true
    end for
    m.calls = 0
    m.step = m.global.sweepFrom
    m.stepper = m.top.findNode("stepper")
    m.stepper.observeField("fire", "onStep")
    m.stage = m.top.findNode("stage")
    m.wait = 12 ' the console drops its clients at launch: give it ~5s to reconnect
    m.stepper.control = "start"
end sub

sub onStep()
    if m.wait > 0
        m.wait--
        if m.wait = 0 then print "PROBE|start"
        return
    end if
    if m.step < m.types.count()
        sweepType(m.types[m.step])
        m.step++
    else if m.step = m.types.count() or m.step = 9999
        m.step = 100000
        sweepAdded()
        sweepContent()
    else if not behaveStep()
        m.stepper.control = "stop"
        print "PROBE|done"
    end if
end sub

sub sweepType(name as string)
    node = CreateObject("roSGNode", name)
    if node = invalid
        print "PROBE|sw|"; name; "|not created"
        return
    end if
    types = node.getFieldTypes()
    if name = "Node" or name = "Group"
        for each key in types
            m.base[LCase(key)] = name
        end for
    end if
    keys = types.keys()
    keys.sort("i")
    print "PROBE|sw|"; name; "|fields="; keys.count().toStr()
    for each key in keys
        owner = m.base[LCase(key)]
        if m.skip[LCase(key)] = invalid and (owner = invalid or owner = name)
            sweepField(name, node, key, types[key])
        end if
    end for
end sub

' Fields added from BrightScript, one per type.
sub sweepAdded()
    node = CreateObject("roSGNode", "Node")
    for each kind in addedKinds()
        if node.addField("a_" + kind, kind, false)
            sweepField("added", node, "a_" + kind, kind)
        else
            print "PROBE|sw|added.a_"; kind; "|not added"
        end if
    end for
end sub

' Metadata fields, which getFieldTypes() does not list until they are used. `fresh` was never written.
sub sweepContent()
    node = CreateObject("roSGNode", "ContentNode")
    fresh = CreateObject("roSGNode", "ContentNode")
    for each key in ["title", "description", "url", "hdPosterUrl", "fhdPosterUrl", "rating", "releaseDate", "streamFormat", "contentType", "shortDescriptionLine1", "titleSeason", "actors", "categories", "length", "bookmarkPosition", "starRating", "live", "hdBranded", "playStart", "minBandwidth", "episodeNumber", "textOverlayBody", "hdGridPosterUrl", "subtitleUrl"]
        kind = node.getFieldType(key)
        sweepField("content", node, key, kind)
        before = show(fresh[key])
        fresh[key] = invalid
        print "PROBE|sw|fresh."; key; "|"; kind; "|"; before; "|-|"; show(fresh[key])
    end for
end sub

sub sweepField(owner as string, node as object, key as string, kind as string)
    sample = sampleFor(key, LCase(kind))
    if sample = invalid then return
    if m.without.doesExist(owner + "." + key)
        print "PROBE|sw|"; owner; "."; key; "|"; kind; "|skipped"
        return
    end if
    print "PROBE|try|"; owner; "."; key
    before = show(node[key])
    node[key] = sample
    after = show(node[key])
    node.observeField(key, "onAny")
    m.calls = 0
    node[key] = invalid
    reset = show(node[key])
    print "PROBE|sw|"; owner; "."; key; "|"; kind; "|"; before; "|"; after; "|"; reset; "|n="; m.calls.toStr()
    node.unobserveField(key)
end sub

sub onAny()
    m.calls++
end sub
