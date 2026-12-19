' What a call to a built-in function leaves behind: the arguments made just for the call, and the scope an observer
' registered by `observeField` runs in. See README.md.
sub Main()
    sleep(8000) ' lets the console client reconnect after the launch
    print "PROBE|start"
    target = CreateObject("roBitmap", {width: 64, height: 64, AlphaEnable: false})
    display = CreateObject("roScreen", true, 1280, 720)
    textures("before")
    print "PROBE|temp|bitmap|failed=" + drawTempBitmaps(target, display, 100).ToStr()
    textures("temp-bitmaps")
    print "PROBE|temp|region|failed=" + drawTempRegions(target, display, 100).ToStr()
    textures("temp-regions")
    print "PROBE|temp|array|failed=" + appendTempArrays(display, 100).ToStr()
    textures("temp-arrays")
    display = invalid ' an roScreen suspends SceneGraph

    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)
    scene = screen.CreateScene("ProbeScene")
    screen.show()
    sleep(1000)
    scene.observeField("finished", port)
    scene.go = true
    wait(60000, port)
    print "PROBE|done"
    sleep(1000)
end sub

' The host reads ECP query/r2d2-bitmaps while the app waits here.
sub textures(name as string)
    print "PROBE|await|r2d2|" + name
    for i = 1 to 60
        sleep(50)
    end for
end sub

' 100 bitmaps of 1280x720 are 350 MB: they only fit when each one is released after its call.
function drawTempBitmaps(target as object, display as object, count as integer) as integer
    failed = 0
    for i = 1 to count
        if not target.DrawObject(0, 0, newBitmap()) then failed++
        display.SwapBuffers() ' a device keeps the source of a draw until the queue is flushed
    end for
    return failed
end function

function newBitmap() as object
    return CreateObject("roBitmap", {width: 1280, height: 720, AlphaEnable: true, name: "temp"})
end function

' The sheet is released with its variable only if the region made for the call let go of it.
function drawTempRegions(target as object, display as object, count as integer) as integer
    failed = 0
    for i = 1 to count
        sheet = newBitmap()
        if type(sheet) <> "roBitmap" then
            failed++
        else if not target.DrawObject(0, 0, CreateObject("roRegion", sheet, 0, 0, 8, 8)) then
            failed++
        end if
        sheet = invalid
        display.SwapBuffers()
    end for
    return failed
end function

function appendTempArrays(display as object, count as integer) as integer
    failed = 0
    for i = 1 to count
        bmp = newBitmap()
        list = []
        list.Append([bmp])
        if type(list[0]) <> "roBitmap" then failed++
        list = invalid
        bmp = invalid
        display.SwapBuffers()
    end for
    return failed
end function
