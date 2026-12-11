# CLAUDE.md — Template Definition Requests

## About the project
- A platform where clients submit SMS template definition requests (TDR-000NNN). The team reviews each request and uploads it to the STC portal (sms.stc.com.sa).
- Production: https://template.codemeld.io (Vercel).
- Stack: Next.js 16.4, React 19.3, Prisma 7 (PostgreSQL), Resend for email, ExcelJS, jose (JWT). Two languages: Arabic and English.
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
- Admin charts: server-rendered SVG. Animations are CSS classes in `globals.css` (`dash-*`), with a `prefers-reduced-motion` override.

## What was built recently (Dec 2026)
| Commit | Change |
|---|---|
| f57ed57 | Admin uploads requests for a client by Excel (`/admin/upload`), with `notifyEmail` and `sendEmail` |
| 97a86b9 | Manual entry on behalf of a client goes through the client's own pages (on-behalf mode, with a yellow banner) |
| ea5928f | AI check fix: structured output through a forced tool call (`VERDICT_TOOL`) plus one retry |
| d8051d4 | Alphanumeric renamed to "Text & Number" in the forms and in Excel |
| 3136a1b → d227785 | Admin dashboard `/admin/dashboard` (the admin home page): tabs, Excel export, client filter, animations, client adoption report |
| b49ef70 | Activity log `AppLog` + error pages + viewer under Settings → سجل التشغيل (super admin only, 90-day retention) |

## Migrations waiting for the user to apply
- `20261210010000_admin_request_upload`
- `20261210020000_app_logs`

## Not yet tested on production
- On-behalf mode and the admin upload section.
- The AI structured-output fix.
- The "Text & Number" rename.
- Dashboard phases 2 and 3, the tabs and the animations.
- The activity log and the error pages.
- The login choice screen (email or SMS).

## Open tasks
- **TDR-000944** (TGA, government, 5 variables) is still Received.
  - Values: Budget Number 7001894257, sender TGA, lengths 30/20/20/10/30 (STC caps every variable at 30).
  - It needs the pledge letter (خطاب التعهد) to be uploaded as the first step.
- Government requests TGA 940–943 and KKESH 870 have not been uploaded.
- TDR-000669 Qiddiya stays Received by the user's decision (STC only has the QiddiyaHR sender).
- An idea to discuss later: save the pledge letters to OneDrive (Power Automate) so they can be attached in STC.

## STC upload rules (summary)
- Never decide a variable's max length yourself.
- If STC's Submit is rejected, stop that request and tell the user.
- Text / Text & Number → Letters & Numbers. Number → Numbers. Link → Link, and the sample must start with the link base.
- Sender type Warning → Service classification.
- More than 2 variables → upload the pledge letter as the first step.
- At the end of the work: a formatted table of each request's status plus an Excel copy.
