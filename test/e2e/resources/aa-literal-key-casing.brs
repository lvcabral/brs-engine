sub Main()
    unquoted = { camelCase: 1, ALL_CAPS: 2, PascalCase: 3 }
    print "unquoted keys: " + unquoted.keys().join(",")

    unquotedForEach = []
    for each k in unquoted
        unquotedForEach.push(k)
    end for
    print "unquoted foreach: " + unquotedForEach.join(",")
    print "unquoted eq exact: " + (unquotedForEach[0] = "camelCase").toStr()
    print "unquoted eq lower: " + (unquotedForEach[0] = "camelcase").toStr()
    print "unquoted json: " + FormatJson(unquoted)

    quoted = { "camelCase": 1, "ALL_CAPS": 2, "PascalCase": 3 }
    print "quoted keys: " + quoted.keys().join(",")

    quotedForEach = []
    for each k in quoted
        quotedForEach.push(k)
    end for
    print "quoted foreach: " + quotedForEach.join(",")
    print "quoted eq exact: " + (quotedForEach[0] = "camelCase").toStr()
    print "quoted json: " + FormatJson(quoted)

    mixed = { UnquotedKey: 1, "QuotedKey": 2 }
    print "mixed keys: " + mixed.keys().join(",")
    print "mixed json: " + FormatJson(mixed)

    dupUnquoted = { ItemKey: 1, ITEMKEY: 2 }
    print "dup unquoted: " + dupUnquoted.keys().join(",") + "=" + dupUnquoted.itemkey.toStr()

    dupMixed = { ItemKey: 1, "ItemKey": 2 }
    print "dup mixed: " + dupMixed.keys().join(",") + "=" + dupMixed.itemkey.toStr()

    recase = { AlphaKey: 1 }
    print "recase init: " + recase.keys().join(",")
    recase["AlphaKey"] = 2
    print "recase bracket: " + recase.keys().join(",") + "=" + recase.alphakey.toStr()
    recase.AlphaKey = 3
    print "recase dot: " + recase.keys().join(",") + "=" + recase.alphakey.toStr()
end sub
