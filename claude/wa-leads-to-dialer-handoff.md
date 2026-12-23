# WhatsApp Desk → Priyanshi ka dialer/sheet: lead push (#105) – 21 Dec 2026

## Dikkat
WhatsApp par jo customer interest dikhata hai (button dabata hai, visit book karta hai, khud message likhta hai) woh sirf WhatsApp Desk ke Inbox mein rehta hai. Kisi sheet mein nahi jaata, telecaller ko pata nahi chalta.
Jaanch (21 Dec): Priyanshi ki sheet "Website Leads" tab mein Source "WhatsApp API" ki 0 row; "Meri Calling" mein WA- ID ki 0 line.
Dialer ka hissa 17 Dec se taiyar hai (web app action `wa_lead`). Sirf is repo ka hissa baaki hai.

## Kya banana hai
`src/lib/dialerLead.ts`:

```ts
export async function pushToDialer(p: {
  mobile: string; name?: string;
  event: "hot" | "visit" | "info" | "text"; text?: string;
}) {
  const url = process.env.DIALER_URL, secret = process.env.WA_LEAD_SECRET;
  if (!url || !secret) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ action: "wa_lead", secret, ...p }),
      redirect: "follow",
    });
  } catch (e) { console.error("dialer push failed", e); } // customer ka reply kabhi mat roko
}
```

Webhook / flow (`src/lib/flow.ts`) mein, customer ke reply ke baad (await mat karo jahan reply late ho):
| Customer ne kya kiya | event |
|---|---|
| "हाँ, कॉल करें" jaisa call button | `hot` |
| "साइट विज़िट बुक करें" dabaya, ya visit book poori hui | `visit` (book hone par text mein area + din + slot) |
| "और जानकारी" | `info` |
| Khud likha message (needs_human) | `text` + `text` = message |
| "अभी नहीं" / STOP | kuch mat bhejo |

- `mobile` = wa_id (dialer khud 10 digit karta hai), `name` = WhatsApp profile name.
- Ek number ke kai event: dialer duplicate pakadta hai, nayi line nahi banti. Phir bhi ek number + ek event din mein ek hi baar bhejo.
- Secret kabhi log mat karo.

## Health
`/api/health` mein `dialer_configured: true/false` jodo (dono env hon to true).

## Purani lead (backfill)
9 Dec se ab tak jin contacts ka stage Interested / Visit booked / needs_human hai, unke liye ek admin-only route `POST /api/admin/dialer-backfill` (dry-run pehle: kitni jayengi, list dikhao). Director ke "haan" ke baad hi asli chalana.

## Vercel env (Director khud daalenge – chat mein paste nahi)
- `DIALER_URL` = dialer web app ka URL (bina `?p=agent`)
- `WA_LEAD_SECRET` = Apps Script (telecallerDashboard) → Project Settings → Script properties → `waLeadSecret`

## Jaanch
1. Env ke bina: kuch nahi toot-ta, health false.
2. Test number se "और जानकारी" dabao → Priyanshi ki "Website Leads" tab mein Source "WhatsApp API" ki row, phir "Meri Calling" mein WA-0xx.
3. Wahi number dobara → nayi line nahi.
4. "अभी नहीं" → kuch nahi jaata.
