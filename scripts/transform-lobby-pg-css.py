"""Transform the supplied pink/green BattleLobby CSS into a scoped Next.js
stylesheet (src/app/room/[code]/spydex-lobby-pg.css).

Every selector is prefixed with `.sdx-lobby-pg` so nothing leaks into
the global design system. The supplied fonts are swapped to the site's
retheme type (Mona Sans Variable body, Big Shoulders Display for the
hero title / panel headings / START button); the supplied landscape
crop is replaced with SPYDEX's original mountains SVG.

Run: python3 scripts/transform-lobby-pg-css.py
"""
import re

SRC = "docs/references/lobby-redesign/spydex-battle-lobby/battle-lobby.css"
OUT = "src/app/room/[code]/spydex-lobby-pg.css"
SCOPE = ".sdx-lobby-pg"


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


def scope_selector(sel: str) -> str | None:
    """Return the scoped selector, or None to drop the rule entirely."""
    sel = sel.strip()
    if not sel:
        return None
    if sel == ".sd-lobby":
        return SCOPE
    if sel.startswith(".sd-lobby::") or sel.startswith(".sd-lobby:"):
        return SCOPE + sel[len(".sd-lobby"):]
    if sel.startswith(".sd-lobby "):
        return SCOPE + sel[len(".sd-lobby"):]
    if sel.startswith(".sd-lobby"):
        return SCOPE + sel[len(".sd-lobby"):]
    if sel.startswith(".sd-"):
        return f"{SCOPE} {sel}"
    # Bare element selectors (none expected in the supplied file, but
    # scope them defensively rather than leaking globally).
    return f"{SCOPE} {sel}"


