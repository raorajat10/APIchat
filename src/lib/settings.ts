import { one, q } from "@/db";

export type FlowConfig = {
  enabled: boolean;
  areas: string[];
  slots: string[];
  daysAhead: number;
  closedWeekdays: number[]; // 0 = Sunday
  visitOwnerUserId: number | null;
  notNowPauseDays: number;
  brochureUrl: string; // PDF sent on "और जानकारी"; empty = {APP_URL}/sarvatra-brochure-hindi.pdf
  brochureFilename: string;
  welcomeImageUrl: string; // poster on the welcome message; empty = {APP_URL}/wa_poster_zero_investment.jpg
  // Approved Meta template (poster + the three buttons) sent on "Hi" to an
  // opted-in customer. Empty = always the free interactive poster instead.
  welcomeTemplate: string;
  welcomeTemplateLanguage: string;
  limits: BotLimits;
  entry: { visit: string[]; info: string[]; callback: string[]; notNow: string[] };
  text: {
    askArea: string;
    askAreaText: string;
    askDate: string;
    askSlot: string;
    confirm: string;
    booked: string;
    callback: string;
    notNow: string;
    handover: string;
    welcome: string;
    optOut: string;
    optIn: string;
    brochure: string;
    brochureReminder: string;
    existingBooking: string;
    rescheduleHandover: string;
    capHandover: string;
    // Answers to the old subsidy / loan / savings buttons (still in older chats).
    infoSubsidy: string;
    infoLoan: string;
    infoSavings: string;
  };
};

// Per-contact limits on the bot's own messages (agents' replies are never
// counted). Every service message costs money, so the bot answers a repeated
// button only so often. All windows are rolling.
export type BotLimits = {
  infoTopicPer7d: number; // each of subsidy / loan / savings
  visitStartsPer7d: number; // booking flow started
  bookingReminderPer7d: number; // "your visit is already booked" message
  reschedulesPerBooking: number;
  callbackPer24h: number;
  handoverPer24h: number; // acknowledgement of a typed message
  welcomePer7d: number; // poster + buttons when a customer just writes to us ("Hi"); 0 = off
  doubleTapSeconds: number; // same button again within this time is ignored
  autoPer24h: number; // all bot messages, last slot kept for the hand-over note
  autoPer7d: number;
  capPauseHours: number;
};

export const DEFAULT_LIMITS: BotLimits = {
  infoTopicPer7d: 1,
  visitStartsPer7d: 3,
  bookingReminderPer7d: 1,
  reschedulesPerBooking: 2,
  callbackPer24h: 1,
  handoverPer24h: 1,
  welcomePer7d: 1,
  doubleTapSeconds: 60,
  autoPer24h: 12,
  autoPer7d: 25,
  capPauseHours: 24,
};

