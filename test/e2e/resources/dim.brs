sub main()
    ' initialize foo to some base value
    x = box(3)
    y = box(4)
    dim array[x, y]

    print array.count()
    print array[0].count()
    print array[3].count()

    array[3][4] = "hello"
    print array[3, 4]

    print array[4]
    print array[3][5]

    dim d[5]
    print d.count(); d.capacity(); d.isEmpty(); d.isResizable()
    print type(d[0])
    print formatJson(d)
    iterations = 0
    for each item in d
        iterations++
    end for
    print iterations
    d.push("x")
    print d[0]; d.count(); d.capacity()

    dim g[2, 3]
    print g.count(); g.capacity(); g[0].count(); g[0].capacity()
    print type(g[0][0])
    g[1, 2] = 7
    print formatJson(g)

    dim f[2.9]
    print f.count(); f.capacity()

    dim c[1, 2, 3]
    print formatJson(c)
end sub
