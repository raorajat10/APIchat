# Director Dashboard: "Review" screens – spec (19 Dec 2026, v3)

Director ka order: Deepak sir ko dashboard par "on point" baat karni hai – Tushar (TL) se "meeting hui par close kyun nahi hui", Priyanshi (telecaller) se "kitni meeting fix ki, kis source se". Sab percentage ke saath.

**v3 (Director, 19 Dec): SHEET MEIN KOI NAYA COLUMN / DROPDOWN NAHI.** Team reason "Next Step" aur "Remarks" mein likhti hai aur Deepak sir ko muh se batati hai. Dashboard wahi text dikhaye aur khud shabd dekh kar group banaye. Competitor ka alag column nahi.

## Data (sirf read) – Tushar-TL_SalesSheet (1afewWxhvl5o48Ug-Chph59WmPxiBDeycdDk-nXeAzyk) → tab "Field Visits"
Header row 7, data row 8 se. Khaali row (Customer aur Lead ID dono khaali) chhodo.
A Visit Date (dd/mm/yyyy) · B Done By · C Lead ID · D Customer · E Mobile · F Area · G Type · H Lead Source · I Result · J kW · K Quote · L Advance · M Next Step · N Next Follow-up · O Follow-up Done · P Remarks · Q Telecaller (auto).

## Ginti ki paribhasha (isi se number milenge)
- **Meeting fix** = har row jiski Visit Date chuni hui tareekh mein hai.
- **Meeting hui** = Result in: Order, Quotation given, Thinking, Not interested.
- **Order** = Result "Order".
- **Hui par close nahi** = Result in: Quotation given, Thinking, Not interested.
- **No-show** = Result "No-show". **Result khaali** = Result blank.
- Close % = Order / Meeting hui.

Jaanch (Visit Date 01/12/2026 se 19/12/2026, 19 Dec shaam ka data):
48 meeting fix · 27 hui · 6 order · 21 hui par close nahi (Not interested 13, Thinking 5, Quotation 3) · 12 no-show · 9 result khaali.
Source: Cold calling 33 (4 order) · Meta ad 11 (0 order) · Google/Website 4 (2 order).
Telecaller (column Q): Priyanshi 31 (4 order, 10 no-show) · Bhoomika 17 (2 order).
"Done By" 34 mein khaali.
(Sheet roz badalti hai – number thode aage-peeche ho sakte hain; bada fark ho to batao.)

## Source kaise nikle
- Lead ID "META-" → Meta ad · "WEB-" → Google/Website · "WA-" → WhatsApp · "JGP-" → Cold calling
- Lead ID "RBH-" → Retail store · "REL-" → Relative · "REF-" → Referral
- Warna column H: Referral / Dealer / Walk-in / Inbound / Own contact (= Relative) → wahi

## Reason ka group – dashboard khud nikaale
Text = "Next Step" (M) + " " + "Remarks" (P), lowercase. Remarks mein se "[AD ...]" wala hissa aur "Telecaller: ..." wala hissa hata kar dekho (woh lead ki jaankari hai, reason nahi).
| Group | Shabd (koi ek mile) |
|---|---|
| Rate / price | rate, price, mehnga, mahanga, costly, discount, kam chahiye, kam chaiye, budget |
| Paisa / loan | financial, finance, loan, emi, paisa, paise, cash, advance |
| Decision maker | father, papa, husband, wife, beta, bhai, family, ghar wale, decision, puch kar, pooch kar |
| Sochne ka time | soch, think, baad mein, bad me, later, days later, call me, monday, next week, mahine |
| Doosri company | solar square, solarsquare, tata, adani, waaree, loom, doosri company, dusri company, already lag |
| Chhat / site / document | roof, chhat, area nahi, area nhi, shadow, chhaya, construction, document, meter |
| Product | dcr, non dcr, ndcr, brand, panel, inverter, extension, extent |
| Hamari taraf baaki | re visit, revisit, quotation bhej, quotation send, question sand, bhejna hai, share karna |
| Saaf nahi | upar ka koi shabd nahi mila (sirf "not interested" ya khaali) |
Ek lead mein do group milein to dono gino. % ke neeche likho: "shabdon se andaza – asli wajah list mein padho".

## Screen A – "TL Review" (Tushar ke saath baat)
Director tab ke andar naya button/section. Date: Aaj / Kal / Is hafte / Is mahine / from–to.
1. Ek line: Meetings fix N → **Hui M** → Order K → **Hui par close nahi X (X/M %)**. Alag chhote tile: No-show · Result khaali.
2. Laal patti: Result khaali · Done By khaali · Next Step + Remarks dono khaali · visit ko 3+ din aur Follow-up Done FALSE.
3. Source table: Meta, Google/Website, WhatsApp, Cold calling, Referral, Retail store, Relative → fix, hui, order, close %, kW, quote Rs.
4. "Kyun close nahi hui" – sirf X lead par: group ki ginti aur %, "Saaf nahi" laal.
5. **List (sabse zaruri hissa)** – sirf hui par close nahi: Customer, Source, kW, Quote, Result, **Next Step ka poora text, Remarks ka poora text**, group ka tag, Visit ko kitne din, Done By, Telecaller. Sort: quote value bada upar.
6. Field person-wise (column B): meetings hui, order %, "saaf nahi" kitni.

## Screen B – "Telecaller Review" (Priyanshi ke saath baat)
Data: telecaller ki sheet "Meri Calling" (jo dashboard pehle se padhta hai) + Field Visits column Q.
1. Calls · Connected % · Meetings fix · Meeting per 100 calls · Target ke saamne.
2. Meetings source-wise: Ads (Meta / Google / Website / WhatsApp), Cold calling, Referral, Relative, Retail store → ginti aur %.
3. Meeting ki quality (Field Visits se, column Q = us telecaller ka naam): hui %, no-show %, order %; Q1–Q5 bhare %.
4. Ad lead par speed: lead aane se pehli call tak kitne minute; 1 ghante se zyada wali ginti.
5. Latki hui: ad lead bina call · follow-up late.
6. Uski meetings jo "Decision maker" group mein giri – naam ke saath.
Telecaller chunne ka dropdown (abhi Priyanshi; Bhoomika purane data ke liye).

## Niyam
- Sirf read. Sheet mein kuch nahi likhna, koi column nahi jodna.
- Purane box wahi rahen; yeh 2 naye section.
- Reason sirf "hui par close nahi" par. No-show aur Result khaali kabhi reason ke % mein nahi.
- Har number par click → wahi list.
