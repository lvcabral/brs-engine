' Poster.loadDisplayMode reads back in lowercase, an unknown value as an empty string.
sub main()
    poster = createObject("roSGNode", "Poster")
    print poster.loadDisplayMode
    poster.loadDisplayMode = "ScaleToFit"
    print poster.loadDisplayMode
    poster.loadDisplayMode = "limitSize"
    print poster.loadDisplayMode
    poster.loadDisplayMode = "noScale"
    print poster.loadDisplayMode
    poster.loadDisplayMode = "Bogus"
    print "[" + poster.loadDisplayMode + "]"
end sub
