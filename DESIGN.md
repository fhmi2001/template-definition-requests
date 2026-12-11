---
name: Template Definition Requests
description: Clients define SMS message templates with variables and track their approval.
colors:
  canvas: "#f4f6f5"
  canvas-2: "#f9faf9"
  surface: "#ffffff"
  ink: "#2d2d2d"
  ink-2: "#3f4542"
  muted: "#59605c"
  subtle: "#6b726e"
  line: "#e2e6e3"
  line-strong: "#cdd3cf"
  hair: "#eef0ef"
  chip: "#eceeed"
  field: "#848d88"
  field-strong: "#6b726e"
  brand-25: "#f4fbf7"
  brand-50: "#e8f5ed"
  brand-100: "#d2ecdc"
  brand-200: "#b4dfc5"
  brand-300: "#7cc79e"
  brand-400: "#35a169"
  brand-600: "#22804e"
  brand-700: "#1a6a3f"
  brand-800: "#134f2f"
  night: "#2d2d2d"
  night-2: "#3a3c3b"
  night-line: "#4a4d4b"
  night-fg: "#e4e8e5"
  night-muted: "#aab1ad"
  info-25: "#f1f6fc"
  info-50: "#e3eef9"
  info-200: "#b9d0ea"
  info-700: "#1d4f86"
  danger-50: "#fbe7e5"
  danger-200: "#efc9c5"
  danger-600: "#a8221a"
  danger-700: "#8e1c15"
  warn-50: "#fbf0dc"
  warn-600: "#a86400"
  warn-700: "#7a4700"
typography:
  display:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.35
  page:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.35
  title:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.75
  control:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.5
  id:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.5
  small:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.7
  meta:
    fontFamily: "IBM Plex Sans Arabic, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.75
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  bubble: "20px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
  4xl: "48px"
components:
  button-primary:
    backgroundColor: "{colors.brand-600}"
    textColor: "#ffffff"
    typography: "{typography.control}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.brand-700}"
  button-primary-active:
    backgroundColor: "{colors.brand-800}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.canvas-2}"
  button-outline:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.brand-700}"
    typography: "{typography.control}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "44px"
  button-outline-hover:
    backgroundColor: "{colors.brand-50}"
  button-danger:
    backgroundColor: "{colors.danger-600}"
    textColor: "#ffffff"
    typography: "{typography.control}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "44px"
  button-danger-hover:
    backgroundColor: "{colors.danger-700}"
  button-ghost:
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.xl}"
    padding: "0 20px"
    height: "44px"
  button-ghost-hover:
    backgroundColor: "{colors.canvas}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "0 14px"
    height: "48px"
  input-error:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    height: "48px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.2xl}"
    padding: "24px"
  token-chip:
    backgroundColor: "{colors.brand-50}"
    textColor: "{colors.brand-700}"
    rounded: "{rounded.md}"
    padding: "0 6px"
  message-bubble:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.bubble}"
    padding: "12px 16px"
  message-bubble-lg:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.bubble}"
    padding: "20px 24px"
---

# Design System: Template Definition Requests

<!--
  Scanned from the code on 11 Dec 2026: src/app/globals.css (@theme), src/components/button-styles.ts
  and the component library under src/components. Every value here was read out of the source or the
  compiled stylesheet; nothing was estimated.

  The qualitative sections the DESIGN.md spec asks for — a Creative North Star metaphor, the
  aesthetic-philosophy paragraphs, descriptive colour names and confirmed visual anti-references —
  are deliberately ABSENT. They cannot be extracted from code, the owner has not chosen them, and
  inventing them would put words in his mouth that later work would then be measured against.
  Add them by answering the North Star question and re-running the document pass.
-->

## Overview

A bilingual (Arabic / English, RTL / LTR) operations product in two halves that share one token set:
a **client surface** where a customer defines an SMS template and follows its approval, and an
**admin surface** where the team reviews requests and uploads them to the operator's portal.

The system is token-driven end to end. Type roles are named for their job, not their size
(`--text-page`, `--text-meta`), and colours are named for their role (`--color-ink`, `--color-line`),
so a component states intent rather than a measurement. Arabic sets the line-height floor at 1.35 for
headings so vowel marks and dots are never clipped; Latin takes slightly tighter body leading through
an `html:lang(en)` override.

**Key characteristics:**
- One accent hue (green, from the Deewan logo) over a neutral set tinted with the same logo grey.
- Flat by default: borders and tonal fills carry hierarchy, shadows appear only where something
  genuinely floats.
- Every surface works at 320px and at 200% browser text zoom; both are regression-tested by measurement.

## Colors

One accent hue over greys mixed from the logo's own `#2d2d2d`, with three status families that only
ever carry meaning.

