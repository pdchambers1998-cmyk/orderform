# MANIFEST — the OrderForm signature design system

## The story

Every group buy runs on a manifest: what's in the crate, how many, when it
ships, who signed for it. Manifest is the design language of the loading dock
printed like a poster and organized like a card binder.

Products are **manifest cards**. Progress is a **load bar**. A sale is a
**rubber stamp**. Nothing is decorated for decoration's sake: every visual
element does the job a piece of dock paperwork does. If a buyer has ever
signed for a delivery, they already know how to read a Manifest page.

The voice is plain-spoken dock talk: short, warm, no hype. We say what is in
the crate and when it leaves. We do not say "act fast" — the LAST CALL stamp
says it for us, and only when it is true.

## Palette

| Token      | Hex       | Job                                                        |
| ---------- | --------- | ---------------------------------------------------------- |
| Ink        | `#12263A` | Deep dock navy. Text, 2px borders, hard shadows, bar track |
| Paper      | `#FFF6E8` | Warm cream. Page background and card surface               |
| Safety     | `#E85D1F` | Safety orange. Primary action (buttons, price accent)      |
| Stamp Gold | `#C9932B` | Sale stamps, the rule under the title, poster numerals     |
| Signal     | `#2E9E5B` | Signal green. In stock, minimum met, load-bar fill         |
| Sky Wash   | `#DCEFFF` | Card art panel (behind product photos / placeholder art)   |
| Last Call  | `#C22F2F` | Danger red. LAST CALL stamp only                           |

Rules: Ink is never replaced by pure black. Paper is never replaced by pure
white on a Manifest surface. Safety is for actions and prices, never for
body text. Last Call red appears only as a stamp.

## Typography

- **Display: Fraunces** (bold serif, poster feel). Form/store titles, the
  landing headline, card names on marketing surfaces. Loaded via
  `next/font/google` in `app/layout.tsx` as `--font-fraunces`, exposed as
  the Tailwind `font-display` utility.
- **Body/UI: Nunito** (rounded friendly sans). Everything else. Loaded as
  `--font-nunito`, exposed as `font-body`, and registered in
  `FONT_STACKS.manifest` so a Manifest page sets it as the base font.

Titles always sit on a **gold rule**: a 3px Stamp Gold bar, ~96px wide,
under the Fraunces title.

## Voice

Plain-spoken dock talk. Short sentences. Warm, not cute. No hype words
("amazing", "incredible", "don't miss out"), no fake urgency, no exclamation
marks in product UI.

Say this:
- "Minimum's met. This crate can ship."
- "7 more to load before this crate can ship."
- "Left 7" / "24 on the dock" / "None left on the dock."
- "No payment is taken here. The seller will contact you to arrange it."
- "Priced in the open." / "Counted twice." / "Yours, not ours."

Not this:
- "Hurry, almost gone!!" (the LAST CALL stamp says it, once, when true)
- "Only 7 available!!!" (a load bar says it better)
- Anything with the word "synergy".

## Components

### Manifest card
The product card, treated like a line item on a paper manifest.
- Surface: Paper `#FFF6E8`; border: 2px solid Ink; radius 12px;
  shadow: hard offset `4px 4px 0 Ink` (never blurred).
- Art panel: Sky Wash `#DCEFFF` behind the product photo or placeholder,
  framed in Ink on list cards.
- A **dashed tear-line** (2px dashed Ink at 35%) separates the body from the
  footer row (price/stock/action), like the perforated edge of the form.
- The seller's product label chip keeps its existing pill shape.

### Stamps
Rubber-stamp badges (`.mf-stamp`), rotated, 2.5px ring, caps, letter-spaced,
on a translucent Paper backing. They sit at the card's top-right corner.
- **SALE** — Stamp Gold, rotated -8°. Shown when a sale price is active.
- **OUT** — Ink, rotated -8°. Shown when stock is 0. Replaces the
  "Sold out" text.
- **LAST CALL** — Last Call red, rotated +5°. Shown when tracked stock is
  1–5. Can sit under a SALE stamp; OUT replaces both.

### Load bar
Progress as freight loading. Track: solid Ink, pill-shaped, 14px tall.
Fill: Signal green. Label above in 11px extrabold caps:
- MOQ (group-buy forms): `LOAD 24 / 100`, plus `LOADED ✓` in Signal when the
  minimum is met.
- Stock (both modes): shown only when stock is tracked and 25 or fewer,
  labeled `LEFT n`, fill = n / 25. Stock above 25 reads as plain text
  ("24 on the dock" style: "n on the dock").

### Countdown tile
Sales keep their existing countdown text ("Sale ends in 2d 4h"), set in
Last Call red, medium weight, directly under the price. On Manifest cards it
sits inside the card body, never as a banner. (The SALE stamp carries the
visual weight; the countdown is just the paperwork.)

### Ticker
A full-width Ink band with Paper caps text scrolling in a loop
(`.mf-marquee-track`, 28s, respects `prefers-reduced-motion`). Landing page
only. Lines are dock talk separated by gold bullets:
"WHAT'S IN THE CRATE • HOW MANY • WHEN IT SHIPS • WHO SIGNED FOR IT • …"

### Buttons
Pill shape, 2px Ink border, hard shadow `3px 3px 0 Ink` (`.mf-btn`).
Hover: shifts 1px toward the shadow, shadow shrinks to 2px. Active: shifts
the full 3px, shadow gone — the button physically presses. Primary buttons
fill with Safety; secondary buttons fill with Paper and Ink text. Chips
(variant pickers, category filters) use the lighter `.mf-chip`: same border,
shadow only when selected.

### Inputs
Paper fill, 2px Ink border, 12px radius. Search is a full pill with the
same border. Focus states keep the browser/Tailwind default ring; never
remove the border to "clean up" a field.

## How it is wired

- The theme preset **"Manifest (signature)"** lives in `lib/themes.ts`
  (`THEME_PRESETS`), carrying the palette above, `font: "manifest"`, and
  **`signature: "manifest"`** on the theme object (`FormTheme.signature` in
  `lib/types.ts`).
- Public pages check `isManifestTheme(theme)` (signature flag, with the
  preset id as a fallback) and swap in the treatments: `MANIFEST_CARD_STYLE`
  for card chrome, `ProductStamps`, `LoadBar`, and `ManifestTitle` from
  `components/Manifest.tsx`, plus `.mf-btn` / `.mf-chip` / `.mf-tear` /
  `.mf-stamp` classes from `app/globals.css`.
- Presentation only: pricing, cart, checkout, and submission behavior are
  identical under every theme, and non-Manifest themes render exactly as
  before.

## Do / Don't

- Do keep every number on the card honest: stamps and load bars render from
  real stock and sale state, never as decoration.
- Do keep shadows hard and offsets exact (4px cards, 3px buttons).
- Don't blur a shadow, round a stamp, or gradient the Paper.
- Don't use Safety orange for text paragraphs or Last Call red for anything
  but the LAST CALL stamp and countdown text.
- Don't invent new stamps. SALE, OUT, and LAST CALL are the whole set.
- Don't copy any other shop's characters, names, or artwork. Manifest's
  world is the dock: crates, stamps, load bars, and signatures.
