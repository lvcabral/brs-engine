function redBitmap() as object
    bmp = CreateObject("roBitmap", {width: 16, height: 16, AlphaEnable: false})
    bmp.Clear(&hFF0000FF)
    bmp.Finish()
    return bmp
end function

' Whether the bitmap still has the pixels it was made with.
function intact(bmp as object) as string
    return (pixels(bmp) = pixels(redBitmap())).ToStr()
end function

function pixels(bmp as object) as string
    png = invalid
    try
        png = bmp.GetPng(0, 0, 16, 16)
    catch e
    end try
    if png = invalid then return "invalid"
    return png.ToHexString()
end function
