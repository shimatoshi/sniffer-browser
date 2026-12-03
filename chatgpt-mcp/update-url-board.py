#!/data/data/com.termux/files/usr/bin/python3

import base64
import datetime
import json
import subprocess
import sys

REPO = "shimatoshi/project-urls"
PATH = "urls.json"


def gh(*args, input_text=None):
    p = subprocess.run(
        ["gh", *args],
        input=input_text,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    if p.returncode != 0:
        raise SystemExit(p.stderr.strip() or f"gh exit {p.returncode}")

    return p.stdout


def main():
    if len(sys.argv) < 3:
        raise SystemExit(
            "usage: update-url-board.py PROJECT URL [DESCRIPTION] [HOST]"
        )

    project = sys.argv[1]
    url = sys.argv[2].rstrip("/")
    description = (
        sys.argv[3]
        if len(sys.argv) >= 4
        else "Sniffer Browser MCP"
    )
    host = sys.argv[4] if len(sys.argv) >= 5 else "pixel3a"

    meta = json.loads(
        gh("api", f"repos/{REPO}/contents/{PATH}")
    )

    raw = base64.b64decode(meta["content"]).decode()
    data = json.loads(raw)

    projects = data.setdefault("projects", {})
    old = projects.get(project, {})

    if (
        old.get("url") == url
        and old.get("description") == description
        and old.get("host") == host
    ):
        print("no-change")
        return

    projects[project] = {
        "url": url,
        "description": description,
        "updated": datetime.datetime.now(
            datetime.timezone.utc
        ).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "host": host,
    }

    encoded = base64.b64encode(
        (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
    ).decode()

    payload = json.dumps({
        "message": f"update {project} URL",
        "content": encoded,
        "sha": meta["sha"],
        "branch": "main",
    })

    result = gh(
        "api",
        "--method", "PUT",
        f"repos/{REPO}/contents/{PATH}",
        "--input", "-",
        input_text=payload,
    )

    out = json.loads(result)
    print(out.get("content", {}).get("html_url", "updated"))


if __name__ == "__main__":
    main()
