#!/bin/bash
# The Linux budget: cold and warm start, a session (home, play, paused, minimised) and ten map changes.
# Needs an X display with OpenGL and a site that answers (site.ts), and writes one JSON file per run into OUT.
#
#   run.sh PACKAGE_DIR DATA_DIR OUT_DIR [start|session|maps ...]
#
# In a container without vertical sync or a sound card: vblank_mode=0 SDL_AUDIO_DRIVER=dummy.
# PACKAGE_DIR holds bunnyhop-native and resources/. DATA_DIR is kept between runs: the first run downloads the maps.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
package=$(cd "$1" && pwd)
mkdir -p "$2" "$3"
data=$(cd "$2" && pwd)
out=$(cd "$3" && pwd)
shift 3
parts=${*:-start session maps}
starts=${STARTS:-5}

folder="$data/bunnyhop.lol/Bunnyhop Native"
mkdir -p "$folder"
if [ ! -f "$folder/settings.json" ]; then
    echo '{"fpsLimit": 300}' > "$folder/settings.json"
fi

measure() {
    local name=$1
    shift
    echo "== $name"
    python3 "$here/measure.py" --game "$package/bunnyhop-native" --data "$data" --out "$out/$name.json" "$@"
}

# A cold start reads the web view's libraries from the disk too.
mapfile -t web_view < <(ldconfig -p | awk '/libwebkit2gtk-4.1.so.0 |libjavascriptcoregtk-4.1.so.0 / {print $NF}')
for part in $parts; do
    case $part in
        start)
            for index in $(seq "$starts"); do
                measure "start-cold-$index" --cold "$package" "$data" "${web_view[@]}" -- "$here/steps/start.txt"
            done
            for index in $(seq "$starts"); do
                measure "start-warm-$index" "$here/steps/start.txt"
            done
            ;;
        *) measure "$part" "$here/steps/$part.txt" ;;
    esac
done
