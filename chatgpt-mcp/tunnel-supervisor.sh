#!/data/data/com.termux/files/usr/bin/sh

set -u

PROJECT="sniffer-mcp"
DESCRIPTION="Sniffer Browser MCP"
HOST="pixel3a"

HERE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
TMPBASE="${TMPDIR:-${PREFIX}/tmp}"

LOG="$TMPBASE/sniffer-mcp-cloudflared.log"
URLFILE="$HERE/tunnel-url.txt"

while true; do
    rm -f "$LOG"

    cloudflared tunnel \
        --url http://127.0.0.1:8765 \
        --no-autoupdate \
        >"$LOG" 2>&1 &

    CF_PID=$!
    URL=""

    i=0
    while kill -0 "$CF_PID" 2>/dev/null; do
        URL="$(
            grep -Eo 'https://[-a-zA-Z0-9]+\.trycloudflare\.com' "$LOG" 2>/dev/null \
            | head -1
        )"

        if [ -n "$URL" ]; then
            break
        fi

        i=$((i + 1))
        if [ "$i" -ge 60 ]; then
            break
        fi

        sleep 1
    done

    if [ -n "$URL" ]; then
        OLD="$(cat "$URLFILE" 2>/dev/null || true)"

        if [ "$URL" != "$OLD" ]; then
            printf '%s\n' "$URL" > "$URLFILE"

            "$HERE/update-url-board.py" \
                "$PROJECT" \
                "$URL" \
                "$DESCRIPTION" \
                "$HOST" || true
        fi
    fi

    wait "$CF_PID" 2>/dev/null || true
    sleep 3
done
