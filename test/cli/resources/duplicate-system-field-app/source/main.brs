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

    print "=== Duplicate System Field Repro Complete ==="
end sub
