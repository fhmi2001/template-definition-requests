---
target: "https://template.codemeld.io/login"
p3_count: 3
total_score: 15
max_score: 20
p0_count: 0
p1_count: 1
p2_count: 3
title: "Sign in · Template Definition Requests"
target_identity: "url:https://template.codemeld.io/login"
timestamp: 2026-12-11T18-31-24Z
slug: template-codemeld-io-login
---
## Audit Health Score

| # | Dimension | Score | Key Finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 3 | An h2 precedes the h1 on desktop; focus is dropped to `body` after a failed submit |
| 2 | Performance | 3 | 222 KB of fonts over 11 files for a ~60-word page, identical on mobile |
| 3 | Theming | 3 | Shadows carry hand-written `rgb(0 0 0 / …)`; the deployed build still predates the surface-token sweep |
| 4 | Responsive Design | 3 | Zero overflow 320→1920 in both languages, but the submit label is clipped at 200% text |
| 5 | Implementation Integrity | 3 | Detector clean twice; one dead class that contradicts the rendering |
| **Total** | | **15/20** | **Good** |

## Implementation Integrity Verdict

PASS. The bundled detector returned zero findings twice — against the live page and against the
login path's sources. The system is coherent and specific: one `Field` component wires
`aria-describedby`/`aria-invalid` for native controls only, `inputClass` and `buttonClass` give every
page the same control geometry, the language switcher's `aria-label` is deliberately built so the
visible text starts the accessible name (WCAG 2.5.3, with the reasoning in an Arabic comment), and
the RTL rule `:where(html[dir="rtl"] :is([dir="ltr"], .align-page))` is a considered answer to a real
problem rather than a patch.

One verified defect: `login-form.tsx` adds `text-left` to the email input, and the input renders
right-aligned in Arabic regardless. The global RTL rule sits outside any cascade layer and Tailwind's
`.text-left` sits inside `@layer utilities`, so the unlayered rule wins whatever its specificity. The
rendering is correct; the class is dead and tells a reader the opposite.

## Executive Summary

- Audit Health Score: 15/20 (Good)
- Issues: P0 0 · P1 1 · P2 3 · P3 3
- The page is strong where the dashboard was weak: no horizontal overflow at any width from 320 to
  1920 in either language, every interactive target at least 44px, every text pairing passing AA,
  and a visible focus ring on all three focusable elements.
- The one AA failure appears only under text zoom, and only in English.
- Scope note: the audited deployment predates the current `main`. Its CSS still contains `bg-white`,
  so the surface-token work is not represented here.

## Detailed Findings by Severity

### [P1] The submit button's label is cut off at 200% text size
- Location: `src/app/(user)/login/login-form.tsx:36` — `<SubmitButton className="h-12 text-body">`
- Category: Responsive Design
- Impact: `h-12` is a fixed height, so the button cannot grow with its text. At a 32px root font
  "Send verification code" wraps to three lines needing 116px inside a 96px box. Measured overflow
  20px, with `overflow: visible`, so the spill is not hidden — it is painted outside the green
  background. The label is white, the page behind is white, so the first and last lines are sliced
  through and what escapes the button is invisible. The primary action of the page becomes
  unreadable. Arabic is unaffected: "إرسال رمز التحقق" is shorter and measured 0px overflow.
- WCAG: 1.4.4 Resize Text (AA)
- Recommendation: Replace the fixed `h-12` with a minimum height so the button grows with its
  content. `buttonClass` already uses `min-h-11` for exactly this reason; the login page overrides it
  with a fixed height to get a taller control.
- Suggested command: /impeccable adapt

### [P2] An h2 comes before the h1 on desktop
- Location: `src/components/auth-shell.tsx:28` (`IntroPanel` h2) rendered before
  `src/app/(user)/login/page.tsx:24` (h1)
- Category: Accessibility
- Impact: The intro panel is first in DOM order, so a screen-reader user listing headings on a
  desktop viewport meets "Define your message templates…" as an h2 before reaching "Sign in" as the
  h1. The document opens at the second level and the page's real title comes second. Mobile is clean:
  the panel is `hidden lg:flex`, so at 390px the only heading is the h1.
- WCAG: 1.3.1 Info and Relationships (A)
- Recommendation: The h1 should be the page's first heading in DOM order, or the panel's heading
  should drop to a level below it. Moving the panel after the form in the DOM and placing it first
  with grid order keeps the visual layout.
- Suggested command: /impeccable harden

### [P2] Focus is dropped to `body` when a submit fails
- Location: `src/app/(user)/login/login-form.tsx` (`useActionState` re-render)
- Category: Accessibility
- Impact: Submitting `not-an-email` returns the error correctly, but `document.activeElement`
  afterwards is `BODY`. A keyboard user who pressed Enter on the button loses their place and the
  next Tab restarts at the top of the page. The error itself is announced — it carries `role="alert"`
  — so this is lost position rather than lost information.
- WCAG: 3.3.1 is met by the alert; focus restoration is best practice, not an AA requirement
- Recommendation: Move focus to the invalid field after a failed submit, which both restores
  position and puts the user where the correction is made.
- Suggested command: /impeccable harden

### [P2] 222 KB of fonts for a sixty-word page
- Location: font configuration (`next/font`), measured on the live page
- Category: Performance
- Impact: 11 woff2 files, 222 KB, identical at 390px and 1280px. 36 faces are declared; six
  family/weight combinations are actually rendered (Plex Sans Arabic 400/500/600/700, Plex Mono
  500/600). The mono family is used only by the step numbers and the `#Var1#` chip, both inside the
  `hidden lg:flex` intro panel, so a phone downloads a family it never paints. Measured TTFB 496ms,
  DOMContentLoaded 801ms, load 1096ms.
