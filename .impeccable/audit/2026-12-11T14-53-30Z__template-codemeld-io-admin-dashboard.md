---
target: "https://template.codemeld.io/admin/dashboard"
p3_count: 2
total_score: 11
max_score: 20
p0_count: 0
p1_count: 6
p2_count: 4
title: "Dashboard · Template Definition Requests"
target_identity: "url:https://template.codemeld.io/admin/dashboard"
timestamp: 2026-12-11T14-53-30Z
slug: template-codemeld-io-admin-dashboard
---
# Impeccable audit — /admin/dashboard (rendered, authenticated)

| # | Dimension | Score | Key Finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 2 | Both charts carry role="img"; their visible numbers never reach assistive tech |
| 2 | Performance | 2 | ~700ms server time on every tab, identical across all seven: nothing is scoped per tab |
| 3 | Theming | 3 | bg-white instead of the --color-surface token; night tokens unused |
| 4 | Responsive Design | 1 | The page scrolls sideways at 390px on three tabs (+79, +182, +17px) |
| 5 | Implementation Integrity | 3 | Detector clean on the live page and in source; one comment claims a table that is not rendered |
| **Total** | | **11/20** | **Acceptable (significant work needed)** |

Measured on the live production page at https://template.codemeld.io/admin/dashboard, signed in,
in Chromium 158 headless, viewports 390x844 / 768x1024 / 1280x900 / 1920x1080. UI language was
English for every measurement.

## Implementation Integrity Verdict
PASS. The bundled detector returned zero findings twice: over CDP against the live authenticated
page, and over the source files. The system is coherent and specific to this product — role-named
tokens, shared helpers (kpi, barRow, splitRow, attentionBlock, stage), server-rendered SVG with no
chart library, Arabic comments on the non-obvious decisions. One defect: the comment above
FlowChart states screen readers read the data "from the accompanying table"; the page renders no
table on that tab, which makes a real gap look solved.

## Executive Summary
- Audit Health Score: 11/20 (Acceptable)
- Issues: P0 0 · P1 6 · P2 4 · P3 2
- Three findings were invisible in source review and only appeared once rendered: the horizontal
  overflow, the true chart text size, and the keyboard-unreachable table.
- Next steps: /impeccable adapt, then /impeccable harden, /impeccable optimize, /impeccable polish

## Detailed Findings by Severity

### [P1] The page scrolls sideways on a phone, on three of seven tabs
- Location: page.tsx:417 (grid gap-6 lg:grid-cols-[...]), :563, :610, :756; rows at :226, :678
- Category: Responsive Design
- Measured at 390x844: today scrollWidth 469 (+79px, widest section 453px) · clients 572 (+182px,
  widest 556px) · compliance 407 (+17px) · rejection 390 (clean)
- Impact: An implicit grid column is sized to its content's min-content width. The flex rows inside
  (attentionBlock title at :226, the idle-clients heading at :678) have no min-w-0, so a long label
  cannot shrink and forces the column past the viewport. The whole document then scrolls
  horizontally — on the clients tab nearly a third of the card is off-screen.
- WCAG: 1.4.10 Reflow (AA)
- Recommendation: Give each grid wrapper an explicit single mobile column with a zero minimum
  (grid-cols-[minmax(0,1fr)]) and add min-w-0 to the flex children that hold long text, as barRow
  at :147 already does correctly.
- Suggested command: /impeccable adapt

### [P1] Chart text is below the legibility floor at every viewport
- Location: page.tsx:79, 93, 98, 103 (text-[11px] inside viewBox 0 0 960 240)
- Category: Responsive Design / Accessibility
- Measured effective size: 390px -> 3.53px · 768px -> 7.49px · 1280px -> 10.24px · 1920px -> 14.09px
- Impact: The SVG scales with its container, so the declared 11px is multiplied by width/960. It is
  unreadable on a phone and still under 12px on a standard laptop. Being SVG text, it also ignores
  the browser's font-size setting entirely.
- WCAG: 1.4.4 Resize Text (AA)
- Recommendation: Size the labels in viewBox units proportional to the chart, or render axis and
  value labels as HTML around the SVG so they inherit page type and user settings.
- Suggested command: /impeccable adapt

### [P1] The variables histogram hides its own numbers from assistive tech
- Location: page.tsx:790
- Category: Accessibility
- Measured: visible text in the container is "128 0 211 1 222 2 9 3 8 4 3 5 0 6+"; its aria-label is
  only "Variables per template"
- Impact: role="img" on the container makes assistive tech treat the subtree as a single image and
  announce the label in place of the contents. Every count and bucket label rendered as real text
  inside it is discarded. A screen-reader user gets the section title and nothing else, on the one
  chart whose data is already fully present as text.