export const DEFAULT_FLOW: FlowConfig = {
  enabled: true,
  areas: ["Jagatpura", "Malviya Nagar", "Mansarovar", "Vaishali Nagar", "Sanganer / Sitapura", "Pratap Nagar", "Tonk Road", "Ajmer Road", "Sikar Road"],
  slots: ["सुबह 10 से 1", "दोपहर 1 से 4", "शाम 4 से 7"],
  daysAhead: 6,
  closedWeekdays: [],
  visitOwnerUserId: null,
  notNowPauseDays: 30,
  brochureUrl: "",
  brochureFilename: "Sarvatra Energy Brochure.pdf",
  welcomeImageUrl: "",
  welcomeTemplate: "sarvatra_visit_zero_investment",
  welcomeTemplateLanguage: "hi",
  limits: DEFAULT_LIMITS,
  entry: {
    visit: ["साइट विज़िट बुक करें", "फ्री साइट विज़िट", "visit"],
    info: ["और जानकारी", "info"],
    callback: ["हाँ, कॉल करें", "कॉल करें", "कॉल करवाएँ"],
    notNow: ["अभी नहीं"],
  },
  text: {
    askArea: "बढ़िया! फ्री साइट विज़िट के लिए अपना एरिया चुनें 👇",
    askAreaText: "कृपया अपने एरिया / कॉलोनी का नाम लिखकर भेजें।",
    askDate: "विज़िट किस दिन रखें?",
    askSlot: "कौन सा समय ठीक रहेगा?",
    confirm: "कृपया जाँच लें:\n📍 एरिया: {area}\n📅 दिन: {date}\n🕒 समय: {slot}\n\nक्या यह सही है?",
    booked: "✅ आपकी फ्री साइट विज़िट बुक हो गई है।\n📍 {area}\n📅 {date}, {slot}\n\nहमारे इंजीनियर विज़िट से पहले आपको कॉल करेंगे। धन्यवाद!\nSarvatra Energy, Jaipur",
    callback: "धन्यवाद! 🙏 हमारी टीम थोड़ी देर में आपको कॉल करेगी।",
    notNow: "ठीक है, कोई बात नहीं। जब भी सोलर के बारे में जानना हो, यहाँ मैसेज कर दीजिए। 🙏",
    handover: "धन्यवाद! आपका मैसेज हमारी टीम को मिल गया है, हम जल्द जवाब देंगे।",
    welcome: "नमस्ते! 🙏 Sarvatra Energy, जयपुर में आपका स्वागत है।\n\n☀️ बिना पैसे लगाए घर पर सोलर लगवाएँ\n🏛️ PM सूर्य घर सब्सिडी, बैंक लोन और DISCOM का पूरा काम हमारी टीम करती है\n\nफ्री साइट विज़िट के लिए नीचे बटन दबाएँ 👇",
    optOut: "आपको अब हमारी ओर से प्रमोशनल मैसेज नहीं आएँगे। दोबारा शुरू करने के लिए START लिखें।",
    optIn: "आपका स्वागत है! 🙏 अब आपको हमारे मैसेज फिर से मिलेंगे।",
    brochure: "यह रहा हमारा ब्रोशर 📘 इसमें सब्सिडी, बैंक लोन और बचत की पूरी जानकारी है। फ्री साइट विज़िट में हमारे इंजीनियर आपके घर के हिसाब से सही सिस्टम बताएँगे।",
    brochureReminder: "ब्रोशर ऊपर भेज दिया है 👆 साइट विज़िट बुक करें?",
    existingBooking: "आपकी फ्री साइट विज़िट पहले से बुक है:\n📍 {area}\n📅 {date}, {slot}\n\nसमय बदलना हो तो नीचे बटन दबाएँ।",
    rescheduleHandover: "हमारी टीम आपको कॉल करके विज़िट का नया समय तय करेगी। 🙏",
    capHandover: "धन्यवाद! हमारी टीम जल्द आपसे खुद बात करेगी। 🙏",
    infoSubsidy: "🏛️ PM सूर्य घर योजना में घर के सोलर पर ₹78,000 तक की सरकारी सब्सिडी मिलती है (3 kW या ज़्यादा पर)। सब्सिडी सीधे आपके बैंक खाते में आती है और पूरा पेपरवर्क हम करते हैं।",
    infoLoan: "🏦 सोलर के लिए बैंक लोन और आसान EMI उपलब्ध है। लोन की फाइल, DISCOM और इंस्टॉलेशन, सब काम हमारी टीम करती है।",
    infoSavings: "💡 सोलर लगने के बाद बिजली का बिल बहुत कम हो जाता है। आपके घर के बिल के हिसाब से सही बचत हमारे इंजीनियर फ्री साइट विज़िट में बताएँगे।",
  },
};

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await one<{ value: T }>("SELECT value FROM settings WHERE key = $1", [key]);
  return row ? row.value : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await q(
    "INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [key, JSON.stringify(value)],
  );
}

// Public address of this app, for links sent to customers (the brochure PDF).
export function appUrl(): string {
  const u = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "http://localhost:3000");
  return u.replace(/\/+$/, "");
}

export async function getFlowConfig(): Promise<FlowConfig> {
  const saved = await getSetting<Partial<FlowConfig>>("flow", {});
  return {
    ...DEFAULT_FLOW,
    ...saved,
    brochureUrl: saved.brochureUrl || appUrl() + "/sarvatra-brochure-hindi.pdf",
    brochureFilename: saved.brochureFilename || DEFAULT_FLOW.brochureFilename,
    welcomeImageUrl: saved.welcomeImageUrl || appUrl() + "/wa_poster_zero_investment.jpg",
    welcomeTemplate: typeof saved.welcomeTemplate === "string" ? saved.welcomeTemplate : DEFAULT_FLOW.welcomeTemplate,
    welcomeTemplateLanguage: saved.welcomeTemplateLanguage || DEFAULT_FLOW.welcomeTemplateLanguage,
    limits: { ...DEFAULT_LIMITS, ...(saved.limits ?? {}) },
    entry: { ...DEFAULT_FLOW.entry, ...(saved.entry ?? {}) },
    text: { ...DEFAULT_FLOW.text, ...(saved.text ?? {}) },
  };
}
