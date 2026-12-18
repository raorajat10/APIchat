# Sarvatra WhatsApp Desk

Read this first. It is the full context for this project.

## Who and why
- Owner: director of Sarvatra Energy Pvt Ltd, a rooftop solar company in Jaipur (B2C and B2B).
- He is not a programmer. **Reply to him in simple Hinglish**, short and direct. Say plainly what is done, what is not, and what he must do himself.
- Goal: the company's own WhatsApp API software, replacing the paid Goforsys panel (wa.goforsys.com). It sends approved marketing templates to qualified leads, runs a button-based auto-reply flow that books a free site visit, puts each booking in a Google Sheet, and gives the team a chat room.
- Team that will use it: telecallers (agents), Tushar (team leader, owns site visits), Deepak (manager), the director (admin).

## What the product does
1. **Leads**: import qualified leads (paste from a sheet), track opt-in.
2. **Campaigns**: send a Meta-approved template to opt-in leads only.
3. **Auto-reply flow** (buttons and lists only, no keyword triggers):
   - Template buttons: "साइट विज़िट बुक करें", "और जानकारी", "हाँ, कॉल करें", "अभी नहीं".
   - Visit: Area (list) → Day (list, starts tomorrow) → Time slot (buttons) → Confirm → visit saved, appended to Google Sheet, stage "Visit booked", assigned to the visit owner, chat flagged "Jawab baaki".
   - Info: Subsidy / Loan-EMI / Savings, each answer ends with a visit button.
   - Any free text = hand over to a person (one acknowledgement, then silent). STOP = opt-out.
