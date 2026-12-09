"""Transform the supplied vanilla footer footer.css into a scoped Next.js
stylesheet (src/app/room/[code]/spydex-footer.css).

The supplied CSS is already scoped under `.spydex-footer` (every rule
starts with it), so the transform only:
  1. prefixes every selector with `.sdx-footer` (same namespace pattern
     as the lobby's `.sdx-lobby` and the dashboard's `.sdx-dash`), so the
     footer theme can never leak into the global design system;
  2. rewrites `url('assets/<name>')` to `url(/images/footer/<name>)`
     (the supplied assets live in public/images/footer/).

The supplied footer is used in EXACT mode (footer.html): the reference
image renders at the site container width (max-w-7xl, same as the lobby
above) at its native aspect ratio at ALL widths — including phone
(2026-12-09, Sumit: "Phone par bhi landscape image dikhao"; at 390px
the image is ~358x201, a proper landscape strip). The HTML content is
visually hidden at all widths (1px clipped, still available to screen
readers) — the same treatment exact mode used to apply only above 900px.
The <=900px / <=560px rules only style that hidden HTML layout and are
harmless. Both variants are intentionally non-interactive — no links,
buttons, JS or navigation — and this transform changes none of that. No
rule is dropped and no declaration is altered except the asset paths and
the two mobile-image rules handled below.

Resize (2026-12-09, Sumit: "footer ko website according resize karo"):
the supplied footer rendered full-bleed across the whole viewport while
the lobby above sits in the site's centered max-w-7xl container, so it
dwarfed the lobby. An appended rule (APPENDED below) constrains the
`.sdx-footer` wrapper to the SAME container the lobby and the global
Footer use (Tailwind mx-auto max-w-7xl px-4: max-w-7xl = 80rem, px-4 =
1rem), so the footer aligns with the content above on desktop, tablet
and mobile. The exact-mode image scales down proportionally inside it
(width 100%, height auto — native 1672:941 aspect ratio kept, no crop,
no distortion) at every width, including phone.

Mobile landscape image (2026-12-09, Sumit: "Phone par bhi landscape
image dikhao"): the supplied exact mode hides the reference image at
900px and below and shows the HTML layout instead. APPENDED now carries
the visually-hidden `.sdf-content` rule UNCONDITIONALLY (it used to live
only inside `@media(min-width:901px)`, which the transform now drops),
and the transform strips the `@media(max-width:900px)` rule that set
`.sdf-reference{display:none}` — so the landscape image renders at all
widths and the HTML content stays 1px-clipped for screen readers only.

Run: python3 scripts/transform-footer-css.py
"""
import re

SRC = "/tmp/spydex-footer-src/spydex-footer/footer.css"
OUT = "src/app/room/[code]/spydex-footer.css"

ASSET_DIR = "/images/footer/"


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


def rewrite_assets(text: str) -> str:
    # url('assets/sky.webp') / url("assets/...") / url(assets/...) ->
    # url(/images/footer/sky.webp)
    return re.sub(
        r"url\(\s*['\"]?assets/([^)'\"]+)['\"]?\s*\)",
        rf"url({ASSET_DIR}\1)",
        text,
    )


def scope_selector(sel: str) -> str:
    parts = [p.strip() for p in sel.split(",")]
    out = []
    for p in parts:
        if p.startswith(".sdx-footer"):
            out.append(p)
        else:
            out.append(".sdx-footer " + p)
    return ", ".join(out)


def transform(css: str) -> str:
    out = []
    for selector, block in split_rules(css):
        selector = selector.strip()
        if not selector:
            continue
        if selector.startswith("@media"):
            norm = selector.replace(" ", "")
            if "min-width:901px" in norm:
                # Exact mode used to hide the HTML content only above
                # 900px. Sumit (2026-12-09, "Phone par bhi landscape
                # image dikhao") wants the reference image visible at
                # ALL widths — the visually-hidden content rule is
                # re-added unconditionally in APPENDED instead.
                continue
            inner = transform(block)
            if "max-width:900px" in norm:
                # Drop the rule that hides the reference image on small
                # screens — the image stays visible on phone too. The
                # remaining rules only style the (now hidden) HTML
                # layout, so they are harmless dead code.
                inner = re.sub(
                    r"\.sdx-footer \.spydex-footer\.sdf-exact \.sdf-reference\{display:none\}",
                    "",
                    inner,
                )
            if inner.strip():
                out.append(f"{selector}{{{inner}}}")
            continue
        if selector.startswith("@"):
            out.append(f"{selector}{{{rewrite_assets(block)}}}")
            continue
        new_sel = scope_selector(selector)
        new_block = rewrite_assets(block)
        if not new_block.strip():
            continue
        out.append(f"{new_sel}{{{new_block}}}")
    return "\n".join(out)


