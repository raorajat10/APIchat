# Director dashboard – "5. Ads: Meta + Google": number par click → wahi leads khulein (28 Dec 2026)

## Director ka order
Section 5 ke funnel mein jo number dikhte hain, har ek par click karte hi wahi leads ki list khulni chahiye:
Ad leads (204) · kamzor/galat (78) · Call hui (198) · Connected (121) · Qualified (86) · Meeting / visit (64) · Order (10) · "4 kW khaali".
Abhi sirf ginti dikhti hai, naam nahi – Deepak sir poochh nahi paate "yeh 10 order kaun hain", "yeh 6 kis par call nahi hui".

## Kya banana hai
1. Funnel ka har tile clickable (cursor pointer, hover par halka rang, chhota "list dekho" hint).
2. Click → usi page par neeche (ya side drawer mein) list khule. Dobara click → band. Ek samay ek hi list.
3. List mein WAHI leads hon jo us number mein gini gayi hain. List ki ginti = tile ka number, hamesha. (Ek hi function se dono nikaalo – alag-alag query mat likho, warna number alag aayenge.)
4. **"Beech ka fark" bhi clickable:** do tile ke beech jo girti hain, woh sabse kaam ki list hai:
   - Ad leads → Call hui: "Call NAHI hui" (204 − 198 = 6)
   - Call hui → Connected: "Phone nahi utha" (77)
   - Connected → Qualified: "Baat hui par qualified nahi" (35)
   - Qualified → Meeting: "Qualified par meeting nahi" (22)
   - Meeting → Order: "Meeting hui par order nahi" (54)
   Arrow / % par click → yeh list.
5. Section ke doosre number bhi: Meta / Google / Website card ke leads, meetings, orders; "jin ad leads ko call nahi hui"; ad-wise list ki har row (A1, A5, AS8…) → us ad ki leads.

## List ke column
Lead aayi (tareekh + samay) · Naam · Mobile · Source (Meta / Google / Website) · Ad ka naam (A5, AS8…) · Bill · Area · Kiski sheet (Priyanshi / Tushar…) · Call hui? (kitni try, aakhri call kab) · Outcome · Lead Status · Meeting / visit date · Kaun gaya · Result · kW · Quote · Next Step / Remarks (poora text).
- "kamzor/galat" list mein ek column: kyun kamzor (Jaipur ke bahar / kiraye ka ghar / bill kam / galat number / duplicate).
- "kW khaali" list: sirf wo order jinme System Size khaali hai.
- Mobile par click → tel: link. Naam ke saath WhatsApp Desk ki chat ka link ho to woh bhi.

## Suvidhaein
- Upar search (naam / mobile) aur source filter.
- Column par click → sort. Default: nayi lead upar.
- "CSV download" – wahi list.
- Upar likha ho: "Call hui – 198 lead · 20 Nov se aaj tak" (jo date range chuni hai wahi).
- Mobile screen par bhi chale (table side-scroll).

## Niyam
- Sirf read. Sheet mein kuch nahi likhna.
- Date range wahi jo section mein chuni hai.
- Ek lead = ek insaan (mobile se), jaisa abhi ginti mein hai.
- Speed: list ka data usi API response se aaye jo ginti deta hai (ya alag `/api/director/ads-list?bucket=…&from=&to=`), cache wahi 4-5 min.
- TL Review / Telecaller Review mein "har number par click → list" pehle se hai – wahi component dobara use karo, naya mat banao.

## Jaanch (deploy se pehle dikhao)
Aaj ki range par: har tile ka number = uski list ki rows. Khaas kar:
Ad leads 204 · Call hui 198 · Call nahi hui 6 · Connected 121 · Qualified 86 · Meeting 64 · Order 10 · kW khaali 4.
(Sheet roz badalti hai; number aage-peeche ho sakte hain, par tile = list hona hi chahiye.)
