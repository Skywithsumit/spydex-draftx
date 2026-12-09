"""Transform the supplied vanilla dashboard styles.css into a scoped
Next.js stylesheet (src/app/dashboard/dashboard-supplied.css).

Every selector is prefixed with `.sdx-dash` so nothing leaks into the
global design system or fights the glass navbar / sakura layer. Global
rules (body, :root, *, button, svg) are converted to scoped equivalents;
supplied artwork crops are replaced with SPYDEX originals (see the asset
map in the header comment); the demo-only bits (topbar, dialog/toast
system, demo-note, reward art image) are dropped — the app's global
navbar, real routes and inline feedback cover those slots.

Run: python3 scripts/transform-dashboard-css.py
"""
import re

SRC = "/tmp/spydex-dashboard-src/spydex-dashboard/styles.css"
OUT = "src/app/dashboard/dashboard-supplied.css"

VAR_RENAMES = {
    "--bg": "--sdx-dash-bg",
    "--ink": "--sdx-dash-ink",
    "--muted": "--sdx-dash-muted",
    "--purple": "--sdx-dash-purple",
    "--gold": "--sdx-dash-gold",
    "--line": "--sdx-dash-line",
    "--panel": "--sdx-dash-panel",
    "--pad": "--sdx-dash-pad",
    "--stat-color": "--sdx-dash-stat-color",
    "--stat-bg": "--sdx-dash-stat-bg",
    # --stat-image is dropped entirely (no supplied art); see transform_block.
    "--stat-image": "--sdx-dash-stat-image",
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
        text = re.sub(rf"(?<![\w-]){re.escape(old)}\s*:", f"{new}:", text)
    return text


def drop_decl(block: str, prop: str) -> str:
    return re.sub(rf"{re.escape(prop)}\s*:[^;]+;?", "", block)


# Selectors to drop entirely (topbar, dialog/toast, demo bits, art slots
# that are filled by SPYDEX originals rendered in JSX instead).
DROP_EXACT = {
    "*", ".scenery", ".topbar", ".brand", ".brand img", ".sdx",
    ".topbar nav", ".nav-link", ".nav-link.active",
    ".nav-link:nth-child(2) i", ".nav-link:nth-child(5) i",
    ".account", ".mini-avatar", ".account-name", ".guest-tag",
    ".login-nav", ".start-nav", ".mobile-menu",
    "i[data-icon]", "button[data-icon]", "svg",
    ".avatar", ".reward-art", ".featured-art",
    ".entry-icon img", ".empty-battles img", ".rank-item img",
    "#demo-note", "dialog", "dialog::backdrop",
    ".dialog-head", ".dialog-head h2", ".dialog-head .icon-button",
    ".dialog-body", ".dialog-body label", ".dialog-body input",
    ".dialog-body .primary", "#toast", "#toast.show",
    "body:before", "body:after",
}
# Prefix matches: drop any selector starting with one of these.
DROP_PREFIX = (
    ".topbar", ".account", ".nav-link", ".dialog-",
    ".scenery", "#toast", "body:",
)
# Inside @media blocks the same drops apply, plus a few media-only ones.
DROP_EXACT_MEDIA_EXTRA = {
    ".topbar nav.open", ".topbar nav .nav-link", ".account .guest-tag",
    ".account .icon-button[data-action=logout]",
    ".topbar .live-pill,.login-nav,.start-nav",
}


def transform_selector(sel: str, depth: int = 0) -> str | None:
    """Return the scoped selector, or None to drop the rule entirely."""
    sel = sel.strip()
    if not sel:
        return None
    if sel == "*":
        # Top level: Tailwind preflight already sets box-sizing. Inside
        # @media (prefers-reduced-motion) the `*` rule must be kept,
        # scoped so it never leaks.
        return None if depth == 0 else ".sdx-dash *"
    if sel in ("*:before", "*:after"):
        return None if depth == 0 else f".sdx-dash *{sel[1:]}"
    if sel in DROP_EXACT or sel in DROP_EXACT_MEDIA_EXTRA:
        return None
    if any(sel.startswith(p) for p in DROP_PREFIX):
        return None
    # Special cases (checked before the generic prefix).
    if sel == ":root":
        return ".sdx-dash"
    if sel == "body":
        return ".sdx-dash"
    if sel == "button,a":
        return ".sdx-dash button, .sdx-dash a"
    if sel == "button":
        return ".sdx-dash button"
    if sel == "button:disabled":
        return ".sdx-dash button:disabled"
    if sel == "button:focus-visible,a:focus-visible":
        return ".sdx-dash button:focus-visible, .sdx-dash a:focus-visible"
    if sel == "button:hover:not(:disabled)":
        return ".sdx-dash button:hover:not(:disabled)"
    if sel == "button:active:not(:disabled)":
        return ".sdx-dash button:active:not(:disabled)"
    if sel == "a":
        return ".sdx-dash a"
    if sel == "[hidden]":
        return ".sdx-dash [hidden]"
    # Rank emblems / achievement badges are the app's SVGs, not <img>.
    if sel == ".rank-item:nth-child(3) img":
        return ".sdx-dash .rank-item:nth-child(3) .sdx-rank-emblem"
    if sel == ".featured-copy h2":
        return ".sdx-dash .featured-copy h2"
    # Generic: prefix every selector in a comma list.
    parts = [p.strip() for p in sel.split(",")]
    out = []
    for p in parts:
        if p.startswith(".sdx-dash"):
            out.append(p)
        elif p.startswith("."):
            out.append(".sdx-dash " + p)
        else:
            out.append(".sdx-dash " + p)
    return ", ".join(out)


def transform_block(selector: str, block: str) -> str:
    block = rename_vars(block)
    if selector == ":root":
        block = drop_decl(block, "color-scheme")
    if selector == "body":
        # Only the background/typography carry over to the wrapper. The
        # supplied min-height:100vh is NOT carried: inside the app the
        # dashboard is one route under the global navbar/footer.
        block = drop_decl(block, "min-height")
    if ".hero-art" in selector:
        # Supplied hero.webp / hero-temple.webp crops are NOT copied;
        # eclipse-hero.jpg renders as <Image> inside .hero-art — drop
        # the url() layers, keep the gradients.
        block = re.sub(r"url\('assets/[^']+'\)[^,]*,?", "", block)
        block = re.sub(r",\s*,", ",", block).strip().rstrip(",")
    if ".event-art" in selector:
        # Supplied event.webp / event-moon.webp crops are NOT copied;
        # eclipse-event.jpg renders as <Image> inside .event-art.
        block = re.sub(r"url\('assets/[^']+'\)[^,]*,?", "", block)
        block = re.sub(r",\s*,", ",", block).strip().rstrip(",")
    if ".featured-art" in selector:
        # Supplied featured.webp crop is NOT copied; the real roster
        # portrait renders as <Image> inside .featured-art.
        block = re.sub(r"url\('assets/[^']+'\)[^,]*,?", "", block)
        block = re.sub(r",\s*,", ",", block).strip().rstrip(",")
    if ".recent:before" in selector:
        # Supplied battle-art.webp is NOT copied; the existing SVG
        # empty-state illustration renders in JSX instead.
        block = re.sub(r"url\('assets/[^']+'\)[^,]*,?", "", block)
        block = re.sub(r",\s*,", ",", block).strip().rstrip(",")
    if selector == ".stat:after":
        # Supplied stat-*.webp crops are NOT copied; gradient + lucide
        # icon watermark only (see .stat rule + JSX).
        block = re.sub(
            r"background-image\s*:[^;]+;",
            "background-image:linear-gradient(90deg,var(--sdx-dash-stat-bg) 24%,transparent 80%);",
            block,
        )
    if ".guest-banner>i" in selector:
        # The info icon renders as a lucide <svg> inside an <i> wrapper;
        # keep the colour rule for the wrapper.
        pass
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
            t = transform_selector(part, depth)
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
    # Live-pill variants the supplied demo did not need: the dashboard
    # honestly reports Live (realtime) / Updating (polling) / Local demo.
    scoped += (
        "\n.sdx-dash .live-pill.amber{background:#4a3b20;color:#ffe37c;}"
        "\n.sdx-dash .live-pill.amber>span{background:#ffcf5c;box-shadow:0 0 8px #ffcf5c;}"
        "\n.sdx-dash .live-pill.neutral{background:#241c30;color:#c4bad4;}"
        "\n.sdx-dash .live-pill.neutral>span{background:#8f7fb0;box-shadow:none;}"
        # Claim button inside a mission entry: small, full-width, gold.
        "\n.sdx-dash .claim-btn{margin-top:8px;width:100%;}"
        "\n.sdx-dash .claim-btn.claimed{opacity:.75;}"
        # The rank emblem wrapper (app SVG, not the supplied <img>).
        # (The Gold scale rule comes from the transform itself:
        # `.rank-item:nth-child(3) img` -> `.sdx-rank-emblem`.)
        "\n.sdx-dash .sdx-rank-emblem{display:block;}"
        # Supplied button:hover only covers <button>; the dashboard's
        # primary/secondary CTAs are <a> links — give them the same lift,
        # and the same sizing the supplied `button` rules give the CTAs.
        "\n.sdx-dash a.primary:hover,.sdx-dash a.secondary:hover{filter:brightness(1.17);}"
        "\n.sdx-dash a.primary:active,.sdx-dash a.secondary:active{transform:translateY(1px);}"
        "\n.sdx-dash .hero-actions a{font-size:1.12em;min-height:clamp(42px,3vw,58px);min-width:clamp(130px,10vw,190px);}"
        "\n.sdx-dash .guest-actions a{padding:7px 15px;min-height:32px;font-size:.9em;}"
        "\n.sdx-dash .event-actions a{padding:10px 13px;font-size:.85em;}"
        "\n.sdx-dash .featured-copy a{margin-top:5px;font-size:.83em;min-height:28px;padding:6px 15px;}"
        # Same link/button parity inside the supplied breakpoints.
        "\n@media(max-width:1350px){.sdx-dash .event-actions a{padding:9px;}}"
        "\n@media(max-width:1100px){.sdx-dash .guest-actions a{padding:6px 10px;}.sdx-dash .hero-actions a{min-height:38px;}}"
        "\n@media(max-width:700px){.sdx-dash .hero-actions a{flex:1;min-width:0;font-size:13px;}.sdx-dash .guest-actions a{flex:1;font-size:11px;}.sdx-dash .event-actions a{font-size:11px;}}"
        # Reduced-motion scoping: the supplied `*` rule must not leak.
        "\n"
    )
    header = (
        "/* SPYDEX DRAFTX dashboard — ported from the supplied vanilla source\n"
        " * (styles.css) and scoped under `.sdx-dash` so no rule leaks into\n"
        " * the global design system or fights the glass navbar / sakura\n"
        " * layer. Generated by scripts/transform-dashboard-css.py — do not\n"
        " * hand-edit; re-run the script after changing the supplied source.\n"
        " *\n"
        " * Intentionally NOT ported:\n"
        " *  .topbar/.brand/.sdx/nav/.account — the app's global glass\n"
        " *    Navbar (AppChrome) stays; the dashboard adds no second header.\n"
        " *  dialog/#toast — actions map to real routes/expanders instead.\n"
        " *  #demo-note — the demo marking must never appear when connected.\n"
        " *  .scenery/body:before/body:after — the global sakura layer +\n"
        " *    eclipse field glows carry the corner/ambient decoration.\n"
        " *  .reward-art — the text rewards expander stays; no image slot.\n"
        " *\n"
        " * Asset map (supplied -> SPYDEX original; supplied crops NOT copied):\n"
        " *  hero.webp / hero-temple.webp -> /images/eclipse-hero.jpg\n"
        " *    (existing cinematic hero background, <Image> in .hero-art)\n"
        " *  event.webp / event-moon.webp -> /images/eclipse-event.jpg\n"
        " *    (existing event background, <Image> in .event-art)\n"
        " *  featured.webp -> the real roster portrait via next/image\n"
        " *    (as the existing page already did)\n"
        " *  event-rewards.webp -> the existing text rewards expander\n"
        " *  stat-battles/wins/losses/rate/xp.webp -> gradient + lucide\n"
        " *    icon watermark (no images; the existing motif approach)\n"
        " *  rank-bronze/silver/gold/platinum/diamond.webp -> the existing\n"
        " *    SVG RankEmblem (kept)\n"
        " *  ach-first/explorer/strategist/champion.webp -> the existing\n"
        " *    SVG AchievementBadge (kept)\n"
        " *  battle-art.webp / battle-cards.webp -> the existing SVG\n"
        " *    empty-state illustration (kept)\n"
        " *  ambient.webp / border-left.webp / border-right.webp /\n"
        " *    corner-top.webp / corner-bottom.webp -> the existing sakura\n"
        " *    layer + eclipse field glows (no copies)\n"
        " *  logo.webp -> the app's existing logo (global navbar already\n"
        " *    carries it; no second logo on the dashboard)\n"
        " *  hero-cloth.webp / landscape.webp / featured-bottom.webp ->\n"
        " *    unreferenced by the supplied CSS/JS; not copied\n"
        " */\n"
    )
    open(OUT, "w").write(header + scoped)
    print(f"wrote {OUT} ({len(scoped)} chars)")


if __name__ == "__main__":
    main()