# Resize (2026-12-09): appended after the ported rules — constrains the
# `.sdx-footer` wrapper to the website's content container (see the module
# docstring). The exact-mode image and the mobile HTML layout both scale
# inside it.
APPENDED = """
/* --- Site-width resize (2026-12-09, Sumit: "footer ko website
 * according resize karo") — the footer matches the lobby container
 * above and the global Footer: Tailwind mx-auto max-w-7xl px-4
 * (max-w-7xl = 80rem, px-4 = 1rem). The exact-mode image scales down
 * proportionally inside it (width 100%, height auto — native 1672:941
 * aspect ratio kept, no crop, no distortion); the mobile HTML layout
 * sits inside the same container with matching padding. --- */
.sdx-footer{box-sizing:border-box;max-width:80rem;margin-left:auto;margin-right:auto;padding-left:1rem;padding-right:1rem}

/* --- Landscape image at all widths (2026-12-09, Sumit: "Phone par
 * bhi landscape image dikhao") — the exact-mode reference image
 * renders at every width, including phone (390px -> ~358x201, native
 * 1672:941 kept). The HTML content is visually hidden at ALL widths
 * (1px clipped, still available to screen readers) — the same
 * treatment exact mode used to apply only above 900px. --- */
.sdx-footer .spydex-footer.sdf-exact .sdf-content{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0}
"""

HEADER = (
    "/* Battle Room Lobby footer — ported from the supplied vanilla\n"
    " * source (footer.css, exact mode: footer.html) and scoped under\n"
    " * `.sdx-footer` so no rule leaks into the global design system.\n"
    " * Generated by scripts/transform-footer-css.py — do not hand-edit;\n"
    " * re-run the script after changing the supplied source.\n"
    " *\n"
    " * Exact mode: the reference image renders at the site container\n"
    " * width (max-w-7xl, same as the lobby above) at its native aspect\n"
    " * ratio at ALL widths — including phone (2026-12-09, Sumit:\n"
    " * \"Phone par bhi landscape image dikhao\"; at 390px the image is\n"
    " * ~358x201, a proper landscape strip). The HTML content is\n"
    " * visually hidden at all widths (1px clipped, still available to\n"
    " * screen readers); the <=900px / <=560px rules only style that\n"
    " * hidden HTML layout and are harmless.\n"
    " *\n"
    " * Resize (2026-12-09): the footer is constrained to the website's\n"
    " * max-w-7xl content container (appended rule at the end of this\n"
    " * file) instead of rendering full-bleed across the viewport.\n"
    " *\n"
    " * Asset map (supplied -> public/):\n"
    " *  footer-reference.png -> /images/footer/footer-reference.png\n"
    " *  brand.webp / sky.webp / landscape.webp / play-art.webp /\n"
    " *  learn-art.webp / social-art.webp -> /images/footer/<same>\n"
    " *  (the supplied footer's own artwork, used exactly as its README\n"
    " *  directs — unlike the lobby/dashboard sources, this README\n"
    " *  carries no 'verify rights' warning and calls the reference\n"
    " *  'the original generated artwork'; the image does contain\n"
    " *  Naruto-derived symbols — Konoha spiral, Akatsuki cloud cloak —\n"
    " *  and a baked-in fan-made disclaimer, flagged to Sumit.)\n"
    " *\n"
    " * The footer is intentionally non-interactive: no links, buttons,\n"
    " * JS or navigation. Play, Learn, social icons and email are\n"
    " * display-only. Only the Play and Learn sections are kept (the\n"
    " * supplied footer already has no Account section).\n"
    " */\n"
)


def main():
    css = strip_comments(open(SRC).read())
    scoped = transform(css)
    # Safety: the footer must stay in normal document flow — it appears
    # only when the user scrolls to the end of the room page. Fail loudly
    # if the supplied source ever gains a fixed/sticky rule.
    assert "position:fixed" not in scoped.replace(" ", ""), "footer CSS must not use position:fixed"
    assert "position:sticky" not in scoped.replace(" ", ""), "footer CSS must not use position:sticky"
    assert "url(assets/" not in scoped, "asset URLs were not all rewritten"
    out = HEADER + scoped + APPENDED
    assert "max-width:80rem" in out, "site-width resize rule missing"
    # Mobile landscape image (2026-12-09): the reference image must
    # never be display:none, and the HTML content must be visually
    # hidden at ALL widths (not only above 900px).
    flat = out.replace(" ", "")
    assert ".sdf-reference{display:none}" not in flat, "reference image must stay visible at all widths"
    assert ".sdf-content{position:absolute!important" in flat, "unconditional visually-hidden content rule missing"
    assert "position:fixed" not in out.replace(" ", ""), "footer CSS must not use position:fixed"
    open(OUT, "w").write(out)
    print(f"wrote {OUT} ({len(out)} chars)")


if __name__ == "__main__":
    main()
