"""Transform the supplied vanilla lobby styles.css into a scoped Next.js
stylesheet (src/app/room/[code]/spydex-lobby.css).

Every selector is prefixed with `.sdx-lobby` so nothing leaks into the
global design system. Global rules (body, :root, *, button, svg, h1,
dialog) are converted to scoped equivalents; supplied assets are replaced
with SPYDEX originals (see the asset map in the header comment); the
demo-only bits (toast, demo-note, QR canvas, bottom strips, moon-castle
strip) are dropped.

Run: python3 scripts/transform-lobby-css.py
"""
import re

SRC = "/tmp/spydex-lobby-src/spydex-lobby/styles.css"
OUT = "src/app/room/[code]/spydex-lobby.css"

VAR_RENAMES = {
    "--bg": "--sdx-lobby-bg",
    "--ink": "--sdx-lobby-ink",
    "--muted": "--sdx-lobby-muted",
    "--purple": "--sdx-lobby-purple",
    "--border": "--sdx-lobby-border",
    "--green": "--sdx-lobby-green",
    "--panel": "--sdx-lobby-panel",
}


def strip_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.S)


def split_rules(css: str):
    """Split top-level CSS into (selector, block) pairs, respecting strings
    and nested braces (@media). Returns list of (selector, inner_css)."""
    rules = []
    i, n = 0, len(css)
    while i < n:
        while i < n and css[i].isspace():
            i += 1
        if i >= n:
            break
        # selector up to first '{' (respecting strings)
        j = i
        in_str = None
        while j < n:
            ch = css[j]
            if in_str:
                if ch == in_str:
                    in_str = None
            elif ch in "\"'":
                in_str = ch
            elif ch == "{":
                break
            j += 1
        selector = css[i:j].strip()
        # block: match braces
        depth = 1
        k = j + 1
        in_str = None
        while k < n and depth > 0:
            ch = css[k]
            if in_str:
                if ch == in_str:
                    in_str = None
            elif ch in "\"'":
                in_str = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
            k += 1
        rules.append((selector, css[j + 1:k - 1]))
        i = k
    return rules


def rename_vars(text: str) -> str:
    for old, new in VAR_RENAMES.items():
        text = text.replace(f"var({old})", f"var({new})")
        # declarations like `--bg:#0e091a;`
        text = re.sub(rf"(?<![\w-]){re.escape(old)}\s*:", f"{new}:", text)
    return text


def drop_decl(block: str, prop: str) -> str:
    return re.sub(rf"{re.escape(prop)}\s*:[^;]+;?", "", block)