### Primary
- **brand-400** (`#35a169`): the logo green. Fills, chart series, the admin card's accent rule.
- **brand-600** (`#22804e`): primary buttons, focus rings on light surfaces, the sender avatar.
- **brand-700** (`#1a6a3f`) and **brand-800** (`#134f2f`): hover and active, and green text on light tints.
- **brand-25 / 50 / 100 / 200 / 300**: tints for panels, chips, row hover, borders and rings.

### Neutral
- **canvas** (`#f4f6f5`) is the page, **surface** (`#ffffff`) is anything raised onto it.
- **ink** (`#2d2d2d`) → **ink-2** → **muted** → **subtle** (`#6b726e`) is the text ramp, darkest to lightest.
- **line** (`#e2e6e3`), **line-strong**, **hair** separate; **chip** (`#eceeed`) fills a neutral badge.
- **field** (`#848d88`) is the input border, chosen at 3.4:1 on white to clear WCAG 1.4.11 for a
  non-text control boundary.

### Night
A real second surface, not a dark-mode draft: the admin sidebar, the admin sign-in background, and
the auth shell's header and footer. **night** (`#2d2d2d`) is the logo grey itself, with **night-fg**
(`#e4e8e5`) on it and **brand-300** for focus rings, measured at 6.9:1 there.

### Status
- **info** (`#1d4f86`): received, in progress, neutral facts.
- **warn** (`#a86400`): needs attention, pending beyond its window.
- **danger** (`#a8221a`): rejected, failed, destructive.
Each has a `-50` tint for the badge background and a `-600/-700` step for its text.

### Named Rules

**The Never bg-white Rule.** Surfaces use `bg-surface`, never `bg-white`. There are 0 `bg-white` left
in `src`. `text-white` is different and stays: that is white as contrast on a filled button or badge.

**The Status Colour Carries Nothing Alone Rule.** No state is signalled by colour only. Every status
chip carries its own word, every chart has an `sr-only` table of its numbers, and the attention badge
shows a count.

**The Never Gray On Colour Rule.** Text on a tinted background takes a darker step of that same
family (`text-warn-700` on `bg-warn-50`), never a neutral grey.

## Typography

**Sans:** IBM Plex Sans Arabic (weights 400, 500, 600, 700), one family for both scripts.
**Mono:** IBM Plex Mono (400, 500, 600) for identifiers — sender names, request numbers, `#Var1#`
tokens — where character shape has to be unambiguous.

Neither face is preloaded. Each `@font-face` carries a `unicode-range`, and preloading would defeat
it: an English reader was downloading 110 KB of Arabic glyphs before the fix.

### Hierarchy

- **Display** (700, 2rem, 1.35): the intro panel headline, and the page title from `sm` up.
- **Page** (700, 1.75rem, 1.35): the page `h1`. One per page, and the only 700 on the admin surface.
- **Title** (600, 1.125rem, 1.5): card and section `h2`.
- **Body** (400, 1rem, 1.75 / 1.6 in English): prose, form help, message text.
- **Control** (600, 0.9375rem, 1.5): button labels.
- **Id** (500, 0.9375rem, mono): sender names, request numbers.
- **Small** (400, 0.875rem, 1.7 / 1.55 in English): field labels, table cells, summary values.
- **Meta** (400, 0.8125rem, 1.75 / 1.55 in English): hints, dates, badges, counters.

### Named Rules

**The Role Not The Pixel Rule.** A size is written as its role. `text-[13px]` is not `text-meta`:
the role carries the per-locale line-height and scales with the reader's font-size setting, while the
arbitrary value stays 13px at 200% zoom. Arbitrary sizes are allowed only where no role has that
meaning.

**The One Bold Per Page Rule.** On the admin surface, 700 belongs to the page `h1` alone; everything
below it is 600. Weight is a signal, and a signal that is always on signals nothing.

## Layout

Tailwind's 4px spacing scale. Page padding runs `px-5` on phones to `px-8` from `sm`; cards are
`p-5` or `p-6`; stacks sit at `gap-3` / `gap-4` / `gap-5`, and `gap-12` where a deliberate break
in rhythm is wanted.

Breakpoints in use are Tailwind's `sm` (640px) and `lg` (1024px). The sign-in screen is a single
column until `lg`, then `minmax(0,1fr) minmax(0,1.05fr)` with the promotional panel on the outer
side. The admin shell is a stacked nav until `lg` and a fixed sidebar above it.

### Named Rules

**The Zero-Minimum Rule.** Grid wrappers declare `grid-cols-[minmax(0,1fr)]` and cards take
`min-w-0`. Grid and flex items default to `min-width: auto`, so without it they refuse to shrink
below their content and push the whole page sideways. Arabic and English break at different widths
for the same reason, so both are measured.

**The Wrap, Don't Grid Rule.** A nav or toolbar of `flex-1` items takes `flex-wrap`, not a mobile
grid. A grid fixes its row count at every width; wrapping breaks the row only when the content
genuinely cannot fit, so the common phone width keeps its single row.