- WCAG: 1.3.1 Info and Relationships, 4.1.2 Name Role Value (AA)
- Recommendation: Remove role="img" from the container. The text children are already the
  accessible version of this chart; nothing else is needed.
- Suggested command: /impeccable harden

### [P1] The flow chart exposes no data at all
- Location: page.tsx:75, comment at :55
- Category: Accessibility
- Impact: The SVG has role="img" with aria-label carrying just the two series names. Per-day values
  live in <title> tooltips and SVG <text>, both suppressed by role="img". The <dl> that follows
  holds month totals, not the daily series, and the page renders no table on that tab.
- WCAG: 1.1.1 Non-text Content (A)
- Recommendation: Render a visually hidden table of the FlowPoint series and point the SVG's
  aria-describedby at it; fix the comment.
- Suggested command: /impeccable harden

### [P1] The team table scrolls, but not by keyboard
- Location: page.tsx:714
- Category: Accessibility
- Measured at 390px: container scrollWidth 640 vs clientWidth 356, scrollable true, tabindex null,
  role null
- Impact: Four of the six columns sit outside the visible area and the only way to reach them is a
  pointer drag. A keyboard-only user cannot scroll the region, because it holds no focusable child.
- WCAG: 2.1.1 Keyboard (A)
- Recommendation: Add tabIndex={0} and role="region" to the scroll container; it already has the
  accessible name "Admin team activity".
- Suggested command: /impeccable harden

### [P1] Every tab pays for all seven tabs' data
- Location: src/server/admin-dashboard.ts:42-166; page.tsx:14 (force-dynamic), :123
- Category: Performance
- Measured server time (median of 3, warm): today 843ms · performance 766ms · rejection 707ms ·
  clients 746ms · team 634ms · compliance 705ms · ai 685ms. Cold first load 2129ms.
- Impact: The flatness of that profile is the finding: a tab showing one table costs the same as the
  busiest one, because loadDashboard always issues the same 26 queries. Four are unbounded row
  pulls (incomingRows take 20_000 with nested client and statusChanges, decided take 3_000 with
  nested statusChanges, aiRows take 20_000, adminChanges take 20_000) — up to ~63,000 rows per
  view. The tab is a presentational filter applied after everything is loaded, and force-dynamic
  means no response is ever reused, so each tab click repeats the whole cost.
- Recommendation: Split loadDashboard per tab and load only what the active tab renders; move the
  row-scanning aggregates (flow buckets, rejection reasons, method mix, variable buckets, team
  activity) into groupBy or raw SQL so the rows never leave the database.
- Suggested command: /impeccable optimize

### [P2] Three controls are under the minimum target size
- Location: page.tsx:232 ("View all", x2), :406 ("Download Excel")
- Category: Accessibility
- Measured at 390px: 20.1x47.6, 20.1x47.6, 19x96.1 CSS px
- Impact: These are unpadded text links; AA requires 24x24 unless the spacing exception applies.
  Each sits alone at the end of its row, so spacing probably rescues them, but they are the hardest
  things on the page to tap and the margin is zero.
- WCAG: 2.5.8 Target Size Minimum (AA)
- Recommendation: Give them py-1.5 and a negative margin so the hit area grows without moving the
  text.
- Suggested command: /impeccable adapt

