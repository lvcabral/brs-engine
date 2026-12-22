sub init()
    m.top.functionName = "addAll"
end sub

' Takes both nodes, waits for the render thread to give them fields, then adds the same fields.
sub addAll()
    port = CreateObject("roMessagePort")
    m.top.observeField("go", port)
    node = m.top.node
    content = m.top.content
    x = node.id
    x = content.id
    m.top.ready = true
    wait(5000, port)
    report("same type", node.addField("same", "integer", false), node, "same")
    report("other type", node.addField("other", "string", false), node, "other")
    report("array", node.addField("list", "array", false), node, "list")
    report("new", node.addField("fresh", "integer", false), node, "fresh")
    report("new color", node.addField("tint", "color", false), node, "tint")
    report("bad type", node.addField("bad", "nosuchtype", false), node, "bad")
    report("metadata", content.addField("title", "string", false), content, "title")
    report("metadata other type", content.addField("url", "integer", false), content, "url")
    report("addFields", node.addFields({ viaFields: 1 }), node, "viaFields")
    node.append({ viaAppend: 1 })
    report("append", "-", node, "viaAppend")
    ' A write after the call, then a write by the render thread.
    node.addField("written", "string", false)
    node.written = 7
    report("write after addField", "-", node, "written")
    m.top.finished = true
end sub

sub report(label as string, returned as dynamic, node as object, name as string)
    value = node[name]
    again = node[name]
    kind = node.getFieldTypes()[name]
    print "PROBE|tk|"; label; "|ret="; returned; "|"; FormatJson(value); " "; type(value); "|again "; FormatJson(again); "|"; kind
end sub