## Elevation & Depth

Flat by default. Hierarchy comes from a 1px `line` border and a tonal fill, not from lift — there
are exactly four shadows in the whole product, and each marks something that really is above the page.

**Shadow vocabulary**
- `0 1px 2px rgb(0 0 0 / 0.04)` — the message bubble, barely off the surface.
- `0 1px 0 rgb(0 0 0 / 0.08)` — the primary button's bottom edge.
- `0 16px 40px -20px rgb(0 0 0 / 0.45)` — the sticky action bar over scrolling content.
- `0 24px 48px -24px rgb(0 0 0 / 0.5)` — dialogs and the admin sign-in card.

## Shapes

A four-step radius ladder, used by role rather than by size: `rounded-2xl` (16px) for cards and
panels, `rounded-xl` (12px) for buttons and inputs, `rounded-md` (6px) for inline token chips, and
`rounded-full` for avatars, status dots and counters.

### Named Rules

**The Tail Corner Rule.** The message bubble is `rounded-[20px]` with `rounded-ss-md` — one corner
cut back to 6px on the start side. It is the product's signature shape, and it reappears on the admin
sign-in card. It mirrors automatically in Arabic because it is a logical corner, not a physical one.

## Components

**Buttons** — solid, confident, never tall for their label. Five variants (primary, secondary,
outline, danger, ghost) over one base: `inline-flex`, `rounded-xl`, `text-control`, a 150ms transition
on colour and shadow only, and `disabled:opacity-55`.
Sizes are `min-h-11` (md) and `min-h-10` (sm) — **never a fixed height**. A fixed box looks right
until the label wraps: "Send verification code" became three lines at 200% text zoom and painted
white-on-white outside a 96px box, because `overflow` is visible.

**Inputs** — 48px tall, `rounded-xl`, `border-field`, and `border-danger-600` when invalid. An input
does not wrap, so a fixed height is correct here. Every field pairs with a label, and its hint or
error is wired through `aria-describedby`; errors carry `role="alert"`.

**Cards** — `rounded-2xl border border-line bg-surface`. That shell is `CARD_SHELL`; the padding,
gap and layout stay at the call site, because they differ by surface and no single prop set covers them.

**Token chip** — `#Var1#` inside message text: `bg-brand-50`, `ring-1 ring-inset ring-brand-200`,
mono at `0.85em` so it tracks whatever size it sits in, and `dir="ltr"` so it reads correctly inside
Arabic. The LRM marks that make it render correctly are display-only and are stripped before saving.

**Message bubble (signature component)** — the product's whole idea in one element: the message as it
will arrive on a phone, with its variables highlighted. Sender avatar and name above, the bubble with
its tail corner, an optional meta line below. `size="lg"` raises it from body to title type for the
sign-in panel, where it is the proof rather than an illustration.

**Scroll table** — `TableScroll` wraps every wide table. It carries `tabIndex={0}` so a keyboard user
can reach the columns that scroll out of view.

**Focus ring** — 3px solid `brand-600` at `outline-offset: 2px` on light surfaces, `brand-300` on
night. `outline-color` is set at rest, not on `:focus-visible`, because Tailwind's colour transition
would otherwise animate the ring from `currentColor` to green over 150ms on every Tab.

## Do's and Don'ts

### Do:
- **Do** use `bg-surface` for a raised surface; there are 0 `bg-white` in `src`.
- **Do** write a type role (`text-meta`), not its pixel value (`text-[13px]`).
- **Do** give buttons `min-h-*`; check English at 200% text zoom, where labels are longest.
- **Do** put `tabIndex={0}` on any `overflow-x-auto` container with nothing focusable inside — or
  use `TableScroll`, which has it built in.
- **Do** give grid wrappers `grid-cols-[minmax(0,1fr)]` and cards `min-w-0`.
- **Do** pair every status colour with a word, and every chart with an `sr-only` table of its numbers.
- **Do** keep the promotional `<aside>` after the form in the DOM and use `lg:order-first` to place it.

### Don't:
- **Don't** give a chart `role="img"` — it names the chart and hides every number inside it.
- **Don't** size SVG text in `px`: text in a `viewBox` scales with its container, so 11px became
  3.5px on a 390px phone. Use `rem` and give the SVG a `min-w-[Npx]` floor.
- **Don't** write `animation: … infinite`. Motion that starts on its own and runs past 5s needs a way
  to stop (WCAG 2.2.2), and `prefers-reduced-motion` alone is not that mechanism.
- **Don't** use the `outline` shorthand: it resets `outline-color` to `currentColor` and undoes the
  focus-ring colour set at rest.
- **Don't** put grey text on a coloured background; take a darker step of that same family.
- **Don't** preload the fonts: it defeats the `unicode-range` on each `@font-face`.
