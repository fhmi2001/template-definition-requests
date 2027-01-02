# CLAUDE.md — Template Definition Requests

## About the project
- A platform where clients submit SMS template definition requests (TDR-000NNN). The team reviews each request and uploads it to the STC portal (sms.stc.com.sa).
- Production: https://template.codemeld.io. Wael hosts it on his own server (behind nginx) and merges from GitHub by hand, so a push is not live until he merges. After a push, give the user a short prompt for Wael: commits to merge, migrations, env vars.
- A second brand runs the same code: https://cequens-template.codemeld.io.
- Stack: Next.js 16.5, React 19.3, Prisma 7 (PostgreSQL), Resend for email, ExcelJS, jose (JWT). Two languages: Arabic and English.
- Owner: Fahmi (Operations Manager). He writes in Arabic.

## Standing rules (always follow these)
1. **Replies**: short, professional Arabic.
2. **Pushing**: push to GitHub only after an explicit "نعم" or "ارفع" from the user.
3. **Migrations**: the user applies them himself. Never apply a migration to the database.
4. **Commit messages**: every commit ends with:
   ```
   Co-Authored-By: Claude <noreply@anthropic.com>
   ```
5. Never type passwords. If a sign-in page appears, stop and ask the user to sign in.
6. Never work around a permission denial.
7. Do not download or upload a file without the user's explicit permission for that file.

- **Tailwind only scans `src/`.** `globals.css` opens with `@import "tailwindcss" source("../")`. Without it Tailwind scans the whole repo, so every class name written in prose — `CLAUDE.md`, `DESIGN.md`, the audit reports in `.impeccable/` — is generated into the published stylesheet. Measured on the live site: `bg-white`, `text-lg`, `text-[11px]` and `text-[13px]` were all in the production CSS while `src` contains 0 of each. Scoping dropped 32 such utilities and 4,524 bytes, and `/login` rendered pixel-identical (0 differing pixels at 1440×900 @2x).
  - Correction to 62c4d0e's message: `.text-lg` did **not** fall out of the stylesheet when the last use left `src`. It stayed, generated from the sentence in CLAUDE.md that names it. That is what this `source()` fixes.

## Build checks
- `npx tsc --noEmit` — the Prisma client may not be generated in some environments, so filter the output:
  `npx tsc --noEmit 2>&1 | grep -v "TS7006\|generated/prisma"`
- The filtered typecheck is clean (0 errors). There is no longer a known pre-existing error to ignore: the one in `src/server/requests.ts(243)` is not reported, and the real one (a nullable `templateName` reaching the import-summary email) was fixed in a1db274.
- There is no eslint config.

## Code patterns
- Server actions: every exported action is wrapped with `runLogged(action, args, fn, {quiet})` from `src/server/app-log.ts`. The logic lives in a function named `XImpl`.
  - Logs record field names only. Never record values, OTPs or passwords.
- Unhandled server errors: `src/instrumentation.ts` (`onRequestError`). Browser errors: `src/components/client-error-reporter.tsx` → `/api/client-log`.
- Sessions: `src/server/auth/session.ts` and `dal.ts`.
  - On-behalf mode (an admin acting for a client) uses a JWT with audience `BEHALF` and a 2-hour TTL.
  - `getUserSession` returns `{sessionId, user, client, userId, behalf}`. Writes always use `userId`.
- Variable types: the stored value stays `ALPHANUMERIC`, but it is shown as "Text & Number" / "نص ورقم" (`variableTypeCode()` in `template-rules.ts`).
- Admin charts: server-rendered SVG, no chart library.
  - Never give a chart `role="img"`. It names the chart and hides every number inside it. Mark the SVG `aria-hidden="true"` and render an `sr-only` table beside it with a row per data point (`scope="col"` on headers, `scope="row"` on each label). `FlowChart` in the dashboard is the reference.
  - Never size SVG text in `px`. Text inside a `viewBox` scales with the container, so `11px` became 3.5px on a 390px phone, and `px` also ignores the browser's font-size setting. Use `rem`, and give the SVG a `min-w-[Npx]` floor inside an `overflow-x-auto` wrapper so the render scale never drops far below 1. Pick the floor from the real container width, not the viewport: the admin layout gives a full-width card only 893px at a 1280px viewport (≈260px sidebar + 80px padding), so a 960px floor would put a scrollbar on a laptop.
