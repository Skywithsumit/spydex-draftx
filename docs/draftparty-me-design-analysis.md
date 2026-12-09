---
version: alpha
name: draftparty-me-design-analysis
description: "A near-black product-focused canvas built around #3f5a44 (Muted Green), #f5f0e3 text (Pale Amber), and Pale Red (#f2a0bc) as the single chromatic accent. Display type is Big Shoulders Display with a measured tracking scale. Surfaces step #3f5a44 → #3c4043 → #446048 with #58765a hairlines. Hero rhythm is typographic — headline, subhead, and a scarce CTA — not a stock photo collage. Sampled from draftparty.me/."
colors:
  primary: #f2a0bc
  on-primary: #ffffff
  primary-hover: #f4afc7
  primary-focus: #e49ab2
  ink: #f5f0e3
  ink-muted: #f5f0e3
  ink-subtle: #edf0f3
  ink-tertiary: #d6ddce
  canvas: #3f5a44
  surface-1: #3c4043
  surface-2: #446048
  surface-3: #58765a
  hairline: #58765a
  hairline-strong: #000000
  inverse-canvas: #ffffff
  inverse-ink: #121212
typography:
  display-xl:
    fontFamily: "Big Shoulders Display"
    fontSize: 80px
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: -2.8px
  display-lg:
    fontFamily: "Big Shoulders Display"
    fontSize: 56px
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: -2px
  display-md:
    fontFamily: "Big Shoulders Display"
    fontSize: 40px
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: -1.4px
  headline:
    fontFamily: "Big Shoulders Display"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0px
  card-title:
    fontFamily: "Mona Sans Variable"
    fontSize: 20px
    fontWeight: 400
    lineHeight: 1.63
    letterSpacing: 0px
  subhead:
    fontFamily: "Mona Sans Variable"
    fontSize: 20px
    fontWeight: 400
    lineHeight: 1.63
    letterSpacing: 0px
  body-lg:
    fontFamily: "Mona Sans Variable"
    fontSize: 20px
    fontWeight: 400
    lineHeight: 1.63
    letterSpacing: 0px
  body:
    fontFamily: "Big Shoulders Display"
    fontSize: 18px
    fontWeight: 900
    lineHeight: 1.56
    letterSpacing: 0px
  body-sm:
    fontFamily: "Mona Sans Variable"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  caption:
    fontFamily: "Mona Sans Variable"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.43
    letterSpacing: 0px
  button:
    fontFamily: "Mona Sans Variable"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0px
  eyebrow:
    fontFamily: "Mona Sans Variable"
    fontSize: 15px
    fontWeight: 700
    lineHeight: 1.5
    letterSpacing: 0px
  mono:
    fontFamily: ui-monospace
    fontSize: 15px
    fontWeight: 700
    lineHeight: 1.5
    letterSpacing: 0px
rounded:
  full: 9999px
  lg: 12px
  md: 8px
  pill: 9999px
  sm: 8px
  xl: 17px
  xs: 8px
  xxl: 17px
spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 28px
  xxl: 48px
  section: 64px
components:
  button-primary:
    backgroundColor: #f2a0bc
    borderWidth: 0
    padding: "20px 44px"
    rounded: "{rounded.md}"
    textColor: #2b1d22
    typography: "{typography.button}"
  button-primary-hover:
    backgroundColor: #f4afc7
    rounded: "{rounded.md}"
    textColor: #ffffff
    typography: "{typography.button}"
  button-primary-pressed:
    backgroundColor: #e49ab2
    rounded: "{rounded.md}"
    textColor: #ffffff
    typography: "{typography.button}"
  button-secondary:
    backgroundColor: #47644b
    padding: "16px 16px"
    rounded: "{rounded.md}"
    textColor: #f5f0e3
    typography: "{typography.button}"
  button-tertiary:
    backgroundColor: #3f5a44
    padding: "0px 0px"
    rounded: "{rounded.md}"
    textColor: #201605
    typography: "{typography.button}"
  feature-card:
    backgroundColor: #3f5a44
    padding: "0px 0px"
    rounded: "{rounded.lg}"
    textColor: #f5f0e3
    typography: "{typography.body}"
  footer:
    backgroundColor: #3f5a44
    padding: "0px 0px"
    rounded: "{rounded.xs}"
    textColor: #b8c3b1
    typography: "{typography.caption}"
  text-input:
    backgroundColor: #506e53
    padding: "0px 16px"
    rounded: "{rounded.md}"
    textColor: #f5f0e3
    typography: "{typography.body}"
  text-input-focused:
    backgroundColor: #506e53
    padding: "0px 16px"
    rounded: "{rounded.md}"
    textColor: #f5f0e3
    typography: "{typography.body}"
  top-nav:
    backgroundColor: #3f5a44
    height: 56px
    rounded: "{rounded.xs}"
    textColor: #f5f0e3
    typography: "{typography.body-sm}"
