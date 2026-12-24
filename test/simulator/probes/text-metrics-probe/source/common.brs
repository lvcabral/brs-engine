' Shared by main.brs (roFontRegistry) and ProbeScene (Label).
function probeFontFiles() as object
    return ["Roboto-Regular.ttf", "Metropolis-Regular.ttf", "DejaVuSansCondensed.ttf", "Colon-W01-Regular.ttf", "KomikaText-Regular.ttf", "SF_Cartoonist_Hand.ttf"]
end function

function probeStrings() as object
    return [
        { id: "Hg", text: "Hg" }
        { id: "long", text: "A line that is far too long to fit the width" }
        { id: "kern", text: "AVAWAY To Ta Wo LT" }
        { id: "digits", text: "0123456789" }
        { id: "pangram", text: "The quick brown fox jumps over the lazy dog 1234567890" }
        { id: "spaces", text: "One  Two   Three" }
        { id: "cyr", text: "Съешь же ещё этих мягких французских булок" }
        { id: "cyrMark", text: "а" + chr(1155) + "б" + chr(1156) + "в" }
        { id: "i", text: "iiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiiii" }
    ]
end function
