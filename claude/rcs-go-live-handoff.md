# RCS chalu karna – handoff (23 Dec 2026)

## Haal
- Authkey par brand "Sarvatra Energy" **Approved** (23 Dec). Bot: "Sarvatra Energy PROMO" (promotional).
- Vercel env: `RCS_API_KEY`, `RCS_WEBHOOK_SECRET` pehle se; **`RCS_AGENT_ID` Director ne 23 Dec ko daal diya** (Authkey ka Sender/Bot ID). Value kabhi log ya chat mein mat chhapo.
- Authkey balance sirf Rs 100 (rich message 35 paise). Pack abhi nahi kharida. Isliye pehle sirf TEST.
- RCS template abhi ek bhi nahi. Template Authkey dashboard mein banta hai (chat wala Claude banayega, Director ke "haan" par) aur alag se approve hota hai. Approve hone par uska **Template ID** milega.

## Authkey API (jo adapter src/lib/rcs.ts mein hai)
POST https://console.authkey.io/restapi/bulkrcs_json.php
Body: { version:"1.0", authkey, encrpt:"0", template_id, country_code:"91", is_unicode:0,
        sender:<RCS_AGENT_ID>, messages:[{ dest:["10-digit"], param:{} }] }
Webhook: /api/webhooks/rcs?token=<RCS_WEBHOOK_SECRET>

## Kaam
1. **Jaanch, kuch bhejna nahi:** deploy ke baad `/api/health` mein `rcs_configured: true` aana chahiye. Na aaye to batao kaunsa env nahi mil raha (naam, value nahi).
2. **RCS tab (/rcs):** 
   - Upar haal: Configured haan/nahi · Authkey balance (API se mile to) · aakhri webhook kab aaya.
   - Template list: Admin Authkey ka Template ID + naam + kis WhatsApp template ka jodi hai, haath se jod sake (template Authkey mein bante hain, yahan sirf ID darj hoti hai).
   - **"Test bhejo"**: ek number + ek template ID → ek message. Sirf admin. Result (accepted / error ka poora text) screen par.
3. **Webhook:** delivered / read / failed / customer ka reply DB mein aaye aur RCS tab mein dikhe. Token galat ho to 401. Authkey ke webhook ka asli payload pehle test message se log karke dekho, phir parse pakka karo.
4. **Campaign ke saath RCS (abhi BAND rakho):** setting "RCS bhi bhejo" default OFF. ON hone par bhi:
   - sirf wahi number jinhe us campaign mein WhatsApp gaya,
   - sirf approved RCS template ID ho to,
   - roz ki seema (setting, default 50) – balance bachane ke liye,
   - RCS fail ho to WhatsApp campaign par koi asar nahi (alag try/catch, alag queue).
5. **Kharcha:** RCS tab mein aaj / is mahine kitne bheje × 0.35 = andaza Rs.

## Sakht niyam
- WhatsApp auto campaign (9:30 subah / 7 shaam) ko haath mat lagao. RCS ka koi bhi error use rok na sake.
- Bina Director ke "haan" ke koi asli customer ko RCS nahi. Abhi sirf test number.
- STOP / DNC / "अभी नहीं" wale number ko RCS bhi nahi.
- Raat 9 se subah 9 koi RCS nahi.

## Deploy se pehle batao
- rcs_configured true hua ya nahi
- Test bhejne ka button kahan hai
- Webhook URL kya hai (token ke bina) – Authkey mein yahi darj karna hai
- "RCS bhi bhejo" OFF hai, iska saboot

## Saath mein baaki kaam (alag commit)
`claude/wa-leads-to-dialer-handoff.md` abhi bana nahi (WhatsApp par interest dikhane wali lead Priyanshi ke dialer tak nahi pahunchti). RCS ke baad ise bhi banao.