- Recommendation: Cut the weights this screen needs, or stop preloading the mono family where it is
  not rendered.
- Suggested command: /impeccable optimize

### [P3] The placeholder is truncated at 200% text size
- Location: `src/app/(user)/login/login-form.tsx:26` — `placeholder="name@company.com"`
- Category: Responsive Design
- Impact: At a 32px root font the placeholder renders as "name@company.(" inside the field. A
  placeholder is not essential content and the visible label "Email address" carries the meaning, so
  the cost is a hint that reads as a mistake.
- Recommendation: Treat it as a hint under the field rather than placeholder text, which also
  survives focus.
- Suggested command: /impeccable clarify

### [P3] The focus ring fades in on two controls and not the third
- Location: `src/components/button-styles.ts:32` (`inputClass`, `transition-colors`) and
  `src/components/language-switcher.tsx:23`
- Category: Implementation Integrity
- Impact: Tailwind 4's `transition-colors` includes `outline-color`. Sampled over time, the ring on
  the language switcher and the email input animates from `rgb(45,45,45)` to the brand green
  `rgb(34,128,78)` across 150ms, while the submit button — whose transition list names its properties
  explicitly and omits `outline-color` — is green from the first frame. All three rings are visible
  and pass contrast at rest, so this is inconsistency, not a barrier.
- Recommendation: Exclude `outline-color` from the transition so the indicator is immediate, which is
  what a keyboard user moving quickly needs.
- Suggested command: /impeccable animate

### [P3] A dead `text-left` on the email input
- Location: `src/app/(user)/login/login-form.tsx:30`
- Category: Implementation Integrity
- Impact: The class never applies. `:where(html[dir="rtl"] :is([dir="ltr"], .align-page))` in
  `globals.css` is unlayered and beats `@layer utilities`, so Arabic renders the field right-aligned —
  which is the correct choice — and in English `text-left` only restates the default. A reader of the
  component is told the field is left-aligned in both languages.
- Recommendation: Delete the class; the global rule already states the intent in one place.
- Suggested command: /impeccable polish

## Patterns & Systemic Issues

- Fixed heights on controls that hold translated text. `h-12` here overrides a `min-h-11` that exists
  precisely to let a control grow. The same page shows the correct instinct elsewhere, and the defect
  only surfaces under zoom in the longer of the two languages — so it survives review in Arabic.
- Decoration placed before content in the DOM. The intro panel leads the markup because it leads the
  layout on desktop; the heading order follows the layout rather than the document.
- Cascade layers are invisible at the call site. A utility class can be silently inert because a
  project rule sits outside `@layer`. `text-left` is the one instance found, but nothing warns an
  author that a utility will not apply.

## Positive Findings

- No horizontal overflow at 320, 360, 390, 414, 768, 1024, 1280 or 1920, in LTR and RTL. The
  dashboard failed this at three tabs; this page does not fail it anywhere.
- Every interactive target is at least 44px: 83×44 language switcher, 350×48 input, 350×48 button —
  comfortably past the 24px AA floor.
- Every text pairing passes AA. The tightest are the footer at 4.70:1, the brand-green eyebrow and
  the button label at 4.92:1, and the placeholder at 4.93:1.
- All three focusable elements show a 3px ring at 2px offset, and the tab order matches the visual
  order with nothing off-screen.
- The form is wired correctly: `label[for]`, `autocomplete="email"`, `inputMode`, `required`,
  `dir="ltr"` on an email field inside an RTL page, `aria-invalid` and `aria-describedby` appearing
  only when there is an error, and the error itself in a `role="alert"` next to the field with the
  typed value preserved and a message that shows the expected shape.
- The language switch genuinely re-renders the page: `lang`, `dir`, `<title>`, headings, label and
  button text all change, and the `tdr_lang` cookie persists it.
- No animation on this page at all — nothing infinite, no `will-change`, nothing for
  `prefers-reduced-motion` to have to undo.
- One logo file serves both `<img>` elements, and it is an SVG.

## Recommended Actions

1. **[P1] `/impeccable adapt`**: Let the submit button grow with its label so the primary action
   survives 200% text in English.
2. **[P2] `/impeccable harden`**: Put the h1 first in the document, and return focus to the invalid
   field after a failed submit.
3. **[P2] `/impeccable optimize`**: Reduce the 222 KB font payload, starting with the mono family a
   phone never renders.
4. **[P3] `/impeccable clarify`**: Move the email hint out of the placeholder.
5. **[P3] `/impeccable animate`**: Make the focus ring immediate rather than transitioned.
6. **[P3] `/impeccable polish`**: Final pass — remove the dead `text-left`.

---

## حالة الإصلاح (11 ديسمبر 2026) — كل الملاحظات مغلقة

| الملاحظة | الأولوية | Commit |
|---|---|---|
| `h-12` يقطع نص زر الإرسال عند 200% | P1 | `69641fc` |
| `h2` يسبق `h1` على سطح المكتب | P2 | `08394ad` |
| التركيز يسقط إلى `body` بعد إرسال فاشل | P2 | `62b45f6` |
| 222KB خطوط في 11 ملفاً، متطابقة على الجوال | P2 | `0159572` |
| انتقال لون إطار التركيز | P3 | `3d98415` |
| النص البديل يُقطع عند 200% | P3 | `6d631ca` |
| `text-left` ميت | P3 | `e0200a9` |

ثلاث ملاحظات اتسع أثرها عن الصفحة وحدها بعد الفحص: ارتفاع الزر كان في **خمسة** أزرار لا واحد، وسقوط التركيز كان في `SubmitButton` المشترك فمسّ **21 نموذجاً**، و`text-left` الميت كان في **23 موضعاً**.
