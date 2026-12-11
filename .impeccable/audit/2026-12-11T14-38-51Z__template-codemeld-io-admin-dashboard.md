---
target: "https://template.codemeld.io/admin/dashboard"
p3_count: 2
total_score: 13
max_score: 20
p0_count: 0
p1_count: 5
p2_count: 3
title: "لوحة المتابعة"
target_identity: "url:https://template.codemeld.io/admin/dashboard"
timestamp: 2026-12-11T14-38-51Z
slug: template-codemeld-io-admin-dashboard
---
# Impeccable audit — /admin/dashboard (لوحة المتابعة)

| # | Dimension | Score | Key Finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 3 | role="img" wrappers hide both charts' data from assistive tech |
| 2 | Performance | 2 | 26 queries and up to ~63k rows loaded per view, for every tab |
| 3 | Theming | 3 | bg-white used instead of the --color-surface token; no admin dark mode |
| 4 | Responsive Design | 2 | 11px SVG chart text scales to ~4.5px on a 390px viewport |
| 5 | Implementation Integrity | 3 | Coherent and product-specific; one code comment describes a table that does not exist |
| **Total** | | **13/20** | **Acceptable (significant work needed)** |

## Implementation Integrity Verdict
PASS. The dashboard expresses a coherent, product-specific system: semantic role-named tokens
(--text-meta, --color-brand-*), shared helpers (kpi, barRow, splitRow, attentionBlock, stage),
server-rendered SVG with no chart library, and Arabic documentation comments on non-obvious
decisions. Nothing here is interchangeable with an unrelated product. The bundled detector
returned 0 findings across page.tsx, globals.css and button-styles.ts, but it ran regex rules
only (no parsed page), so that is an undercount, not a clean bill of health. One integrity
defect: the comment on FlowChart claims screen readers read the data "from the accompanying
table" — no such table is rendered.

## Executive Summary
- Audit Health Score: 13/20 (Acceptable)
- Issues: P0 0 · P1 5 · P2 3 · P3 2
- Top issues:
  1. Both charts are wrapped in role="img", so their visible numbers are replaced by a short label for AT users
  2. Chart text at a fixed 11px inside a scaled viewBox becomes ~4.5px on phones
  3. loadDashboard runs 26 queries and pulls up to ~63,000 rows on every request, for all seven tabs
  4. The zero-count badge (bg-chip/text-subtle) is 4.23:1 — below WCAG AA 4.5:1
  5. Scrollable regions (team table, tab strip) cannot be scrolled by keyboard
- Next steps: /impeccable harden, then /impeccable optimize, /impeccable adapt, /impeccable polish

## Detailed Findings by Severity

### [P1] Variable-count histogram hides its own numbers from assistive tech
- Location: src/app/admin/(protected)/dashboard/page.tsx:790
- Category: Accessibility
- Impact: role="img" on the container makes AT treat the whole subtree as one image and
  substitute aria-label for its contents. The per-bucket counts and axis labels rendered as
  text inside it become unreadable; a screen-reader user hears only the section title.
- WCAG: 1.3.1 Info and Relationships, 4.1.2 Name Role Value (AA)
- Recommendation: Drop role="img" from the container and let the text children be read, or keep
  it and add a visually hidden table or an aria-label that carries the actual distribution.
- Suggested command: /impeccable harden

### [P1] Flow chart exposes no data to assistive tech
- Location: src/app/admin/(protected)/dashboard/page.tsx:75 (comment at :55)
- Category: Accessibility
- Impact: The SVG carries role="img" with aria-label of just the two series names. The per-day
  incoming/done values exist only as <title> tooltips and SVG text, which role="img" suppresses.
  The <dl> that follows holds month totals, not the series. The code comment asserts an
  accompanying table that is not rendered, so the gap reads as already solved.
- WCAG: 1.1.1 Non-text Content (A)
- Recommendation: Render a visually hidden table of the FlowPoint series beside the chart and
  point aria-describedby at it; correct the comment.
- Suggested command: /impeccable harden

