import { one, q } from "@/db";

export type FlowConfig = {
  enabled: boolean;
  areas: string[];
  slots: string[];
  daysAhead: number;
  closedWeekdays: number[]; // 0 = Sunday
  visitOwnerUserId: number | null;
  notNowPauseDays: number;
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
    optOut: string;
    infoIntro: string;
    infoSubsidy: string;
    infoLoan: string;
    infoSavings: string;
  };
};

export const DEFAULT_FLOW: FlowConfig = {
  enabled: true,
  areas: ["Jagatpura", "Malviya Nagar", "Mansarovar", "Vaishali Nagar", "Sanganer / Sitapura", "Pratap Nagar", "Tonk Road", "Ajmer Road", "Sikar Road"],
  slots: ["सुबह 10 से 1", "दोपहर 1 से 4", "शाम 4 से 7"],
  daysAhead: 6,
  closedWeekdays: [],
  visitOwnerUserId: null,
  notNowPauseDays: 30,
  entry: {
    visit: ["साइट विज़िट बुक करें", "फ्री साइट विज़िट", "visit"],
    info: ["और जानकारी", "info"],
    callback: ["हाँ, कॉल करें", "कॉल करें"],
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
    optOut: "आपको अब हमारी ओर से प्रमोशनल मैसेज नहीं आएँगे। दोबारा शुरू करने के लिए START लिखें।",
    infoIntro: "आप किस बारे में जानना चाहेंगे?",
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

export async function getFlowConfig(): Promise<FlowConfig> {
  const saved = await getSetting<Partial<FlowConfig>>("flow", {});
  return {
    ...DEFAULT_FLOW,
    ...saved,
    entry: { ...DEFAULT_FLOW.entry, ...(saved.entry ?? {}) },
    text: { ...DEFAULT_FLOW.text, ...(saved.text ?? {}) },
  };
}
