' Each throw must report its own number and message, whatever was thrown before it.
sub main()
    toss("abc")
    toss({ number: 5 })
    toss("abc")
    toss({ message: "abc" })
    toss(1)
    toss({ backtrace: 1 })
    toss({ number: 38 })
    toss("abc")
end sub

sub toss(value)
    try
        throw value
    catch e
        print e.number.toStr(); " "; e.message
    end try
end sub
