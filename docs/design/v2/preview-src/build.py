"""Builds the self-contained docs/design/v2/preview.html, docs/design/v2/contact-sheet.html and
data/images/manifest.json from photo-picks.tsv. Usage: python3 build.py <dir with the font packages>"""

import base64
import hashlib
import html
import json
import pathlib
import re
import sys
import urllib.parse

SRC = pathlib.Path(__file__).parent
OUT = SRC.parent
REPO = OUT.parent.parent
CHECKED = "2026-12-24"
LICENCES = {
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
    "CC BY 2.0 de": "https://creativecommons.org/licenses/by/2.0/de/",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC BY-SA 2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
    "CC BY-SA 2.5": "https://creativecommons.org/licenses/by-sa/2.5/",
    "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
    "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
}
# The photo is good and licensed, but it does not strictly show the dish as named.
NEAR = {
    "paneer-biryani": "Shows paneer pulao, not a layered biryani",
    "millet-khichdi": "Shows varagu (kodo millet) pongal, khichdi's southern cousin",
    "paneer-tikka-salad": "Shows grilled paneer tikka with tomato, more tikka than salad",
}
POOL_NONVEG = {"biryani-4", "biryani-5", *(f"seafood-{n}" for n in range(1, 6))}


def b64(p):
    return base64.b64encode(p.read_bytes()).decode()


def entry(line):
    key, n, title, author, licence, date, sha = line.split("\t")
    n = int(n)
    pool = key.startswith("POOL-")
    base = key.removeprefix("POOL-")
    if pool:
        ident = f"{base}-{n + 1}"
        file = f"public/images/restaurants/{ident}.webp"
    else:
        ident = base if n == 0 else f"{base}-b"
        file = f"public/images/dishes/{ident}.webp"
    name = title.replace(" ", "_")
    h = hashlib.md5(name.encode()).hexdigest()
    enc = urllib.parse.quote(name)
    e = {
        "id": ident,
        "kind": "pool" if pool else "dish",
        "for": base,
        "file": file,
        "title": title,
        "source": f"https://commons.wikimedia.org/wiki/File:{enc}",
        "original": f"https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{enc}",
        "thumb": f"https://thumb.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{enc}/330px-{enc}",
        "author": author,
        "licence": licence,
        "licence_url": LICENCES[licence],
        "photo_date": date or None,
        "sha1_prefix": sha,
        "checked": CHECKED,
    }
    if pool:
        e["diet"] = "nonveg" if ident in POOL_NONVEG else "veg"
    if not pool and base in NEAR:
        e["near_match"] = NEAR[base]
    return e


entries = [entry(l) for l in (OUT / "photo-picks.tsv").read_text().splitlines() if l]
assert len({e["id"] for e in entries}) == len(entries), "duplicate id"
assert all(e["author"] and e["licence"] for e in entries), "missing credit"
raw = json.loads((REPO / "data/raw/dishes.json").read_text())
slugs = {re.sub(r"[^a-z]+", "-", re.sub(r"\s*\(.*\)$", "", d["name"]).lower()) for d in raw}
have = {e["for"] for e in entries if e["kind"] == "dish"}
assert slugs == have, slugs ^ have
(REPO / "data/images").mkdir(parents=True, exist_ok=True)
(REPO / "data/images/manifest.json").write_text(
    json.dumps({"status": "selected, files not downloaded yet", "images": entries}, ensure_ascii=False, indent=2) + "\n"
)
by_id = {e["id"]: e for e in entries}

fonts = pathlib.Path(sys.argv[1]) / "node_modules/@fontsource-variable"
LATIN = "U+0000-00FF,U+2000-206F,U+2190-2193,U+2212,U+2605"
EXT = "U+0100-02BA,U+20A0-20AB"
face = lambda n, p, u: (
    f'@font-face{{font-family:{n};src:url(data:font/woff2;base64,{b64(fonts / p)}) format("woff2");font-weight:100 900;unicode-range:{u}}}'
)
css_fonts = "".join(
    [
        face("GeistP", "geist/files/geist-latin-wght-normal.woff2", LATIN),
        face("GeistP", "geist/files/geist-latin-ext-wght-normal.woff2", EXT),
        face("AnekP", "anek-latin/files/anek-latin-latin-wght-normal.woff2", LATIN),
        face("AnekP", "anek-latin/files/anek-latin-latin-ext-wght-normal.woff2", EXT),
    ]
)
photos = {p.stem: f"data:image/webp;base64,{b64(p)}" for p in sorted((SRC / "photos").glob("*.webp"))}
credit = lambda e: (
    f'<a href="{e["source"]}">{html.escape(e["title"].rsplit(".", 1)[0])}</a> by {html.escape(e["author"])} '
    f'(<a href="{e["licence_url"]}">{e["licence"]}</a>)'
)
page = (SRC / "preview.html").read_text()
for mark, value in [
    ("/*FONTS*/", css_fonts),
    ("/*CSS*/", (SRC / "preview.css").read_text()),
    ("<!--CREDITS-->", "; ".join(credit(by_id[k]) for k in photos) + "."),
    ("/*PHOTOS*/{}", json.dumps(photos)),
    ("/*JS*/", (SRC / "preview.js").read_text()),
]:
    assert page.count(mark) == 1, mark
    page = page.replace(mark, value)
(OUT / "preview.html").write_text(page)

fig = lambda e: (
    f'<figure><img src="{e["thumb"]}" alt="" loading="lazy" width="330" height="220"><figcaption><b>{e["id"]}</b>'
    + (f'<em>Near match: {e["near_match"]}</em>' if "near_match" in e else "")
    + f"{credit(e)}</figcaption></figure>"
)
group = lambda t, l: f"<h2>{t}</h2><div class=g>{''.join(map(fig, l))}</div>"
dish = [e for e in entries if e["kind"] == "dish"]
(OUT / "contact-sheet.html").write_text(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Twiggy v2 photo contact sheet</title>'
    "<style>body{font:13px/1.4 system-ui;margin:24px;color:#211a1e;background:#faf7f2}h2{font-size:22px;margin:28px 0 12px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px}"
    "figure{margin:0}img{width:100%;height:auto;aspect-ratio:3/2;object-fit:cover;border-radius:10px;background:#e4dcd3}b{display:block;font-size:14px;margin-top:6px}em{display:block;color:#8a4b00;font-style:normal}a{color:inherit}figcaption{overflow-wrap:anywhere}</style>"
    "<h1>Twiggy v2 photo contact sheet</h1><p>Loads thumbnails from Wikimedia Commons, so it needs a connection.</p>"
    + group("Dishes: main photo", [e for e in dish if not e["id"].endswith("-b")])
    + group("Dishes: second photo, used when a dish repeats in a row", [e for e in dish if e["id"].endswith("-b")])
    + group("Restaurant pool, by cuisine", [e for e in entries if e["kind"] == "pool"])
)
print(len(slugs), "dishes,", len(dish), "dish photos,", len(entries) - len(dish), "pool; preview", len(page) // 1024, "KB")