- Surfaces: use `bg-surface` (`--color-surface`), never `bg-white`. There are 0 `bg-white` left in `src`. `text-white` is different — that is white as contrast on a filled button or badge, and it stays.
  - The `night-*` tokens are a real, in-use dark surface set (~43 uses: admin sidebar, auth shell header/footer, language switcher, brand). Not dead weight.
- Any container with `overflow-x-auto` that holds nothing focusable needs `tabIndex={0}`, or a keyboard user cannot scroll it.
  - Use `TableScroll` from `src/components/surfaces.tsx` for a scrollable table; `tabIndex={0}` is built in, so the decision is no longer per call site. Not for scrollable nav strips — those hold links, so focus already enters them.
- Admin heading weights are a ladder, not a habit: `text-page` (h1) at `font-bold`, everything below at `font-semibold`. Before 62c4d0e all four heading sizes were 700, so weight signalled nothing. `text-lg` is not a heading role — use `text-title` (same 18px, the role's own line-height); there are 0 `text-lg` left in `src`.
- Never re-type a type role's pixel value in an arbitrary class. `text-[13px]` is not `text-meta`: the role carries the per-locale line-height and scales with the browser's font-size setting, the arbitrary value stays 13px at 200% text zoom. Use `text-[Npx]` only where no role has that meaning.
- `SubmitButton` disables itself while pending, which drops focus to `<body>`; it restores focus when pending ends, but only if focus actually landed on `body`. Any new control that disables itself mid-interaction needs the same guard — otherwise the next Tab restarts from the top of the document.
- A promotional `<aside>` beside a form must come after it in the DOM (`lg:order-first` puts it back visually), or its heading precedes the page `h1`.
- Buttons take `min-h-*`, never `h-*`. A fixed height looks right until the label wraps: at 200% text zoom "Send verification code" became three lines (135px) in a 96px box and, because `overflow` is visible, painted white-on-white outside the button instead of clipping. Arabic labels are shorter and hide the bug, so check English at 200%.
- Grid wrappers need an explicit zero-minimum mobile column (`grid-cols-[minmax(0,1fr)]`), and cards need `min-w-0`. Grid and flex items default to `min-width: auto`, so they refuse to shrink below `min-content` and push the page sideways. Arabic and English overflow at different points for the same reason.
  - A nav or toolbar of `flex-1` items needs `flex-wrap`. Prefer wrapping to a mobile grid: a grid forces its row count at every width, while wrapping only breaks the row when the content genuinely cannot fit, so the common phone width keeps its single row.
- Animations are CSS classes in `globals.css` (`dash-*`), with a `prefers-reduced-motion` override.
  - No `infinite`. Motion that starts on its own and runs past 5s needs a way to stop it (WCAG 2.2.2), and `prefers-reduced-motion` is not that mechanism on its own — it only reaches people who set the preference. `.dash-pulse` runs 2 iterations (4.8s).
  - Stagger delays use `:nth-child(N of .dash-in)`. Plain `nth-child` counts every sibling, so at page level the header and tab bar pushed the first card to a 180ms delay while later cards got 0 — the first card arrived last.
- `loadDashboard(range, clientId, tab)` loads only what the open tab reads. `tab = null` means load everything and is what the Excel export route needs — keep that default. Three queries are gated: `doneRows`→performance, `aiRows`→ai, `adminChanges`→team. `incomingRows` and `decided` stay unconditional on purpose; each feeds several tabs, so gating them changes numbers on screen. Tab names live in `admin-dashboard.ts` (`DASHBOARD_TABS`), so one constant decides what renders and what is queried.

## What was built recently (Dec 2026)
| Commit | Change |
|---|---|
| f57ed57 | Admin uploads requests for a client by Excel (`/admin/upload`), with `notifyEmail` and `sendEmail` |
| 97a86b9 | Manual entry on behalf of a client goes through the client's own pages (on-behalf mode, with a yellow banner) |
| ea5928f | AI check fix: structured output through a forced tool call (`VERDICT_TOOL`) plus one retry |
| d8051d4 | Alphanumeric renamed to "Text & Number" in the forms and in Excel |
| 3136a1b → d227785 | Admin dashboard `/admin/dashboard` (the admin home page): tabs, Excel export, client filter, animations, client adoption report |
| b49ef70 | Activity log `AppLog` + error pages + viewer under Settings → سجل التشغيل (super admin only, 90-day retention) |

### 13–24 Dec 2026
| Commit | Change |
|---|---|
| b096085 | A client can delete a request while it is still Received |
| 81b9686, 02cf2f3 | Template rules of 13 Dec; variable types Formatted Value and Emoji |
| 9fa4003, fcba654, 310415c, 7f67ce9 | Monthly traffic upload; traffic coverage on the dashboard (shares only, one ring per sector) |
| 95b3ef8, a874d5a | AI check wording; a financial OTP needs amount and beneficiary; a two-language OTP is Arabic first, one language per line |
| fee38c0, e5d8b8f, 4e7ead4 | Reload once on a failed chunk load or a server action the new build no longer has |
| f706c8b, b30a4c4 | Admin edits Received requests, one at a time or in bulk (up to 500), without emailing the client |
| db313be, a7312cf, 51a3af6 | Name 3–100 characters, description 3–160 (STC's limit), saved on one line |
| 43484fc, 53491c0 | Twice-daily digest emails, email report, one shared Settings tab bar |
| 45b2329, 55475d1 | STC status sync, with the reason filled from the file's «Rejection Reason» column |
| f4adcd3 | One template name per sender name (replaced 2 Jan 2027, see «Duplicate checks») |
| 08260a2 | Awareness: a required «Company Name» box under the message, never a line inside it |
| ea9e702 | Requests filters and sender editing |
| eb3b8bb | Service messages: no 40% limit and no red bar on the ratio meter |
| 2cd85c6, a789bf3 | Error page with a reference only; error alert email at 8:00 and 20:00 |

### Dashboard audit pass (11 Dec 2026)
An Impeccable audit of the live, signed-in `/admin/dashboard` found 12 issues (P1 6 · P2 4 · P3 2). All 12 are closed, one commit each, every fix measured in Chromium against the compiled stylesheet.

| Commit | Change |
|---|---|
| 855f3cd | Impeccable design plugin v4.13.8 installed into the repo (62 files under `.claude/skills/impeccable/`, 5 subagents) |
| 0cbb3c9 | Histogram: drop `role="img"`, which was hiding the numbers it already renders |
| ec411d9 | Team table: `tabIndex={0}` so the keyboard can reach the scrolled columns |
| 2bdebec | Zero-count badge contrast 4.23:1 → 8.42:1 (`text-ink-2` on `bg-chip`) |
| 8b2b3cb | Three links to `min-h-6` for the 24px target-size floor |
| dafb06c | Pulse halo from `color-mix(--color-danger-600)`, not a hand-written rgb |
| 9caf064 | Stop the layout forcing horizontal page scroll on phones (`min-w-0`, explicit mobile column) |
| a1db274 | **Build fix**: import-summary email must accept a null `templateName` (it was printing `null` to clients) |
| 736d0e0 | Chart labels were 3.5px on a phone — rem sizes + an 820px width floor |
| 6db0a18 | Flow chart gave a screen reader no numbers at all — `sr-only` table |
| 94f02a5 | Attention badge pulsed forever — bounded to 2 iterations |
| 739d10d | Card stagger ran backwards at page level — `nth-child(N of .dash-in)` |
| 0a90e28 → c958684 | `bg-white` → `bg-surface` everywhere (128 occurrences, 53 files) |
| ec6e481 | `loadDashboard` loads only the open tab's data: row ceiling per view 83,000 → 23,000 on four tabs |
| 038349d → b44dd82 | Next.js 16.4.0 → **16.5.1** for a published security advisory, merged to main. `next.config.ts` sets `experimental.agentUpgrade: "security"` |
| 1c3f322 | The two audit reports kept in `.impeccable/audit/` |

Worth remembering: **3 of the 12 findings were invisible in source review** and appeared only once the page was rendered and signed in — the horizontal overflow, the true chart text size, and the keyboard-unreachable table. Source review alone scored the page 13/20; rendered it scored 11/20.

## Migrations waiting for the user to apply
Written when each one was pushed; not re-checked since. Ask the user which are applied before relying on this list.
- `20261210010000_admin_request_upload`
- `20261210020000_app_logs`
- `20261214010000_traffic`
- `20261217010000_email_logs` (email report)
- `20261222010000_sender_overrides` (sender data edited by hand; before it is applied the sender page works but saving an edit says so)

## Email notifications (17 Dec 2026)
- Sign-in codes, the per-request «received» email and the Excel upload summary go out at once.
- «مُرسل» (UNDER_REVIEW, shown as «بانتظار الموافقة» / «Pending Approval» since 31 Dec 2026; «مُرسل» / «Sent» elsewhere in this file is the same status) is gathered into one email per client at 8:00 and 20:00 Riyadh; «مقبول» / «مرفوض» at 9:00 and 21:00 (`src/lib/email-digest.ts`, `src/server/email/status-digest.ts`).
  - A queued change is a `RequestStatusChange` with `emailStatus = null`; Vercel Cron calls `/api/cron/notify?kind=sent|decided` (`vercel.json`, UTC 05/17 and 06/18).
  - The route needs the `CRON_SECRET` env var in Vercel; without it nothing is sent.
- **Error alert (24 Dec 2026):** the `kind=sent` run (8:00 and 20:00) also emails the admins about the last 12 hours' errors that need review (`src/lib/error-report.ts`, `src/server/email/error-report.ts`); no errors, no email. Recipients: `ERROR_REPORT_TO` / `ERROR_REPORT_CC` env vars, with defaults in the code.
- Every email is written to `EmailLog` through `sendEmail(msg, log)`; the report is Settings → تقرير الإيميلات (super admin, 180-day retention, Excel export). Never store the email body or an OTP there.

## STC status sync (18 Dec 2026)
- `/admin/stc-status` (nav «حالات STC», every admin): upload STC's «Template Request Report» xlsx, preview, apply (`src/server/stc-status.ts`, `src/actions/stc-status.ts`). No migration.
  - Matched by STC Request Id = the request's `authorityRef`. Completed + «مُرسل» → «مقبول»; Rejected + «مُرسل» → «مرفوض» only with a reason typed on the page; anything else is listed, never changed.
- Rejection reasons come from the stc-sync script: `--statuses="<report>.xlsx"` reads each reason from STC (dashboard → actions → Details → Rejection Reason) and rejects on the platform keeping the STC Id. It runs in its own tabs, alongside an upload run.
- Notices go through the 9 am / 9 pm digest; the page has a «بدون إشعار» option.
- The script's `--rejected="<report>.xlsx"` adds a «Rejection Reason» column to STC's file (Arabic, then a line starting `EN: `). The page pre-fills each reason box from it, for review before applying (24 Dec 2026).

## Error page: reference, with the cause in the log only (24 Dec 2026)
- `src/app/error.tsx` shows only a reference `E-XXXXXXXX`, the status code and the Riyadh date and time. **The client is never told the cause** (the owner's decision). The cause and its fix show in Settings → سجل التشغيل, from `metadata.cause`. The cause comes from the failed action's HTTP status (`causeOfStatus` in `src/lib/client-failure.ts`): 403 blocked by the host's protection, 404/409 the open page is older than the deploy, 413, 429/5xx, network.
- The same reference is stored as `digest` on both `client.action-response` and `client.error-page`, so searching it in Settings → سجل التشغيل finds both.
- nginx 403 on `/request/<id>/template|content` is a content rule on the host, not the app. Only the host's admin can fix it.

## Requests filters and sender editing (22 Dec 2026)
- `/admin/requests` filters: «عدد المتغيرات» (`vars` = 0…5, `6+`) and «خطاب التعهد» (`pledge` = yes/no, a `PLEDGE` attachment). `buildWhere` is now **async**: the variable count comes from a raw query (`jsonb_array_length`), since Prisma cannot compare a JSON array's length. No migration.
- `/admin/senders/[id]` «بيانات المرسل»: the Excel fields in `SENDER_DATA_FIELDS` (`src/lib/sender-fields.ts`) are editable. An edited field is flagged in `sender_overrides`; `runImport` keeps flagged fields as they are (the row hash is still the file's). «إرجاع لقيمة الإكسل» removes the flag and clears `rowHash`, so the next upload rewrites the field even if the file did not change. Request Id, status and date stay read-only.

## Sender Excel import: Government numbers are swapped (28 Dec 2026)
- For a row whose Customer Type in the file is Government, `read-report.ts` stores the file's «Cr Number» as `enterpriseUnifiedNumber` and the file's «Enterprise Unified Number» as `crNumber` (the owner's rule). Other types are stored as they are.
- The swap happens before the row hash, so the first upload after the deploy also corrects the stored Government senders. Later uploads of the same file change nothing. Fields edited by hand (`sender_overrides`) stay as they are.
- stc-sync reads the Government budget number from `enterpriseUnifiedNumber`, so it now gets the file's «Cr Number».

## Customer Type on a request (31 Dec 2026)
- «Edit request details» has a Customer Type list (Private, Government, Charity, Bank), for Received requests only. It changes the request's own `customerType`; the sender's record stays as it is.
- The bulk edit on `/admin/requests` («Edit details», up to 500 requests) has the same list; «No change» leaves each request's type. Each request is checked on its own, and refused ones are listed with the reason.
- A later edit keeps the chosen type. Changing the sender brings the new sender's type, unless a type is chosen too (`src/server/request-edit.ts`).
- A type that the request's exceptions do not allow (Private with more than 5 variables) is refused with its own message.
- stc-sync reads the type from the export, so it uploads with the new one. The Unified and CR numbers still come from the sender.

## Variable type and length on a request (2 Jan 2027)
- Received requests only. «Edit request details» has a type list and a length box per variable. The bulk edit has three fields that go together: which variables (all, those of one current type, or one number `#Var1#`…`#Var10#`) then the new type, the new length (1–30), or both (`changeVariables` in `template-rules.ts`). What is left empty and the text never change.
- Changing to Link is refused with its own message (`rq.edit.err.linkVar`) when no full https:// link comes right before the variable, or in a financial OTP.
- A length that breaks the rules (over 30, or the 40% limit of a non-Service message) is refused with `rq.edit.err.varLength`.
- The bulk result counts unchanged requests apart from edited ones.

## Bulk bar on `/admin/requests` (2 Jan 2027)
- Selecting requests shows only a small bar (count, clear, «Edit selected»), so the table stays usable. The status, edit and delete forms open from that button. «Back to selection» hides them without losing what was typed; a cleared selection closes them.

## Requests export (`/admin/requests/export.csv`, 2 Jan 2027)
- stc-sync reads this file **by column position**: add columns at the end only, never move or remove one.
- After the original 20 columns come three per variable (name, length, type), as many as the exported request with the most variables.
- A request does not store variable names. They come from the Excel upload it was created from (`src/server/variable-names.ts`). Without one (manual entry, or a changed number of variables) the name is `#VarN#`.

## Duplicate checks (`src/server/requests.ts`)
- **One rule (the owner's decision, 2 Jan 2027):** a request is refused only when another request of the same sender name, not rejected, has the same template name **and** the same text. The same name with another text, or the same text under another name, is allowed. This replaces the one-name-per-sender rule (f4adcd3) and the same-text rule.
- `findDuplicateRequest` / `duplicateKey`: the name ignores letter case and extra spaces; the text is literal, apart from line endings and spaces at line ends. The sender type and the Awareness company name do not matter.
- Runs in manual entry (at the text step and at review), the Excel upload (inside the file and against the platform) and request edit. It sees the platform's requests only, never STC's. An admin edit that leaves the sender, name and text alone is not blocked by an old duplicate.
- It is the rule STC states itself («A template with the same name and content already exists»). Earlier notes here said STC also refuses a repeated name with another text; not confirmed, so check the first such upload.

## STC upload script (stc-sync)
Outside this repo: Node + Playwright, no AI model. The user runs it on his Windows PC from `Documents\stc-sync`. `stc-sync-cequens` is its twin for the Cequens platform: make every change in both. The script's own README has the details.
- **How it runs:** in a Chrome window the user opens himself (`--remote-debugging-port=9222`, separate profile, `.env` `CHROME_CDP`), where he signs in to STC and the platform by hand. The Docker image holds old code; do not debug against it. Never bypass STC's reCAPTCHA or hide the automation, and keep credentials out of the code.
- **Upload:** `node src/index.js [--sender="A,B"] [--only=TDR-…] [--vars=0-3] [--max=N] [--tabs=1..10] [--dry-run | --confirm]`.
- **Already on STC** means the same name **and** the same text. Matching by name alone linked many requests to one STC number; never go back to it.
- **Skipped, left Received:** a pledge letter or exceptions on file, more than 5 variables, `skip.txt`, `EXCLUDE_SENDERS`, a government sender with no budget number, or anything that would need text the client did not write.
- **Client numbers:** Government → budget number = the sender's Unified number on the platform (`BUDGET_NUMBERS` in `.env` wins if set). Charity → Registration Number = the CR number, plus the Unified number. Bank → Private.
- **Choosing the sender:** STC's sender table shows 10 names a page, so the script types the name in the «Sender name» box, then reads the next pages if the exact name is not on the first (29 Dec 2026; the box finds part of a name, so `GIB` returns 11).
- **Messages after Next:** Next still enabled → press it again (up to 2 more), then leave the request Received. Next disabled → reject on the platform with STC's message, except a message about a variable's example: the script writes the examples, so the request stays Received. «Continue without fixing» dialog → Yes, noted in the log.
- **«A template with the same name and content already exists» after Submit** (`src/existing.js`, 29 Dec 2026): the script finds the template on STC first. It is this very request, uploaded by an earlier run → save its NTR, «مُرسل». It belongs to another platform request, was rejected on STC, or is not in our account → «مرفوض», with that reason in Arabic and English. An earlier run submitted it but it cannot be found → stays Received.
  - STC's dashboard search returns an empty «Requests ()» for names such as `… alert (English)`, so uploaded requests looked missing. The script then searches part of the name, and last the whole sender.
- **Reasons and statuses:** `--rejected="<report>.xlsx"` and `--statuses="<report>.xlsx"` (see «STC status sync»).

### Cleaning up old duplicate names, one sender at a time («نفس الخطة»)
1. `--compare --sender="X"`: reads all of X's templates from STC and the platform, compares by text and writes one workbook, `output/Compare-X.xlsx`. Read only.
2. `--apply --sender="X" --dry-run`, then without `--dry-run`: registered on STC → its NTR number and «مُرسل»; not registered → the old name plus a serial (`-1`, `-2`…). It touches Received requests only.
3. A request that is «مُرسل» but not on STC goes back to «مستلم» with its new name, by hand and without notifying the client. Then run the normal upload for X.
- Done: MAJ-Info, Blomal, SahmCPTL. Next: ALETIHAD, then ALMOOSA / Almoosa.H.

### STC dashboard facts
- Status codes in the table data: 1 Pending Approval, 3 Rejected, 8 Completed.
- The Details page shows «-» in every field until it loads; wait before reading.
- Before saying a request is a duplicate, compare its name and text with all of the sender's rows on both sides. STC can call a request a duplicate of itself when it is submitted a second time.

## Not yet tested on production
- On-behalf mode and the admin upload section.
- The AI structured-output fix.
- The "Text & Number" rename.
- Dashboard phases 2 and 3, the tabs and the animations.
- The activity log and the error pages.
- The login choice screen (email or SMS).
- **The 11 Dec audit fixes.** All were measured locally in Chromium against the compiled stylesheet, on a structure mirroring the real layout, and the harness matched the live page where it could be compared (1920px: 14.09px both). It is still a simulation. The three worth a real look after a deploy are the horizontal overflow, the chart text size and the chart's `sr-only` table.
- Next.js 16.5.1 itself (the upgrade is merged and builds clean, but has not run on production).
- **The client-pages audit fixes (phases 1-9).** Measured locally, most of them against the real built app. Worth a real look after a deploy: the nav wrapping on a phone, the submit buttons at 200% text in English, fonts now that nothing is preloaded (watch for a flash of the system face), and the account menu closing on Escape and on an outside click.
- One open question for you, not a defect: the English page still pulls a 35 KB Arabic font file for one word — "العربية" on the language switch button. Rendering it as "AR" would save that 35 KB on every English page, but showing a language in its own script is the better convention. Left as is.

## Design audits (Impeccable)
- The plugin lives in `.claude/skills/impeccable/` and is committed. `.claude/settings.local.json` (its hooks) is git-ignored, so hooks stay a local choice.
- `/impeccable audit <url>` reviews source only unless the page is rendered. For anything behind the admin login, source review is not enough — see the note above.
- Reports land in `.impeccable/audit/`. Impeccable writes a `.gitignore` there containing `*`, so a report needs `git add -f` to be kept. The two from 11 Dec are tracked; later ones are not, unless that rule is changed.
- Check a report before committing it: no credentials, no OTP, no cookies or session data, no request numbers, no client names.
- One known error in the 11 Dec report: it says the `night-*` tokens have no consumer. They have ~43. It measured the dashboard page and generalised.

### Client-pages audit pass (11 Dec 2026)
Two Impeccable audits of the live, signed-in client side: `/login` scored 15/20 (P1 1 · P2 3 · P3 3) and the five signed-in pages scored 17/20 (P1 1 · P2 2 · P3 1). Ten unique findings; the fonts and the focus-ring transition are shared between the two, so each is fixed once. Fixes run one phase per commit, each measured in Chromium against the compiled stylesheet.

| # | Commit | Change | Priority |
|---|---|---|---|
| 1 | ad32825 | Top nav forced horizontal page scroll on all 5 signed-in pages — `flex-wrap` | P1 |
| 2 | 69641fc | `h-12` clips the submit label at 200% text in English — `min-h-12` on all 5 submit buttons | P1 |
| 3 | 08394ad | `h2` precedes `h1` on desktop — form column first in DOM, aside `lg:order-first` | P2 |
| 4 | 62b45f6 | Focus drops to `body` after a failed submit — `SubmitButton` restores it (all 21 forms) | P2 |
| 5 | 2e485a7 | Account menu does not close on Escape or outside click — `DetailsMenu` | P2 |
| 6 | 0159572 | 222 KB of fonts preloaded on every page — `preload: false`, English 222→111 KB | P2 |
| 7 | 3d98415 | Focus ring animated its colour — `outline-color` set at rest | P3 |
| 8 | 6d631ca | Email placeholder truncated at 200% — moved to a `hint`, plus `wrap-anywhere` on field notes | P3 |
| 9 | e0200a9 | Dead `text-left` — 23 of them, all on `dir="ltr"` elements | P3 |
| 10 | acf4852 | Both reports kept in `.impeccable/audit/`, each with a fix-status table | — |

Three findings turned out to be wider than the page they were found on: the fixed button height was on **five** buttons, the focus drop lived in the shared `SubmitButton` and so hit **21 forms**, and the dead `text-left` was in **23 places**. Two were wider than the finding itself: moving the email example to a hint exposed an unbreakable token pushing the shell to 331px in a 320px viewport, and the font preload was costing English readers 110 KB.

Phases 3 onward were measured against the real built app (`next build` then `next start` with a throwaway `DATABASE_URL`, which renders /login, /verify and /admin/login without a database) rather than against a hand-built replica. Where a page needs a session, the component was bundled with esbuild and driven directly — that is how `DetailsMenu` was verified.

The audits also cleared five false positives by measurement, worth remembering before trusting a scanner: four "contrast failures" (the background walker picked the wrong ancestor — pixel sampling showed 6.36 / 5.89 / 13.57 / 4.92), "1×1 touch targets" (visually-hidden inputs whose labels are the real 358×112 targets), an "h1 clipped at 200%" (`overflow: visible`, so the text paints outside the box), a "focus-ring colour inconsistency" (a 150ms transition caught mid-flight), a "broken language switcher" (the test did not await `useTransition`), and a duplicated avatar letter in the accessible name (the avatar is `aria-hidden`; the name comes from an explicit `aria-label`).

### Seven-skill pass (11 Dec 2026)
After the audit fixes, the repo was run through the Impeccable skills `distill`, `polish`, `clarify`, `extract`, `bolder`, `quieter` and `document`. Fixes apply in six phases, one commit each.

| Phase | Commit | Change |
|---|---|---|
| أ | e8cacc0 | 124 `text-[13px]` → `text-meta` and 10 `text-[28px] font-bold` → `text-page`, 21 files |
| ب | aa7971a | `tabIndex={0}` on the 10 scroll containers with no focusable child |
| ج | b1cecae | `src/components/surfaces.tsx`: `TableScroll` (16 sites), `TextLink` (28), `CARD_SHELL` (6 consts) |
| د | 62c4d0e | `quieter` on admin: heading ladder 700/600/400 (69 headings), chart draws shortened |
| هـ | 952a3ae | `bolder` on the client intro panel: `MessageBubble size="lg"`, claim+proof paired |
| و | 18d1352 | `DESIGN.md` + `.impeccable/design.json` from the real tokens (qualitative sections omitted) |

What the skills found, and what was deliberately left:
- **polish**: 170 arbitrary `text-[...]` sizes, all in app UI; 152 of them duplicated a role token and are now gone. `text-[15px]` stays — it is prose, and the only 15px roles are `text-control` (buttons) and `text-id` (mono), both semantically wrong for it. Hard-coded hex colours were checked and are **correct**: they live only in `src/server/email/*` and `src/app/global-error.tsx`, which render without the app stylesheet.
- **clarify**: 1526 i18n keys, perfect ar/en parity, 0 Title Case violations. 13 strings are shared across 3+ keys — each checked, each a real per-context key.
- **extract**: no component exists for the inline text link (27 copies), the card recipe (11), the scroll-table wrapper (11) or the toolbar row (21).
- **bolder** was scoped to the intro panel only. `MessageBubble` now takes `size="lg"` (opt-in; `md` is byte-identical to before, so request details and the content preview are untouched). The bubble is deliberately **not** at `text-page`: the component's job is to look like an SMS on a phone, and a 28px SMS stops being one.
- **quieter found little, by measurement**: 0 gradients, 3 shadows (all load-bearing), 4 colour families. The saturated fills are chart series and status dots — data ink; desaturating them would cost distinguishability. The admin was already quiet in decoration; what it lacked was a weight ladder.
- **extract, what was left on purpose**: there is no `Card` component. Only the shell (`rounded-2xl border border-line bg-surface`) repeats; the padding, gap and layout differ twenty ways across ~30 inline uses, so a component would need a prop per axis. `CARD_SHELL` is composed by the 6 files that had already named the recipe locally; the inline literals stay literal, because template strings would make the classes ungreppable.
- **`DESIGN.md` is the brand reference now.** Generated from the real tokens: 38 colours, 8 type roles, 7 radii, 17 component token sets, plus `.impeccable/design.json` with the shadows, motion, tonal ramps and 8 self-contained component snippets for the live panel. The qualitative sections (creative north star, aesthetic philosophy, descriptive colour names) are **omitted, not invented** — you skipped that question, and `document`'s own rule is to ask rather than guess. Answer it and re-run the pass and they get written.
- The scan corrected one wrong number in the code: the night-surface focus ring is **6.9:1**, not the 7.4:1 the `globals.css` comment claimed. It clears 1.4.11 (3:1) either way.

## Open tasks
- **TDR-000944** (TGA, government, 5 variables) is still Received.
  - Values: Budget Number 7001894257, sender TGA, lengths 30/20/20/10/30 (STC caps every variable at 30).
  - It needs the pledge letter (خطاب التعهد) to be uploaded as the first step.
- Government requests TGA 940–943 and KKESH 870 have not been uploaded.
- TDR-000669 Qiddiya stays Received by the user's decision (STC only has the QiddiyaHR sender).
- 21 TGA requests are skipped by the script because they have a pledge letter or exceptions on file (27 Dec). One more TGA request needs the budget number in the sender's Unified number.
- Government senders that still need a budget number on the platform: EmaritTabuk, KKESH, INFATH, APD, KSU. Check NPA-Course's number too.
- TDR-005441 is wrongly rejected (its NTR belongs to TDR-005437). TDR-005554 and TDR-005555 were rejected as duplicate content. The user decides whether they go back to Received with new names.
- TDR-005387 and TDR-005388 are Completed on STC but «مُرسل» on the platform.
- TDR-007012: the user reports STC called it a duplicate. No other request with its name or text was found among the sender's 371 on either side, and its own NTR is Pending Approval. The exact STC message was not seen.
- SIDF: 33 requests could not be uploaded because the sender has no Advertising classification on STC (26 Dec).
- Not known: whether STC accepts a variable longer than 30 with a pledge letter.
- An idea to discuss later: save the pledge letters to OneDrive (Power Automate) so they can be attached in STC.

## STC upload rules (summary)
- Never decide a variable's max length yourself. The one exception is a Link variable: always 30.
- Never add text the client did not write. If a template needs it, do not upload it.
- If STC's Submit is rejected, stop that request and tell the user.
- Text / Text & Number → Letters & Numbers. Number → Numbers. Link → Link.
- Link variable: its name must be a valid `https://` link of at most 30 characters, copied from the link before the variable. Cut it at a `/`, never inside the domain; if the domain itself is too long, use a similar shorter link. Drop a port (`:8013`): STC refuses it. The message text does not change.
- Add a variable in this order: Add variable → type → length → name. Finish one before adding the next.
- A description over 160 characters is cut to 160.
- Awareness: the company name goes in STC's «Company Name» box, not in the message.
- Sender type Warning → Service classification.
- Pledge letter: only for a Service message of a government entity or bank with more than 5 variables (the old "more than 2 variables" rule is cancelled).
- At the end of the work: a formatted table of each request's status plus an Excel copy.
