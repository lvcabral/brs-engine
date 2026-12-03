# Waits for the probe to finish, reading ECP query/r2d2-bitmaps at each await line, and prints its trace.
# Usage: collect <console log> <ECP base url>
collect() {
    local log=$1 ecp=$2 deadline=$((SECONDS + 180)) xml used count
    typeset -A seen
    current() { tr -d '\r' < $log | awk '/^PROBE\|start/{n=0} {buf[n++]=$0} END{for(i=0;i<n;i++) print buf[i]}' | grep '^PROBE|'; }
    while (( SECONDS < deadline )); do
        for name in ${(f)"$(current | sed -n 's/^PROBE|await|r2d2|//p')"}; do
            [[ -n ${seen[$name]:-} ]] && continue
            perl -e 'select undef,undef,undef,1' # a release may take a moment
            xml=$(curl -s -m 5 $ecp/query/r2d2-bitmaps | tr -d '\r\n')
            used=$(echo $xml | sed -nE 's/.*<texture-memory>[^/]*<used>([0-9]+)<.*/\1/p')
            count=$(echo $xml | grep -oE '<width>1280</width>' | wc -l | tr -d ' ')
            seen[$name]="used=${used:-?}|bitmaps1280=$count"
        done
        current | grep -q '^PROBE|done' && break
        perl -e 'select undef,undef,undef,0.2'
    done
    for name in before temp-bitmaps temp-regions temp-arrays; do
        echo "PROBE|textures|$name|${seen[$name]:-not read}"
    done
    current | grep -vE '^PROBE\|(start|done|await)'
}