### [P1] Chart text is illegible on phones
- Location: src/app/admin/(protected)/dashboard/page.tsx:79, 93, 98, 103
- Category: Responsive Design
- Impact: The SVG is viewBox 0 0 960 240 with class h-auto w-full, so everything scales with
  container width. The text-[11px] axis, value and date labels render at 11 * (390/960) ~ 4.5px
  on a 390px-wide phone inside the admin main padding — unreadable, and they do not respond to
  user font-size settings either.
- WCAG: 1.4.4 Resize Text (AA)
- Recommendation: Size SVG text in viewBox units proportional to the chart, or swap to an
  HTML/CSS bar layout below a breakpoint, or reduce the viewBox width on narrow screens.
- Suggested command: /impeccable adapt

### [P1] Every page view loads all seven tabs' data
- Location: src/server/admin-dashboard.ts:42-166; page.tsx:14 (force-dynamic), :123
- Category: Performance
- Impact: loadDashboard issues 26 parallel queries regardless of the selected tab, including
  four unbounded pulls (incomingRows take 20_000 with nested client and statusChanges, decided
  take 3_000 with nested statusChanges, aiRows take 20_000, adminChanges take 20_000) — up to
  ~63,000 rows into memory. The tab is a presentational filter applied after loading everything,
  and force-dynamic means no response is cached, so switching tabs or range repeats the whole
  cost.
- Recommendation: Split loadDashboard per tab and load only what the active tab renders; move
  the row-scanning aggregates (flow buckets, rejection reasons, method mix, variable buckets,
  team activity) into groupBy or raw SQL aggregates so the rows never leave the database.
- Suggested command: /impeccable optimize