def transform_selector(sel: str) -> str | None:
    """Return the scoped selector, or None to drop the rule entirely."""
    sel = sel.strip()
    if not sel:
        return None
    # Special cases (checked before the generic prefix).
    if sel == ":root":
        return ".sdx-lobby"
    if sel == "body":
        return ".sdx-lobby"
    if sel == "*":
        return None  # Tailwind preflight already sets box-sizing
    if sel == ".svg-library":
        return None  # lucide icons are used instead of the SVG symbol lib
    if sel == ".demo-note" or sel == ".demo-note[hidden]":
        return None  # demo note must never render when connected
    if sel == ".toast" or sel == ".toast.visible":
        return None  # the app uses inline copy/error feedback, no toast
    if sel == ".qr-canvas":
        return None  # the app's InviteFriendsModal renders the QR
    if sel == ".moon-art":
        return None  # moon is in the hero background crop (see .hero rule)
    if sel == ".brand img":
        return None  # the app's Logo component renders the brand
    if sel == ".crown-mark svg":
        return None  # lucide Crown uses fill="currentColor" instead
    if sel == ".lobby-shell:before" or sel == ".lobby-shell:after":
        return None  # bottom sakura strips: no assets; sakura layer covers it
    if sel == "dialog":
        return ".sdx-lobby .sdx-modal"
    if sel == "dialog::backdrop":
        return ".sdx-lobby .sdx-modal-overlay"
    if sel == "h1":
        return ".sdx-lobby .sdx-h1"
    if sel == "h1 em":
        return ".sdx-lobby .sdx-h1 em"
    if sel == "svg":
        return ".sdx-lobby svg.sdx-ic"
    if sel == "button":
        return ".sdx-lobby button"
    if sel == "button,a":
        return ".sdx-lobby button, .sdx-lobby a"
    if sel == "button:disabled":
        return ".sdx-lobby button:disabled"
    if sel == "button:focus-visible,a:focus-visible":
        return ".sdx-lobby button:focus-visible, .sdx-lobby a:focus-visible"
    if sel == "button:active:not(:disabled)":
        return ".sdx-lobby button:active:not(:disabled)"
    # Modal pieces -> sdx- names.
    if sel.startswith(".modal-head"):
        return ".sdx-lobby " + sel.replace(".modal-head", ".sdx-modal-head", 1)
    if sel.startswith(".modal-body"):
        return ".sdx-lobby " + sel.replace(".modal-body", ".sdx-modal-body", 1)
    if sel.startswith(".modal-code"):
        return ".sdx-lobby " + sel.replace(".modal-code", ".sdx-modal-code", 1)
    if sel.startswith(".settings-list"):
        return ".sdx-lobby " + sel.replace(".settings-list", ".sdx-settings-list", 1)
    # h1 inside media queries.
    if sel == ".hero-content h1":
        return ".sdx-lobby .hero-content .sdx-h1"
    if sel == ".hero-content h1 em":
        return ".sdx-lobby .hero-content .sdx-h1 em"
    # Generic: prefix every selector in a comma list.
    parts = [p.strip() for p in sel.split(",")]
    out = []
    for p in parts:
        if p.startswith(".sdx-lobby"):
            out.append(p)
        elif p.startswith("."):
            out.append(".sdx-lobby " + p)
        else:
            out.append(".sdx-lobby " + p)
    return ", ".join(out)


def transform_block(selector: str, block: str) -> str:
    block = rename_vars(block)
    if selector == ":root":
        block = drop_decl(block, "color-scheme")
        block = drop_decl(block, "--unit")
    if selector == "body":
        # Only the background/colour carry over to the shell. The
        # supplied min-height:100vh is NOT carried: inside the app the
        # shell is one section of a longer page, and 100vh would force
        # a full viewport of empty space under the lobby.
        return ("background:radial-gradient(ellipse at 50% 8%,#25103a 0,"
                "#10091c 55%,#080610 100%);color:var(--sdx-lobby-ink);")
    if selector == "dialog":
        # Native <dialog> -> fixed React modal box.
        return ("position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);"
                "z-index:70;margin:0;" + block)
    if selector == "dialog::backdrop":
        return "position:fixed;inset:0;z-index:60;" + block
    if ".hero-left" in selector or ".hero-right" in selector:
        # Supplied warrior crops are NOT copied; roster portraits render
        # as <Image> inside these divs — drop the background-image, keep
        # the mask.
        block = re.sub(r"background-image\s*:[^;]+;?", "", block)
    if ".roster-art" in selector and "background" in block:
        # Supplied silhouette strip is NOT copied; a different crop of the
        # same original hero art (pagoda + mountains) fills the slot.
        block = re.sub(
            r"background\s*:[^;]+;",
            "background:url(/images/room-lobby-hero.jpg) 25% 65%/cover no-repeat;",
            block,
        )
    if ".universe-art" in selector and "background" in block:
        # Supplied emblem strip is NOT copied; the app's universe chips
        # (real colours + initials) render inside this slot instead.
        block = re.sub(r"background\s*:[^;]+;", "", block)
    if selector == ".universe-art" and "width:22%" in block:
        # The chips render inside this slot: centre them like the
        # supplied emblem strip was centred. (Base rule only — the
        # media-query rules must keep their own layout.) The minified
        # source omits the last declaration's semicolon, so add one
        # first or the appended declarations merge into mask-image.
        if not block.rstrip().endswith(";"):
            block += ";"
        block += ("display:flex;align-items:center;justify-content:center;"
                  "gap:6px;overflow:hidden;padding:0 8px;")
    if ".hero:after" in selector:
        # Let the hero background art show through the gradient.
        block = block.replace(
            "linear-gradient(#100b21,#100b25 65%,#150a28)",
            "linear-gradient(#100b21b3,#100b25a6 65%,#150a28d9)",
        )
    return block


