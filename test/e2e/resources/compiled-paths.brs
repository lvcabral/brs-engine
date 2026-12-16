' Runs each code path twice: the first run compiles its nodes, the second runs the cached closures,
' so both have to print the same thing.
sub main()
    for pass = 1 to 2
        print "pass"; pass
        operands()
        shortCircuit()
        increments()
        steps()
        calls()
        conditions()
        assignments()
        errors()
    end for
end sub

sub operands()
    boxedInt = CreateObject("roInt")
    boxedInt.setInt(4)
    boxedFloat = CreateObject("roFloat")
    boxedFloat.setFloat(1.5)
    ' boxed and mixed operands take the slow path after a fast one on the same node
    values = [2, boxedInt, 2.5, boxedFloat]
    for each value in values
        print value + 1; value - 1; value * 2; value / 2; value < 3; value > 3
    end for
    print "ab" + "cd"; "ab" < "cd"; "ab" > "cd"
    print 7 mod 3; 7 \ 2; 2 ^ 3; 1 << 2; 8 >> 1
    print 3 = 3; 3 <> 3; 3 <= 3; 3 >= 4
    print -boxedInt; not true; not 0
    print (1 + 2) * 3
end sub

sub shortCircuit()
    m.calls = 0
    print false and called(); true or called(); true and called(); false or called()
    print 0 and 1; 1 or 0
    print "calls"; m.calls
end sub

function called() as boolean
    m.calls = m.calls + 1
    return true
end function

sub increments()
    aa = { count: 0 }
    arr = [10, 20, 30]
    n = 5
    for i = 0 to 2
        aa.count++
        arr[i]++
        arr[i]++
        n--
    end for
    print aa.count; arr[0]; arr[1]; arr[2]; n
end sub

sub steps()
    ' the same loop runs with a different step each time
    for each stepValue in [1, 2, 3, -2]
        line = ""
        if stepValue > 0
            for i = 0 to 6 step stepValue
                line = line + i.toStr() + " "
            end for
        else
            for i = 6 to 0 step stepValue
                line = line + i.toStr() + " "
            end for
        end if
        print line
    end for
end sub

sub calls()
    obj = {
        name: "obj",
        whoAmI: function() as string
            return m.name
        end function
    }
    funcs = [double]
    print obj.whoAmI(); funcs[0](21); double(double(2))
    nothing = invalid
    print type(nothing?.name)
    print obj.count(); obj.keys().count()
end sub

function double(x as integer) as integer
    return x * 2
end function

sub conditions()
    boxedTrue = CreateObject("roBoolean")
    boxedTrue.setBoolean(true)
    for each condition in [true, false, boxedTrue, 1, 0]
        if condition
            print "then"
        else if condition = false
            print "else if"
        else
            print "else"
        end if
    end for
end sub

sub assignments()
    x% = 3.7
    y! = 2
    s$ = "str"
    plain = x% + y!
    print x%; y!; s$; plain
end sub

sub errors()
    try
        bad = "text" - 1
    catch e
        print e.number; lines(e.backtrace)
    end try
    try
        missing = invalid
        print missing.field
    catch e
        print e.number; lines(e.backtrace)
    end try
end sub

function lines(backtrace as object) as string
    result = ""
    for each entry in backtrace
        result = result + " " + entry.line_number.toStr()
    end for
    return result
end function