### [P2] Zero-count badge fails AA contrast
- Location: page.tsx:227
- Category: Accessibility
- Impact: bg-chip (#eceeed) with text-subtle (#6b726e) computes to 4.23:1 at 13px bold, below the
  4.5:1 floor — 13px bold is not large text. The reassuring "nothing outstanding" state is the
  hardest to read. Not reproducible on the live page right now because every counter currently has
  a non-zero value; confirmed from the token values and the conditional at :227.
- WCAG: 1.4.3 Contrast Minimum (AA)
- Recommendation: Use text-ink-2 on bg-chip (8.42:1), as the idle-client badge at :680 already does.
- Suggested command: /impeccable harden

### [P2] Attention badge pulses forever with no way to stop it
- Location: globals.css:239; page.tsx:351
- Category: Accessibility
- Impact: .dash-pulse loops a box-shadow every 2.4s indefinitely beside the list that needs
  attention. Motion that starts on its own and runs past five seconds alongside other content needs
  a pause/stop/hide mechanism. The prefers-reduced-motion override at :244 is good mitigation but
  is not a user-facing control.
- WCAG: 2.2.2 Pause Stop Hide (A)
- Recommendation: Run three or four pulses, then rest on the coloured badge, which carries the
  meaning by itself.
- Suggested command: /impeccable animate

### [P2] Surfaces bypass the token system
- Location: page.tsx:39 (card), :294 (range nav)
- Category: Theming
- Impact: --color-surface (#ffffff) is defined and unused while card and the range nav hard-code
  bg-white. The admin night tokens (--color-night-fg, --color-night-muted, --color-night-line) have
  no consumer, so a dark admin theme cannot be switched on from tokens alone.
- Recommendation: Replace bg-white with bg-surface, then decide whether the night tokens are a real
  theme or dead weight.
- Suggested command: /impeccable document

### [P3] Pulse keyframe hard-codes a colour outside the palette
- Location: globals.css:221-222
- Category: Theming
- Impact: rgb(192 57 43 / 0.35) is not --color-danger-600 (#a8221a), so the halo drifts off the
  danger hue.
- Recommendation: Use color-mix with var(--color-danger-600).
- Suggested command: /impeccable colorize

### [P3] Card entrance stagger keys off nth-child beyond its grid
- Location: globals.css:225-229
- Category: Implementation Integrity
- Impact: .dash-in lives in the shared card constant and its 60-240ms delays are chosen by
  :nth-child(2..5). Any card that happens to be the 2nd-5th child of another container inherits a
  delay meant for the KPI row, so entrance timing follows position rather than intent.
- Recommendation: Scope the stagger to the KPI section, or set each card's delay with a custom
  property.
- Suggested command: /impeccable animate

## Patterns & Systemic Issues
- Charts are treated as pictures rather than data. Both carry role="img" with a label that names the
  chart and omits its values, and in the histogram's case that role actively discards text the
  component already renders correctly. Any future chart repeats this unless one text-equivalent
  pattern is settled.
- Grid wrappers trust their content to be narrow. Four wrappers use the same
  "grid gap-6 lg:grid-cols-*" shape with no explicit mobile column and no zero minimum, so whether
  a tab overflows depends on how long its longest label happens to be. Arabic and English will
  overflow at different places for the same reason.
- Data loading was never scoped to the view. The tab refactor changed what renders and left the
  loader whole-dashboard, and the flat response-time profile is the proof.

## Positive Findings
- The detector is clean: zero findings against the live rendered page over CDP, and zero in source.
  No AI-slop defaults, no generic template structure, nothing interchangeable with another product.
- The token system is genuinely well made: font roles named by function, an Arabic line-height floor
  of 1.35 so diacritics are not clipped, and a documented html:lang(en) override for shorter Latin
  lines.
- Contrast was designed, not guessed. Nineteen of twenty measured pairings pass: ink-2 9.81:1,
  brand-700 6.61:1, muted 6.46:1, every status badge above 6.8:1, focus ring 4.92:1.
- Focus is visible everywhere: a 3px brand-600 outline at 2px offset, with a lighter variant for
  dark surfaces.
- Skip link and a focusable <main id="main"> landmark are in place.
- aria-current="page" is correct on both the range pills and the tab strip, and the client filter
  carries an sr-only label.
- Decorative bars are consistently aria-hidden with their numbers available as adjacent text.
- RTL is built on logical properties (ps-6, start-0, text-end, inset-y-4) with a deliberate
  [dir="rtl"] transform-origin flip for the growing bars — not a mirrored afterthought.
- prefers-reduced-motion is handled with judgement: motion is dropped while colour and text meaning
  survive, and the status ring is shortened rather than killed.
- Zero client JavaScript on this route. Charts are server-rendered SVG and the filters are plain
  form/GET, so there is no hydration cost at all.
- Heading hierarchy is clean (h1, then h2 per section, then h3 inside tab groups) with each section
  tied to its heading by aria-labelledby.
- The tab strip and the team table both scroll rather than squeeze, which is the right instinct;
  only the keyboard affordance is missing.

## Recommended Actions
1. [P1] /impeccable adapt — stop the horizontal overflow on the today, clients and compliance tabs,
   make the chart type legible, and grow the three undersized tap targets.
2. [P1] /impeccable harden — remove the role="img" suppression, give the flow chart a real text
   equivalent, make the team table keyboard-scrollable, and fix the bg-chip badge contrast.
3. [P1] /impeccable optimize — scope loadDashboard to the active tab and push the row scans into
   database aggregates.
4. [P2] /impeccable animate — bound the attention pulse and scope the card stagger.
5. [P2] /impeccable document — record the token system in DESIGN.md and settle the night tokens.
6. [P3] /impeccable polish — final pass once the above land.

## Scope note
Every measurement above came from the live authenticated production page. Two gaps remain: the UI
stayed in English for all measurements, so the Arabic RTL layout needs its own overflow pass (the
same grid wrappers will fail at different labels), and static.cloudflareinsights.com is blocked by
this environment's network policy, so Cloudflare Web Analytics did not load during the scans — it
affects no finding here but means transfer-size figures would read low.
