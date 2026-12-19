' Poster.loadDisplayMode is stored lowercase without whitespace, anything else as an empty string,
' and a write that leaves the stored value as it was does not notify.
sub main()
    poster = createObject("roSGNode", "Poster")
    print poster.loadDisplayMode
    port = createObject("roMessagePort")
    poster.observeField("loadDisplayMode", port)
    for each mode in ["ScaleToFit", "SCALETOFIT", " limit Size ", "scaleToFill", "Bogus", "Other"]
        poster.loadDisplayMode = mode
        notified = 0
        msg = port.getMessage()
        while msg <> invalid
            notified = notified + 1
            msg = port.getMessage()
        end while
        print "[" + poster.loadDisplayMode + "] "; notified
    end for
end sub
