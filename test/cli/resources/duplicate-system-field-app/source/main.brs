sub Main()
    print "=== Duplicate System Field Repro ==="

    ' A device ignores a redeclared system field (no error), and still adds the fields declared after it.
    sysNode = CreateObject("roSGNode", "SystemFieldGroup")
    print "opacity = "; sysNode.opacity
    sysNode.rotation = 1.5
    print "rotationCalls = "; sysNode.rotationCalls
    print "customField = "; sysNode.customField

    ' Redeclaring a field defined in an ANCESTOR XML component is still a duplicate error:
    ' the guard must remain for non-system fields, so "afterField" is never added.
    xmlNode = CreateObject("roSGNode", "XmlChildComp")
    print "sharedField = "; xmlNode.sharedField
    print "afterField type = "; type(xmlNode.afterField)

    ' A ContentNode's metadata is redeclared once: the XML type, value and onChange apply, and addFields finds it.
    content = CreateObject("roSGNode", "ContentBase")
    print "types = "; content.getFieldTypes().title; " "; content.getFieldTypes().length
    content.addFields({ title: "new", length: "new" })
    print "title = "; content.title; ", length = "; content.length
    content.title = "written"
    print "changedBy = "; content.changedBy

    ' Redeclaring it again in a derived component is a duplicate.
    derived = CreateObject("roSGNode", "ContentDerived")
    print "derived title = "; derived.title

    ' An alias to a child's metadata makes it a field both nodes have.
    aliased = CreateObject("roSGNode", "ContentAlias")
    aliased.addFields({ aliasTitle: "new" })
    aliased.findNode("item").append({ title: "new" })
    print "aliasTitle = ["; aliased.aliasTitle; "]"

    print "=== Duplicate System Field Repro Complete ==="
end sub