---

## Overview

A near-black product-focused canvas built around #3f5a44 (Muted Green), #f5f0e3 text (Pale Amber), and Pale Red (#f2a0bc) as the single chromatic accent. Display type is Big Shoulders Display with a measured tracking scale. Surfaces step #3f5a44 → #3c4043 → #446048 with #58765a hairlines. Hero rhythm is typographic — headline, subhead, and a scarce CTA — not a stock photo collage. Sampled from draftparty.me/.

The atmosphere is **product-balanced**, **artsy and irregular**, with **cinematic choreography**. Canvas luminance reads as a dark system. Display (Big Shoulders Display) and body (Mona Sans Variable) are distinct cuts of the same system.

**Key Characteristics:**
- **Dark-canvas system** — {colors.canvas} is #3f5a44 (Muted Green).
- **Pale Red accent** ({colors.primary} #f2a0bc) — scarce: CTA, focus, link emphasis.
- Surface ladder: canvas → surface-1 → surface-2 → surface-3.
- Display tracking at the top of the scale is -2.8px.
- Cards use {rounded.lg} with 1px {colors.hairline} unless a sampled shadow is present.
- Gradients were observed (5 samples) — keep them rare.
- 72 images on the page; photography is part of the rhythm.

## Colors

> Source page: https://draftparty.me/

### Brand & Accent
- **Pale Red** ({colors.primary}): Signature accent — primary CTA, focus, link emphasis.
- **Pale Red Hover** ({colors.primary-hover}): #f4afc7 — derived hover of the primary CTA.
- **Pale Red Focus** ({colors.primary-focus}): #e49ab2 — focus-ring tint.

### Surface
- **Canvas** ({colors.canvas}): Page background — #3f5a44.
- **Surface 1** ({colors.surface-1}): Cards, panels, lifted tiles — #3c4043.
- **Surface 2** ({colors.surface-2}): Featured / hover lift — #446048.
- **Surface 3** ({colors.surface-3}): Nested chrome — #58765a.
- **Hairline** ({colors.hairline}): 1px borders — #58765a.
- **Hairline Strong** ({colors.hairline-strong}): Stronger edges — #000000.
- **Inverse Canvas** ({colors.inverse-canvas}): #ffffff.

### Text
- **Ink** ({colors.ink}): Headlines and emphasized body — #f5f0e3.
- **Ink Muted** ({colors.ink-muted}): Secondary type — #f5f0e3.
- **Ink Subtle** ({colors.ink-subtle}): Tertiary type — #edf0f3.
- **Ink Tertiary** ({colors.ink-tertiary}): Disabled, footnotes — #d6ddce.

## Typography

### Font Family

- **Big Shoulders Display** — display stack: `"Big Shoulders Display", "Mona Sans Variable", sans-serif`. Carries display-xl through subhead.
- **Mona Sans Variable** — body stack: `"Mona Sans Variable", ui-sans-serif, system-ui, sans-serif`. Carries body sizes, buttons, captions.
- **ui-monospace** — mono stack: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`. Code, IDs, numeric metadata.

Google Fonts linked on this page: Archivo, Arimo, Bitter, EB Garamond, Lato, Libre Baskervill, Libre Franklin, Lora, Google Sans, Material Icons, Google Symbols, Merriweather, Montserrat, Mukta, Muli, Nunito, Open Sans, Open Sans Condensed, Oswald, Playfair Display, Poppins, Raleway, Roboto, Roboto Condensed, Roboto Slab, Slabo 27px, Source Sans Pro, Ubuntu, Volkhov.

### Hierarchy

| Token | Size | Weight | Line Height | Letter Spacing | Use |
|---|---|---|---|---|---|
| `{typography.display-xl}` | 80px | 600 | 1.08 | -2.8px | Largest hero headline |
| `{typography.display-lg}` | 56px | 600 | 1.08 | -2px | Section opener headlines |
| `{typography.display-md}` | 40px | 600 | 1.08 | -1.4px | Sub-section headlines |
| `{typography.headline}` | 28px | 600 | 1.2 | 0px | Block titles, CTA headings |
| `{typography.card-title}` | 20px | 400 | 1.63 | 0px | Card titles |
| `{typography.subhead}` | 20px | 400 | 1.63 | 0px | Lead body, intro paragraphs |
| `{typography.body-lg}` | 20px | 400 | 1.63 | 0px | Hero subhead, lead paragraphs |
| `{typography.body}` | 18px | 900 | 1.56 | 0px | Default body |
| `{typography.body-sm}` | 16px | 400 | 1.5 | 0px | Card body, compact UI |
| `{typography.caption}` | 14px | 600 | 1.43 | 0px | Captions, meta, legal |
| `{typography.button}` | 16px | 400 | 1.5 | 0px | Button labels |
| `{typography.eyebrow}` | 15px | 700 | 1.5 | 0px | Section eyebrows |
| `{typography.mono}` | 15px | 700 | 1.5 | 0px | Code, IDs, numeric metadata |

### Principles

- Keep the sampled display tracking; do not flatten all headlines to 0.
- One voice from display to body unless two families were actually sampled.
- Mono is reserved for code and metadata — not marketing headlines.

## Layout

### Spacing System

- **Base unit**: 4px.
- **Tokens**: {spacing.xxs} 4px · {spacing.xs} 8px · {spacing.sm} 12px · {spacing.md} 16px · {spacing.lg} 24px · {spacing.xl} 28px · {spacing.xxl} 48px · {spacing.section} 64px.
- Card interior padding follows {spacing.lg} unless a component specifies otherwise.

### Grid & Container

- Max content width sits around **1425px**.
- Observed grid: **2-up**, gap 16px.

### Whitespace Philosophy

The dark canvas IS the whitespace. Sections separate by surface lift, not by fields of white.

### Page Anatomy (observed)

- Sticky/fixed top nav, ~56px, background #3f5a44.
- Hero is left-aligned, ~426px tall, headline at 132px / weight 900, typography-led.
- Dominant grid is 2-up with 16px gap.
- Content max-width sits around 1425px.
- About 5 major sections before the footer.
- Footer on #3f5a44 with caption type.

## Elevation & Depth

| Level | Treatment | Use |
|---|---|---|
| 0 (flat) | none | Body type, hero text, default canvas |
| 1 (surface lift) | rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, oklab(0.208301 0.00599752 0.0331157 | Default cards and panels |
| 2 (raised) | rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(87, 117, 87) 0px 0px 0px 1px, rgba(0, 0, 0, 0) 0px 0px | Hover cards, popovers, featured tiles |
| focus (focus ring) | 0 0 0 2px #e49ab280 | Focused inputs and buttons |

Depth is carried mostly by the surface ladder and hairlines. Drop shadows should stay scarce.

## Shapes

### Border Radius Scale

| Token | Value | Use |
|---|---|---|
| {rounded.xs} | 8px | Chips, tight chrome |
| {rounded.sm} | 8px | Inline tags |
| {rounded.md} | 8px | Buttons, inputs |
| {rounded.lg} | 12px | Cards, panels |
| {rounded.xl} | 17px | Media frames |
| {rounded.xxl} | 17px | Oversized banners |
| {rounded.pill} | 9999px | Pills, selected tabs |
| {rounded.full} | 9999px | Avatars |

## Components

### Buttons

**`button-primary`** — Primary CTA.
- Background #f2a0bc, text #2b1d22, type {typography.button}, padding 20px 44px, rounded {rounded.md}.
- Hover lives in `button-primary-hover` (#f4afc7).
- Pressed/focus lives in `button-primary-pressed` (#e49ab2).

**`button-secondary`** — Secondary action.
- Background #47644b, text #f5f0e3, padding 16px 16px.

**`button-tertiary`** — Quiet text/ghost action.
- Background #3f5a44, text #201605.

### Cards

**`feature-card`** — Default lifted tile.
- Background #3f5a44, text #f5f0e3, type {typography.body}, rounded {rounded.lg}, padding 0px 0px.

### Inputs

**`text-input`** — Form field.
- Background #506e53, text #f5f0e3, rounded {rounded.md}, padding 0px 16px.
- Focus ring: 2px #e49ab2 at ~50% opacity.

### Navigation

**`top-nav`** — Site chrome.
- Background #3f5a44, text #f5f0e3, type {typography.body-sm}, height 56px.

### Footer

**`footer`**
- Background #3f5a44, text #b8c3b1, type {typography.caption}, padding 0px 0px.

## Do's and Don'ts

### Do

- Reserve {colors.canvas} (#3f5a44) as the system's anchor surface.
- Use {colors.primary} (#f2a0bc) Pale Red only for brand marks, primary CTAs, focus rings, and link emphasis.
- Use the surface ladder (#3f5a44 → #3c4043 → #446048) for hierarchy before introducing extra shadows.
- Keep display tracking close to the sampled values — especially -2.8px at 80px.
- Compose primary CTAs with {rounded.md} corners and the sampled button padding.

### Don't

- Don't invert the marketing canvas to light mode unless the product explicitly asks for it.
- Don't use #f2a0bc as a full-section fill or card background.
- Don't introduce a second chromatic accent for decoration.
- Don't pill-round every control — reserve pills for the sampled toggle/chip cases.
- Don't copy the original brand name, logo, product screenshots, or marketing copy. Recreate the visual language, not the product.
- Don't invent extra gradients, glassmorphism, or neon glow if they were not sampled.

## Responsive Behavior

### Breakpoints

| Name | Width | Key Changes |
|---|---|---|
| Desktop-XL | 1440px | Default desktop layout |
| Desktop | 1280px | Maintain sampled grid |
| Tablet | 1024px | Multi-column grids drop one column |
| Mobile-Lg | 768px | Single column; nav collapses |
| Mobile | 480px | Display-xl scales toward display-md |

### Touch Targets

- Interactive controls should hold ≥40px tap height; ≥44px on small viewports.
- Sampled primary button padding is 20px 44px.

### Collapsing Strategy

- **Top nav**: links collapse below 768px.
- **Card grids**: 2-up → 2-up at 1024px → 1-up below 768px.
- **Display type**: scale with `clamp()` toward 28px on mobile.

## Motion & Interaction

- Typical transition ~451ms, easing `cubic-bezier(0.4`.
- Animate `transform` and `opacity` only.
- Looping/CSS animations were present — keep micro-motion scarce and purposeful.

## Iteration Guide

1. Focus on ONE component at a time and reference it by its `components:` token name.
2. When introducing a section, decide first which surface it lives on.
3. Default body to {typography.body}.
4. Treat Pale Red as scarce: brand, primary CTA, focus, link emphasis.
5. Recreate the visual language. Invent new content. Do not clone the original product.

## Known Gaps

- Tokens are extracted from **the current page only**. Other routes (pricing, blog, app shell) are not merged.
- Hover, focus, and active styles are partly derived rather than observed via real interaction.
- Cross-origin stylesheets cannot be parsed; computed style is the source of truth.
- Do not treat sampled headline copy as content to reuse. It is only a size/rhythm clue.
- Some stylesheets are cross-origin; values come from computed style, not source CSS.

## Capture Notes

- Source: https://draftparty.me/
- Captured: 2026-12-09T17:12:17.550Z
- Viewport: 1440×731
- Sampled elements: 180 (buttons 17, cards 45, inputs 1)
- Tool: Replica.md MVP — computed-style capture, no remote model.

---

*Received from Sumit 2026-12-09 22:44 IST as a pasted design-token spec. No instruction attached yet — scope (full-site retheme vs a page/section vs reference-only) to be confirmed with Sumit before applying. draftparty.me is a concept reference only: recreate the visual language, do not copy its brand, logo, screenshots, or marketing copy.*
