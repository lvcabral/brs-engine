sub onBase()
    print "PROBE|rd|onChange|base|"; m.top.subtype(); "|"; m.top.title
end sub

sub onDerived()
    print "PROBE|rd|onChange|derived|"; m.top.subtype(); "|"; m.top.title
end sub