### [P1] Zero-count badge fails AA contrast
- Location: src/app/admin/(protected)/dashboard/page.tsx:227
- Category: Accessibility
- Impact: bg-chip (#eceeed) with text-subtle (#6b726e) measures 4.23:1 at 13px bold. 13px bold
  is not large text (AA large needs 18.66px bold), so 4.5:1 applies. These are exactly the
  "nothing outstanding" counters, so the reassuring state is the hardest to read.
- WCAG: 1.4.3 Contrast Minimum (AA)
- Recommendation: Use text-ink-2 on bg-chip (8.42:1), as the idle-client badge at :680 already
  does.
- Suggested command: /impeccable harden

### [P2] Scrollable regions are unreachable by keyboard
- Location: src/app/admin/(protected)/dashboard/page.tsx:714 (team table), :336 (tab strip)
- Category: Accessibility
- Impact: The team table is min-w-[640px] inside overflow-x-auto. A keyboard-only user with no
  focusable element in the overflowed area cannot scroll to the last columns. The tab strip
  overflows on narrow screens for the same reason, though its tabs are links and therefore
  reachable by Tab.
- WCAG: 2.1.1 Keyboard (A)
- Recommendation: Give the table's scroll container tabIndex={0} with role="region" and an
  accessible name.
- Suggested command: /impeccable harden

### [P2] Attention badge pulses indefinitely with no way to stop it
- Location: src/app/globals.css:239; page.tsx:351
- Category: Accessibility
- Impact: .dash-pulse animates box-shadow on a 2.4s infinite loop next to the task list that
  needs attention. Motion that starts automatically and runs past 5 seconds alongside other
  content needs a pause/stop/hide mechanism. The prefers-reduced-motion override at :244 is
  good mitigation but is not a user-facing control.
- WCAG: 2.2.2 Pause Stop Hide (A)
- Recommendation: Run a bounded number of pulses (3-4) and then rest on the colored badge, which
  carries the meaning on its own.
- Suggested command: /impeccable animate

### [P2] Surfaces bypass the token system
- Location: src/app/admin/(protected)/dashboard/page.tsx:39 (card), :294 (range nav)
- Category: Theming
- Impact: --color-surface (#ffffff) is defined but unused; card and the range nav hard-code
  bg-white. Admin night tokens (--color-night-fg, --color-night-muted, --color-night-line) exist
  but no admin surface consumes them, so a dark admin theme cannot be switched on from tokens
  alone.
- Recommendation: Replace bg-white with bg-surface on dashboard surfaces, then decide whether the
  night tokens are a real dark theme or should be removed as dead.
- Suggested command: /impeccable document

### [P3] Pulse keyframe hard-codes a colour outside the palette
- Location: src/app/globals.css:221-222
- Category: Theming
- Impact: rgb(192 57 43 / 0.35) is not --color-danger-600 (#a8221a), so the badge's halo drifts
  from the danger hue it belongs to.
- Recommendation: Use color-mix with var(--color-danger-600).
- Suggested command: /impeccable colorize

### [P3] Card entrance stagger keys off nth-child beyond its intended grid
- Location: src/app/globals.css:225-229
- Category: Implementation Integrity
- Impact: .dash-in sits inside the shared card constant, and the 60-240ms delays are selected by
  :nth-child(2..5). Cards that happen to be the 2nd-5th child of any other container inherit a
  delay meant for the KPI row, so entrance timing varies by position rather than by intent.
- Recommendation: Scope the stagger to the KPI section, or set the delay per card with a CSS
  custom property.
- Suggested command: /impeccable animate

## Patterns & Systemic Issues
- Charts are treated as pictures, not data: both the flow chart and the histogram carry
  role="img" with a label that names the chart but not its values. Every new chart will repeat
  this unless a text-equivalent pattern is established once.
- Fixed pixel type inside scaled SVG: the same text-[11px] appears at four call sites in one
  chart, so the mobile legibility defect is a pattern, not a slip.
- Data loading is not scoped to what is rendered: the tab refactor changed the view layer and
  left the loader whole-dashboard.

## Positive Findings
- Token system is genuinely well made: font roles named by function, Arabic line-height floor of
  1.35 so diacritics are not clipped, and a documented html:lang(en) override for shorter Latin
  lines.
- Contrast was designed, not guessed: ink-2 9.81:1, brand-700 6.61:1, muted 6.46:1, all status
  badges above 6.8:1, focus ring 4.92:1 — only one pairing misses.
- Focus is visible everywhere: a 3px brand-600 outline with 2px offset, plus a lighter variant
  for dark surfaces.
- Skip link and a focusable <main id="main"> landmark are in place in the admin layout.
- aria-current="page" is correct on both the range pills and the tab strip; the client filter has
  an sr-only label.
- Decorative bars are consistently aria-hidden with the numbers available as text next to them.
- RTL is handled with logical properties (ps-6, start-0, text-end, inset-y-4) plus a deliberate
  [dir="rtl"] transform-origin flip for the growing bars — not a mirrored afterthought.
- prefers-reduced-motion is handled with intent: motion is removed but colour and text meaning
  are preserved, and the status ring is merely shortened rather than killed.
- Zero client JavaScript on this route: charts are server-rendered SVG, filters are plain
  form/GET, so no hydration cost at all.
- Heading hierarchy is clean (h1 then h2 per section then h3 within tab groups) with every
  section tied to its heading by aria-labelledby.

## Recommended Actions
1. [P1] /impeccable harden — give both charts real text equivalents, drop the role="img"
   suppression, fix the bg-chip badge contrast, and make the team table's scroll container
   keyboard reachable.
2. [P1] /impeccable optimize — scope loadDashboard to the active tab and push the row scans down
   into database aggregates.
3. [P1] /impeccable adapt — make the flow chart's type legible at 390px.
4. [P2] /impeccable animate — bound the attention pulse and scope the card stagger.
5. [P2] /impeccable document — record the token system in DESIGN.md and settle the night tokens.
6. [P3] /impeccable polish — final pass once the above land.

## Scope note
Checks that need a rendered page did not run: /admin/dashboard returns 307 to /admin/login, and
signing in was out of scope. All findings above are read from source, with contrast computed from
the token hex values. Rendered-only checks still outstanding: real paint and layout behaviour at
each breakpoint, actual KPI number overflow in the 2-column mobile grid, LCP and bundle figures,
and the detector's parsed-page element rules.