def transform_block(selector: str, block: str) -> str:
    # Fonts: the supplied Inter stack -> the site's retheme type.
    block = block.replace(
        "font-family:Inter,Arial,sans-serif",
        'font-family:"Mona Sans Variable",ui-sans-serif,system-ui,sans-serif',
    )
    # Display type for the hero title, panel headings and START button.
    if selector in (".sd-hero h1", ".sd-panel h2", ".sd-start"):
        if "font-family" not in block:
            block = block.rstrip()
            if block and not block.endswith(";"):
                block += ";"
            block += 'font-family:var(--font-big-shoulders),"Mona Sans Variable",sans-serif;'
    # Big Shoulders tops out at 900 (variable font 100-900).
    block = block.replace("font-weight:950", "font-weight:900")
    if selector == ".sd-lobby::after":
        # Supplied landscape crop is NOT copied; SPYDEX's original
        # mountains + pagoda silhouette fills the bottom band.
        block = block.replace(
            "var(--sd-landscape)", "url(/images/lobby-mountains.svg)"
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
        new_sels = []
        for part in selector.split(","):
            t = scope_selector(part)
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


# Appended rules (not in the supplied file): the header brand slot, the
# auction-balance note, the Add-AI-opponent button, the warrior <Image>
# fill, and the settings / leave-confirm modals — ported from the old
# purple spydex-lobby.css and recolored pink/green. The modal markup
# keeps the .sdx-modal* class names the room page already uses.
APPENDED = """
.sdx-lobby-pg .sd-brand{display:flex;align-items:center;min-width:0}
.sdx-lobby-pg .sd-brand span.relative{width:clamp(42px,10vw,60px)!important;height:clamp(42px,10vw,60px)!important}
.sdx-lobby-pg .sd-brand img{width:100%!important;height:100%!important}
.sdx-lobby-pg .sd-note{font-size:clamp(11px,3vw,16px);color:#ffdc73;text-align:center;margin:0;display:flex;align-items:center;justify-content:center;gap:6px}
.sdx-lobby-pg .sd-addbot{border-radius:10px;padding:8px 12px;font-size:13px;font-weight:800}
.sdx-lobby-pg .sd-warrior img{width:100%;height:100%;object-fit:cover;object-position:top}
.sdx-lobby-pg .sd-avatar{width:clamp(44px,13vw,90px)!important;height:clamp(44px,13vw,90px)!important}
.sdx-lobby-pg .sd-avatar-fallback{font-size:26px!important}
.sdx-lobby-pg .sd-sakura,.sdx-lobby-pg .sd-torii,.sdx-lobby-pg .sd-panel-sakura{height:auto}
.sdx-lobby-pg .sd-panel .sd-addbot{align-self:flex-start}
.sdx-lobby-pg .icon-button,.sdx-lobby-pg .button{display:inline-flex;align-items:center;justify-content:center;gap:.55em;border:1.5px solid #48f6a3;background:linear-gradient(180deg,#0b3529,#061611 65%,#0b392b);box-shadow:inset 0 0 13px #2bff8b33,0 0 9px #32ffa129;border-radius:12px;font-weight:700;white-space:nowrap;transition:filter .2s,box-shadow .2s,transform .2s;min-height:44px;padding:9px 13px}
.sdx-lobby-pg .icon-button:hover,.sdx-lobby-pg .button:hover{filter:brightness(1.2)}
.sdx-lobby-pg .icon-button{width:44px;height:44px;padding:0;border-radius:12px}
.sdx-lobby-pg .sdx-modal{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:70;margin:0;background:linear-gradient(150deg,#07231b,#04120f);color:#fff8fb;width:min(94vw,460px);border:1.5px solid #ff91bd;border-radius:18px;padding:22px;box-shadow:0 0 45px #ff4a9b55}
.sdx-lobby-pg .sdx-modal-overlay{position:fixed;inset:0;z-index:60;background:#04120ebd;backdrop-filter:blur(5px)}
.sdx-lobby-pg .sdx-modal-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:16px}
.sdx-lobby-pg .sdx-modal-head h2{font-size:21px;margin:0}
.sdx-lobby-pg .sdx-modal-head .icon-button{width:38px;height:36px;font-size:17px;border-radius:9px}
.sdx-lobby-pg .sdx-modal-body{display:grid;gap:14px;color:#eee5eb;font-size:15px;line-height:1.5}
.sdx-lobby-pg .sdx-modal-body .button{width:100%;min-height:42px;padding:10px;border-radius:10px;font-size:14px}
.sdx-lobby-pg .sdx-modal-body input{background:#04120f;color:white;width:100%;border:1px solid #40d69a;border-radius:8px;padding:11px;font:inherit}
.sdx-lobby-pg .sdx-modal-code{font-size:28px;letter-spacing:.15em;color:#ff9fce;font-weight:800;text-align:center}
.sdx-lobby-pg .sdx-settings-list{display:grid;gap:10px;margin:0}
.sdx-lobby-pg .sdx-settings-list div{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #2b6b4e;padding-bottom:8px}
.sdx-lobby-pg .sdx-settings-list dt{color:#b9e8cf}
.sdx-lobby-pg .sdx-settings-list dd{margin:0;color:#fff;text-align:right}
@media(max-width:560px){.sdx-lobby-pg .sd-brand .leading-none{display:none}.sdx-lobby-pg .sd-top{gap:8px}.sdx-lobby-pg .sd-leave{padding:7px 9px!important;font-size:11px!important;white-space:nowrap}}
"""


def main():
    css = strip_comments(open(SRC).read())
    scoped = transform(css) + APPENDED
    header = (
        "/* Battle Room Lobby — pink/green redesign, ported from the\n"
        " * supplied BattleLobby.jsx / battle-lobby.css and scoped under\n"
        " * `.sdx-lobby-pg` so no rule leaks into the global design\n"
        " * system. Generated by scripts/transform-lobby-pg-css.py — do\n"
        " * not hand-edit; re-run the script after changing the\n"
        " * supplied source.\n"
        " *\n"
        " * Asset map (supplied -> SPYDEX original):\n"
        " *  left-warrior.webp -> /characters/sasuke-rinnegan.jpg and\n"
        " *    right-warrior.webp -> /characters/naruto-kcm.jpg (roster\n"
        " *    portraits, rendered as <Image> inside .sd-warrior; the\n"
        " *    supplied crops are NOT copied)\n"
        " *  sakura.webp -> src/app/room/[code]/LobbyArt.tsx SakuraSprig\n"
        " *    (hand-drawn SVG sprig, same blossom glyph as the site's\n"
        " *    SakuraBranch art)\n"
        " *  torii.webp -> LobbyArt.tsx ToriiGate (hand-drawn SVG\n"
        " *    silhouette + pink lantern)\n"
        " *  landscape.webp -> public/images/lobby-mountains.svg\n"
        " *    (hand-drawn emerald mountain + pagoda silhouette band)\n"
        " *  logo.webp -> the app's <Logo /> component (logo-emblem.png +\n"
        " *    SPYDEX DRAFTX wordmark); the supplied wordmark is NOT copied\n"
        " *  host-avatar.webp -> <UserAvatar /> (real user photo or\n"
        " *    initials); the supplied crop is NOT copied\n"
        " *  moon -> pure CSS radial-gradient (.sd-moon), no crop\n"
        " */\n"
    )
    open(OUT, "w").write(header + scoped)
    print(f"wrote {OUT} ({len(scoped)} chars)")


if __name__ == "__main__":
    main()