4. **Inbox**: team chat room with stage, assignment, notes, star, close, snooze, 24-hour window guard.
5. **Site visits**: list, owner, status, Sheet sync.
6. **Team**: admin / manager / agent roles. Admin: everything. Agent: dashboard, inbox, leads, visits (no import, no export). Manager (owner's rule 11 Dec 2026): only the Dashboard, the Inbox (full use: read, reply, notes, stage, files), Leads (view) and Site visits (view, change status, Sheet retry), plus CSV of leads and visits; everything else is locked (API: `route(fn, "agent", { manager: true })` is the only way a manager gets in; screens: `NAV` roles in `Shell.tsx`). Campaigns, auto campaign, flow, templates, lead import, quick-reply edits: admin only.

## Stack
- Next.js 16 (App Router, TypeScript), React 19, Tailwind CSS 4. **This Next.js version has breaking changes; read `node_modules/next/dist/docs/` before using an API you are unsure of** (see AGENTS.md).
- Database: Postgres through a tiny wrapper in `src/db/index.ts` (raw SQL, no ORM). With no `DATABASE_URL` it uses PGlite (a file or in-memory Postgres) so the app runs locally with no server.
- WhatsApp Cloud API called directly (`src/lib/whatsapp.ts`). With no `WHATSAPP_TOKEN` it is in **dry-run / test mode**: nothing is sent, fake message ids are returned.
- Google Sheets through a service account (`src/lib/sheets.ts`).
- Auth: email + password (bcrypt), JWT session cookie (`src/lib/auth.ts`).

## Map of the code
- `src/db/migrations.ts`: versioned SQL. **Add a new entry at the end; never edit an applied one.**
- `src/lib/flow.ts`: the flow engine. Pure function `runFlow(config, state, input)` → next state, replies, effects.
- `src/lib/inbound.ts`: webhook processing (idempotent on WhatsApp message id), applies flow effects, Sheet sync.
- `src/lib/limits.ts`: `botGuard()`, the one place where per-contact bot limits are checked before the flow runs (brochure reminder, old info topics, bookings, reschedules, callback, hand-over, double tap, 12/24h and 25/7d caps, STOP). Only `sent_by = 'bot'` messages count. Limits live in `settings.ts` (`DEFAULT_LIMITS`) and are editable on the Flow page; a blocked reply is logged as event `bot_limited` and shown in the inbox.
- `src/lib/messaging.ts`: `sendToContact` (enforces the 24-hour window for non-template messages), helpers.
- `src/lib/campaigns.ts`: eligibility rules and `campaignTick` (batch sender).
- `src/lib/settings.ts`: flow config defaults (areas, slots, all bot texts) stored in the `settings` table.
- `src/lib/api.ts`: `route()` wrapper for API handlers (login, role, JSON, errors).
- `src/app/api/**`: route handlers. `src/app/(app)/**`: screens. `src/components/ui.tsx`, `Shell.tsx`: shared UI.
- `src/lib/leads.ts`: bulk lead import (chunks of 500, one row per number).
- `src/app/api/templates`: approved templates from Meta (needs `WHATSAPP_WABA_ID`). `api/media/[id]`: streams a file a customer sent. `api/canned`: inbox quick replies. `api/health`: uptime check.
- `scripts/simulate.ts`: end-to-end booking conversation against the real handler.
- `src/lib/sheetLeads.ts`: reads the telecallers' Google Sheets (tabs "Meri Calling", "Website Leads", "DNC"; read-only, service account) and `qualify()` decides who is a qualified lead (no such column exists; see the comment there).
- `src/lib/autoCampaign.ts`: daily auto campaign (`autoTick`, run from `kickCampaigns` and the cron route); settings key `auto_campaign`, table `auto_runs`; screen `/auto`.
- `scripts/test-auto.ts`: sheet qualification, morning/evening runs, retargeting, engaged weekly limit.
- `scripts/test-campaigns.ts`: campaign rules (no opted-out / wrong number, quiet hours, weekly limit, crash recovery, Meta 131050 opt-out, bulk import).
- `.github/workflows/ci.yml`: type-check, lint, `npm test`, build on every push.

## Rules that must not be weakened
- Marketing templates go to every lead **except "Opted out" (STOP, Meta 131050) and "Wrong number"**. Opt-in is NOT required: the owner decided this on 9 Dec 2026 after being told the risk (blocks/reports lower the number's quality rating and limits). Never send to "Opted out" or "Wrong number".
- Max 2 campaign messages per lead per 7 days (4 for a lead who wrote or pressed a button in the last 30 days, owner's rule 9 Dec 2026); no sends 21:00 to 09:00 IST; daily cap; batches of 20.
- Free-form messages only inside 24 hours of the customer's last message.
- Webhook POST must verify `X-Hub-Signature-256`; always answer 200 after verification.
- Campaign daily cap and weekly limit are counted from `messages.sent_by LIKE 'campaign:%'`, so deleting a campaign never resets them.
- `/api/dev/simulate` works only in dry-run mode.
- Never put secrets in code or in git. `.env.local` is ignored; `.env.example` lists the variables. The owner enters passwords, tokens and keys himself.
- Do not claim marketing facts the owner has not confirmed (prices, subsidy amounts, customer counts).

## Commands
```
npm install
npm run dev            # needs .env.local with AUTH_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npx tsc --noEmit
npm run lint
npm run build
npm test                      # both scripts must print RESULT: PASS
```
Run type-check, lint and the simulation after every change.

## Status (2 Dec 2026)
Done and tested in test mode: everything listed above, including snooze and CSV export.

Production hardening (2 Dec 2026): DB-backed login limit, migration lock, stuck-batch recovery (`claimed_at`), Meta 131050 → opt-out, Sheet sync after the webhook response (`after()`), batched lead import, security headers, `/api/health`, CI. Features added: template list from Meta + template variables in the campaign form, inbound media viewer (bill photos, PDFs, voice notes), inbox quick replies (managed on the Flow page).

Bot limits (4 Dec 2026): per-contact limits on auto messages, one active booking per contact with "समय बदलें" (reschedule, max 2), auto-message counts on the dashboard, campaign Edit / Delete, Cancel confirm, area filter in the eligible count.

Brochure (4 Dec 2026): "और जानकारी" no longer shows the subsidy / loan / savings menu. First press sends one interactive message with the PDF `public/sarvatra-brochure-hindi.pdf` as document header and the buttons "साइट विज़िट बुक करें" / "कॉल करवाएँ"; it sets `contacts.brochure_sent_at` (migration 6, only after WhatsApp accepted the send), moves New/Qualified to Interested and logs event `brochure_sent` (shown in the chat as "Brochure bheja"). Second press: one reminder ever; after that silence (`bot_limited`). Once the brochure is sent, no bot message shows "और जानकारी". Leads page and CSV have a Brochure column; the campaign form filters by brochure sent / not sent. Brochure link is editable on the Flow page (empty = `APP_URL` + the PDF).

Live since 3 Dec 2026: WhatsApp connected (app "Sarvatra ApI Desk", WABA 3070878869934122, webhook on Vercel, Meta Graph v27.0). Meta error 131070 ("another app is controlling this thread") meant another app (Zapier for WABA) owned the chat thread.

Not done yet:
- Real WhatsApp, real Postgres and real Google Sheet have never been connected or tested.
- Deployment (planned: GitHub repo `raorajat10/APIchat` → Vercel, Postgres on Neon or Supabase, a once-a-minute scheduler calling `GET /api/cron/campaigns` with `Authorization: Bearer $CRON_SECRET`). Vercel Hobby cron runs only daily, so use cron-job.org (free) or Vercel Pro.
- `WHATSAPP_API_VERSION` defaults to v21.0; set it to the current Graph API version at go-live.
- Subsidy text in `settings.ts` (₹78,000 PM Surya Ghar) needs the owner's confirmation.
- Features still open, in suggested order: send media (image/PDF) from the inbox, drip sequences, Facebook Lead Ads intake, teams.
- A new Meta template with the button "साइट विज़िट बुक करें" (the existing draft `sarvatra_zero_investment` has "हाँ, कॉल करें" / "अभी नहीं").

Known facts:
- WhatsApp number +91 82335 55060, WABA 3070878869934122. It is also connected to Goforsys and to two Zapier workflows ("Sarvatra WA Panel: ..."); those Zapier workflows must be turned off when this app's webhook goes live.
- Project folder is inside OneDrive; `node_modules` there can slow the laptop.
- Brand colours: blue #1860A8, red #D8222A, yellow #F0C018. Logo: `public/logo.png` (transparent; never put a background behind it).

Campaign ticks (5 Dec 2026): the app moves running campaigns on by itself through `kickCampaigns()` in `src/lib/campaigns.ts`, which runs at most once a minute (claimed through the `settings` key `campaign_tick_at`). It is called after every WhatsApp webhook, from the inbox polling (`GET /api/chats`) and right away on Start. The GitHub workflow `campaign-scheduler.yml` (every 10 min, often late) is only a backup and needs the repo secret `CRON_SECRET` equal to Vercel's.

"Hi" welcome + auto campaign (9 Dec 2026, not deployed yet): a customer's first typed message ("Hi") gets the approved template `sarvatra_visit_zero_investment` (poster + "साइट विज़िट बुक करें" / "और जानकारी" / "अभी नहीं"); after the brochure, the same poster as a free interactive message. Opt-in is no longer required for campaigns (owner's decision). Auto campaign (/auto, off until switched on): 09:30 IST up to 100 qualified leads from the telecallers' sheets (Bhoomika, Priyanshi) get template A, 19:00 the same leads get its partner B; fresh leads first, then retargeting after 7 days (3 if engaged), leads older than 30 days only if interested; each run takes the template pair the leads have seen least. Needs GOOGLE_SERVICE_ACCOUNT_EMAIL / GOOGLE_PRIVATE_KEY on Vercel and each sheet shared (Viewer) with that email. Template → poster mapping in `DEFAULT_AUTO` is a best guess (only zero_paisa_solar → wa_poster_zero_investment.jpg is confirmed).

RCS (11 Dec 2026, OFF by default; provider Authkey, adapter `authkeyProvider` in rcs.ts, chosen on /rcs; "none" = dry-run): `src/lib/rcs.ts` (RcsProvider adapter, buttons, `rcsTick`), page `/rcs` (manager + admin), `api/rcs`, `api/webhooks/rcs` (header `x-rcs-webhook-secret`), migration 8 (only new columns: `campaigns.rcs`, `campaign_recipients.rcs_*`). Rules: WhatsApp must never notice RCS. `campaignTick` is untouched; `rcsTickSafe()` runs only from `/api/cron/campaigns` after the WhatsApp tick, never throws, max 5 s / 20 messages, 4 s per provider call. RCS writes no `messages` rows, so no WhatsApp limit or count includes it. Modes: fallback (WhatsApp failed), evening (auto campaign evening slot; the evening WhatsApp stops only with "shaam ka WhatsApp band", mirrored as `auto_campaign.rcsEveningOnly`), both. Only WhatsApp messages after `rcs.since` (set when RCS is switched on / mode changed) and within 48 h get RCS. No RCS 21:00-09:00, never to Opted out / Wrong number, max 1 per lead per day, skipped if the WhatsApp template has no RCS pair. Inbound text ending "(R<campaignId>)" = came from RCS: source "RCS", event `rcs_click`, recipient "clicked"; the bot still treats it as free text (welcome). Test: `scripts/test-rcs.ts`.

Authkey (11 Dec 2026): POST https://console.authkey.io/restapi/bulkrcs_json.php, one message per request, dest = 10 digits (no 91), authkey = RCS_API_KEY, sender = RCS_AGENT_ID, no SMS/WhatsApp fallback. Poster, text and buttons are inside the Authkey template, so each pair has templates default / no-WhatsApp (131026) / website-first (A/B group B); optional template variable `trackingVar` carries "R<campaignId>". Failure answer {status:"failure", code, Message|desc} -> rcs_error "code: text". The success shape is not documented: the first 5 requests per server are logged (authkey and number hidden) and the id is looked up under LogID / message_id / id; check the Vercel log after the first real send and fix `findId` in rcs.ts if needed. Webhook: Authkey cannot send headers, so `/api/webhooks/rcs?token=<RCS_WEBHOOK_SECRET>` (GET or POST), fields Mobile / Status / Log ID read in several spellings; the first 5 calls are logged (token hidden; counter in settings `rcs_webhook_logged`). "Test bhejein" on /rcs = `/api/rcs/test` (works while RCS is off). The "Rcs Conversation" channel (customer replies) is not handled yet.

Director dashboard (12 Dec 2026, not deployed yet): screen `/director` (nav "Director", admin + manager; the API also checks settings key `director`.access = allowed manager ids, empty = every manager) for Deepak ji. `src/lib/director.ts` reads, READ-ONLY through the service account: each telecaller's "Meri Calling" (Charu, Bhoomika, Priyanshi by default), Tushar-TL_SalesSheet tabs "Field Visits" + "Pipeline", Sarvatra Loan Manager (DB) tabs "Loans" + "Payments", and an optional Complaint Desk sheet (any of tabs Complaints / Sheet1 / Tickets with a "Status" column); plus WhatsApp numbers from this DB. Every sheet must be shared (Viewer) with the service account. Whole report cached 4 min in settings `director_cache` ("↻ Abhi update" = `?fresh=1`); the page refreshes every 5 min. Owner wants everything as line charts: `src/components/LineChart.tsx` (dependency-free SVG, one y-axis, max 4 series, legend + end labels, hover/touch tooltip, `null` = line stops) and `FlowLine` (month funnel Calls → Connected → Qualified → Meeting → Visit → Quotation → Order, weakest % in red). Admin "⚙ Settings" on the page: sheet links, telecaller daily targets (default 120/60/10/5), who may see it. Test: `scripts/test-director.ts`.

Ads analysis (12 Dec 2026): `src/lib/ads.ts` (pure) + section "5. Ads" on /director. Ad leads = "Sarvatra – Website Leads" sheet (settings `director`.adsSheet; Google ad / website) + each telecaller sheet's "Website Leads" tab (Meta ad (A1/B2)); one lead per mobile (first touch), test/duplicate rows dropped, Galat/Kamzor = junk. Matched by last 10 digits to all "Meri Calling" rows (called/connected/qualified/meeting) and Field Visits (visit/order/kW). Spend = "Ad Spend" tab of that sheet (Date | Platform Meta/Google | Campaign / Ad | Spend (Rs) | Clicks | Impressions | Note), filled every day at 9:15 AM IST by the Zapier workflow "Sarvatra Ads Spend to Sheet (daily)" (https://zapier.com/workflow/01a269b1-2b8a-7a3e-a8c5-34fa5173d305; Meta ad-level via Graph insights on the Facebook Lead Ads connection, Google Ads campaign-level via Create Report; skips rows already present; manual run with {"days":30} backfills). Meta ad names start with the lead-form tag ("A1 – Reel ...") so spend joins the ad-wise rows (`spendKey`). Shows funnel, per-source cost per lead / meeting / order, speed to first call, 30-day lead + spend lines, ad-wise rows, uncalled ad leads (alert after 1 day). That sheet must also be shared (Viewer) with the service account.

Sheet cache (12 Dec 2026): every sheet read on /director goes through `readTabsCached` (director.ts). It asks Drive for the file's `modifiedTime` (`sheetModifiedTime` in sheets.ts, scope drive.metadata.readonly) and reuses the last read (memory, then settings key `sheetcache:<id>:<tabs>`) while the time is unchanged and it is the same IST day; otherwise it reads the sheet again. If Drive does not answer, it always reads. The page header shows how many sheets were read vs taken from cache.

Sheet sources (12 Dec 2026): `src/lib/teamSheets.ts` holds the one telecaller list (`TELECALLER_SHEETS`: Charu, Bhoomika, Priyanshi) and the main "Sarvatra – Website Leads" sheet id; director.ts and autoCampaign.ts both start from it (getAutoSettings always adds the shared list to /auto's saved sheets). `syncAllSheets` (autoCampaign.ts) reads the telecaller sheets, then the main sheet's "Website Leads" tab (id = settings `director`.adsSheet): a number found in no telecaller sheet goes through qualify() as a website lead with all telecallers' DNC tabs; the telecaller's verdict always wins (those numbers are skipped, and the upsert never overwrites a lead whose `telecaller` is a telecaller). Main-sheet leads get telecaller "Website Leads"; Status "Galat number" = Wrong number, "Duplicate" rows skipped. A sheet that cannot be read gives an error row with a plain share hint (`sheetErrorHint`), never stops the campaign; the last sync is kept in settings `auto_sheet_sync` and shown in red on /auto.

Auto campaign fail rules (14 Dec 2026): bug fixed where failed campaign messages did not count, so never-delivered numbers were picked first every morning. `src/lib/failRules.ts` (`FAIL_CTES`, `markNoWhatsapp`) reads `messages.error` of campaign messages: 131026 "undeliverable" 2 times in a row (no delivery / customer message in between) = out of the auto campaign 60 days + mark `contacts.no_whatsapp_at` ("WhatsApp nahi" badge on Leads; stage unchanged; set from the status webhook and each morning run); 131049 "healthy ecosystem" = 7 days, 3 in a row = 30 days; 130472 / 131000 / anything else = 3 days. `planLeads()` (autoCampaign.ts) puts never-tried leads first, failed-retry leads after other retargets, and returns fresh / retarget / held counts, saved in `auto_runs.stats` (migration 9) and shown on /auto. Only the auto campaign's pick changed: campaignTick, manual campaigns and RCS are untouched (RCS fallback still gets failed 131026 rows within 48 h). Tests: `failRules()` in `scripts/test-auto.ts`.

Ads week-wise box (17 Dec 2026): "Ads ka hisaab: hafta-vaar" under section 5 on /director, admin only (`WeeklyAds.tsx`). `adsReport` now also keeps per-lead `facts` (telecaller = first caller / tab owner / "Transferred to", meeting date, Field Visits entry / empty Result / consultant) and `spendFacts`; they stay in the server cache and `/api/director` strips them. `weeklyAds(facts, spendFacts, from, to, today)` (pure, ads.ts) gives Mon–Sun weeks (newest first, Kul line), views Sab / Meta / Google, ₹ trend vs last week, and the "Ad ki kamzori" / "Team ki susti" lists. Cohort rule: a lead and its meeting / visit / order count in the week the lead arrived; weeks whose last day is under 21 days old are marked "pak raha hai". All thresholds in `ADS_RULES`. API: `/api/director?from=&to=` (adds `weekly`), `&part=weekly` returns only the box; range kept in the page URL. Tests in `scripts/test-director.ts`.

Tushar's ad leads (17 Dec 2026): the Sales sheet's "Website Leads" tab (calling columns like "Meri Calling", header row 6, column Z "Source · Kiski sheet mein") is read with Field Visits / Pipeline. It goes into `callingByMobile` as one more calling source (by = "Tushar") and into `adsReport` as `callingLeadTabs` (`parseCallingLeads`: META-nn = Meta, WEB-nn = Google / Website from column Z or Remarks; date = Assigned Date or the Remarks "[AD ... dd/mm hh:mm]" stamp). Its leads count only when the number is in no other lead tab. In every calling source a filled "Visit / Meeting Date" now also counts as meeting fixed.

Ads count fix + "Data ki jaanch" (18 Dec 2026): every lead tab (main "Website Leads", each telecaller's "Website Leads", Tushar's tab) is parsed the same way and `mergeLeads` (ads.ts) keeps one lead per person: same mobile (`leadMobile`: a real Indian mobile, "17877702555" = wrong number, dropped), or same Lead ID AND same first name (mobile typo). Same Lead ID on a different person is NOT merged: telecaller dialers number META-nn on their own (Priyanshi's META-043..047 of 17–18 Dec are other people than Tushar's), shown as "ID clash". Lead date = arrival: "Received" > Remarks note (`arrivalFromRemarks`: "[AD ... dd/mm]", "Meta ad lead 21/11", "Meta form 28 Nov 9:55 AM"; call notes like "26/11: NI" ignored) > Assigned Date; a "Duplicate" row's Received also counts as that number's arrival. Order kW (`orderKw`, also the sales tile): Field Visits "System Size (kW)" column, else Pipeline kW (same mobile), else "5 kw" in Next Step / Result / Remarks. `adsReport().check` + `DirectorReport.sheets` feed the "Data ki jaanch" strip on top of /director (`DataCheck` in page.tsx): dashboard leads vs Tushar's tab rows (red if different, with the names missing from his tab), skipped rows by reason, spend last day + missing days per platform (Google has none on Sundays so far), each sheet's read time / failure, Field Visits without Result / orders without kW. Real data 18 Dec: 98 leads = Tushar's 90 + 8 of 17–18 Dec not yet in his tab; 24 leads (Priyanshi's 23–24 Nov batch) have only an Assigned Date.

"Ads ka Paisa" box (18 Dec 2026, admin only): section above "5. Ads" on /director (`AdsMoney.tsx`), from `src/lib/adsMoney.ts` (pure, `adsMoney()`), read-only from the Website Leads sheet's tabs "Ads Ledger" (Date | Platform | Ad set / Campaign | Ad | Spend (Rs) | Impressions | Clicks | Leads | Cost per lead | Updated (IST); one row per day per ad, Google per campaign) and "Ads Changes Log" (Date | Time | Platform | Kya badla | Kyun | Kisne | Budget asar (Rs/din) | Result check kab). Read together with "Website Leads" / "Ad Spend" in one call; stored as `DirectorReport.adsMoney`, stripped for managers in `/api/director`. Leads there are what Meta / Google report, not the sheet leads. Shows: today so far / yesterday / last 7 full days (₹/lead vs the 7 before) / month / all; 30-day spend and leads lines (today's point is the partial value only when the ledger has a row for today, otherwise null, never 0; null before a platform's first ledger day); ad-wise last 7 full days ("waste" = ₹300+ and 0 leads, "best" = lowest ₹/lead with 3+ leads, `MONEY_RULES`); each change with 3 full days before vs after for its platforms ("Google RBH" / "Zapier" are not in the ledger) and a red mark once its result check date has come. Spec file `claude/ads-money-dashboard-spec.md` was not in the repo when this was built; the box follows the tabs as they are.
