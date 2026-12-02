# Sarvatra WhatsApp Desk

WhatsApp marketing, button-based auto-reply and site visit booking for Sarvatra Energy.

- **Inbox**: team chat room with stages, assignment, notes, 24-hour window guard.
- **Leads**: import qualified leads, opt-in tracking.
- **Campaigns**: approved Meta templates to opt-in leads only; weekly limit per lead, quiet hours (9 pm to 9 am IST), daily cap.
- **Auto-reply flow**: Area → Day → Time → Confirm, all buttons and lists. Free text hands over to the team.
- **Site visits**: every booking is saved, assigned to the TL and appended to a Google Sheet.
- **Team**: admin / manager / agent roles.

## Stack
Next.js (App Router, TypeScript), Tailwind CSS, Postgres (PGlite file database for local use), WhatsApp Cloud API, Google Sheets API.

## Run locally
```
cp .env.example .env.local   # set AUTH_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run dev
```
With no WhatsApp token the app runs in **test mode**: nothing is sent, and bot buttons in the inbox can be tapped to act as the customer.

`npx tsx scripts/simulate.ts` runs a full booking conversation against the real handler.

## Go live
1. Database: create a Postgres database and set `DATABASE_URL`. Tables are created on first start.
2. Meta: a system-user token with `whatsapp_business_messaging`, the phone number ID and the app secret go in the `WHATSAPP_*` variables.
3. Webhook: in the Meta app, set the callback URL to `https://<domain>/api/webhooks/whatsapp`, the verify token to `WHATSAPP_VERIFY_TOKEN`, and subscribe to `messages`.
4. Sheet: share the visits sheet with the service account email; header row: Booked at, Name, Mobile, Area, Visit date, Slot, Status, Owner, Source, Visit ID.
5. Scheduler: call `GET /api/cron/campaigns` every minute with `Authorization: Bearer $CRON_SECRET` (Vercel Hobby crons run only once a day: use cron-job.org or Vercel Pro).
6. Templates: set `WHATSAPP_WABA_ID` so the Campaigns screen lists approved templates.
7. Monitoring: point an uptime monitor at `GET /api/health` (503 when the database is down).

## Checks
`npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`. GitHub Actions runs them on every push.