def transform(css: str, depth: int = 0) -> str:
    out = []
    for selector, block in split_rules(css):
        selector = selector.strip()
        if selector.startswith("@media"):
            inner = transform(block, depth + 1)
            if inner.strip():
                out.append(f"{selector}{{{inner}}}")
            continue
        if selector.startswith("@"):
            out.append(f"{selector}{{{block}}}")
            continue
        # A selector list may mix keep/drop (e.g. ".a,.b").
        new_sels = []
        for part in selector.split(","):
            t = transform_selector(part)
            if t:
                new_sels.append(t)
        if not new_sels:
            continue
        new_sel = ", ".join(new_sels)
        new_block = transform_block(selector, block)
        if not new_block.strip():
            continue
        out.append(f"{new_sel}{{{new_block}}}")
    return "\n".join(out)


def main():
    css = strip_comments(open(SRC).read())
    scoped = transform(css)
    # The hero background: SPYDEX's original red-moon + pagoda art. The
    # moon band (top-right of the image) shows through the supplied
    # gradient overlay; the separate moon-castle strip is not used.
    scoped += (
        "\n.sdx-lobby .hero{background-image:url(/images/room-lobby-hero.jpg);"
        "background-size:cover;background-position:center 18%;}\n"
    )
    # The app's <Logo /> wordmark is fixed-size text, while the supplied
    # brand is an image that scales down with cqw — at 390px the full
    # wordmark overflows the topbar and overlaps the settings gear.
    # On phones show the emblem only (the supplied mobile brand is a
    # ~100px mark), exactly like the supplied design's compact brand.
    scoped += (
        "\n@media(max-width:560px){"
        ".sdx-lobby .brand .leading-none{display:none}"
        "}\n"
    )
    header = (
        "/* Battle Lobby UI — ported from the supplied vanilla source\n"
        " * (styles.css) and scoped under `.sdx-lobby` so no rule leaks\n"
        " * into the global design system. Generated by\n"
        " * scripts/transform-lobby-css.py — do not hand-edit; re-run the\n"
        " * script after changing the supplied source.\n"
        " *\n"
        " * Asset map (supplied -> SPYDEX original):\n"
        " *  hero-left/right.webp -> /characters/sasuke-rinnegan.jpg and\n"
        " *    /characters/naruto-kcm.jpg (roster portraits, rendered as\n"
        " *    <Image> inside .hero-art; the supplied crops are NOT copied)\n"
        " *  moon-castle.webp -> omitted; the moon is in the .hero\n"
        " *    background crop of /images/room-lobby-hero.jpg\n"
        " *  lobby-art.webp -> a different crop of the same\n"
        " *    /images/room-lobby-hero.jpg (pagoda + mountains) in .roster-art\n"
        " *  universes.webp -> the app's universe chips (real colours +\n"
        " *    initials) rendered inside .universe-art\n"
        " *  logo.webp -> the app's <Logo /> component (logo-emblem.png +\n"
        " *    SPYDEX DRAFTX wordmark); the supplied wordmark is NOT copied\n"
        " *  avatar.webp -> <UserAvatar /> (real user photo or initials)\n"
        " *  bottom-left/right.webp -> omitted; the global sakura layer\n"
        " *    carries the corner decoration\n"
        " *  qr.js -> NOT vendored; the app's InviteFriendsModal (qrcode\n"
        " *    package) renders the QR\n"
        " */\n"
    )
    open(OUT, "w").write(header + scoped)
    print(f"wrote {OUT} ({len(scoped)} chars)")


if __name__ == "__main__":
    main()
