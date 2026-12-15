sub Main()
    print "=== Redeclared ContentNode Fields ==="
    movie = CreateObject("roSGNode", "Movie")
    print "default length: "; type(movie.length); " "; movie.length
    print "default directors: "; type(movie.directors); " ["; movie.directors; "]"
    movie.length = "1:05:00"
    movie.directors = "A, B"
    print "length: "; type(movie.length); " "; movie.length; " len "; Len(movie.length)
    print "directors: "; type(movie.directors); " "; movie.directors
    print "field types: "; movie.getFieldType("length"); " "; movie.getFieldType("directors")
    movie.title = "Kept"
    print "title: "; type(movie.title); " "; movie.title

    plain = CreateObject("roSGNode", "ContentNode")
    plain.length = 3900
    print "plain length: "; type(plain.length); " "; plain.length
    print "=== Test Complete ==="
end sub
