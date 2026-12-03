import type { Metadata } from "next";
import Image from "next/image";

// Public page (outside the (app) group, so no login). Meta needs this URL to
// put the WhatsApp app in Live mode. Contact details come from the owner only.
const CONTACT = {
  address: "Office No. 502, 5th Floor, The Workship, R-Tech, Capital Highstreet Jaipur, Mahal Road, Jagatpura, Jaipur, Rajasthan 302017",
  email: "sales@sarvatraenergy.com",
  phone: "+91 82335 55060",
};
const RETENTION_EN = "We keep your information for as long as we are in touch with you about solar, or providing installation, warranty or service to you, and then for 3 years after our last conversation or service. After that we delete it, unless the law requires us to keep it longer. You can ask us to delete it earlier (see below).";
const RETENTION_HI = "जब तक हम सोलर के बारे में आपसे संपर्क में हैं, या आपको इंस्टॉलेशन, वारंटी या सर्विस दे रहे हैं, तब तक और उसके बाद आख़िरी बातचीत या सर्विस से 3 साल तक हम आपकी जानकारी रखते हैं। उसके बाद हम इसे हटा देते हैं, जब तक कानून इसे ज़्यादा समय रखने को न कहे। आप इसे पहले भी हटवा सकते हैं (नीचे देखें)।";
const UPDATED = "3 December 2026";

export const metadata: Metadata = {
  title: "Privacy Policy | Sarvatra Energy Pvt Ltd",
  description: "How Sarvatra Energy Pvt Ltd collects, uses and protects your information on WhatsApp.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-base font-semibold text-brand">{title}</h3>
      <div className="space-y-2 leading-relaxed">{children}</div>
    </section>
  );
}

function Contact({ hi }: { hi?: boolean }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      <li>
        {hi ? "पता" : "Address"}: {CONTACT.address}
      </li>
      <li>
        {hi ? "ईमेल" : "Email"}: <a className="text-brand underline" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
      </li>
      <li>
        {hi ? "फ़ोन" : "Phone"}: <a className="text-brand underline" href={`tel:${CONTACT.phone.replace(/\s/g, "")}`}>{CONTACT.phone}</a>
      </li>
    </ul>
  );
}

export default function Privacy() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <div className="rounded-2xl border border-line bg-white p-6 shadow-sm sm:p-10">
        <Image src="/logo.png" alt="Sarvatra Energy" width={72} height={60} priority />
        <h1 className="mt-4 text-2xl font-bold">Sarvatra Energy Pvt Ltd: Privacy Policy</h1>
        <p className="mt-1 text-sm text-mute">Last updated: {UPDATED}</p>
        <p className="mt-3 text-sm">
          <a href="#en" className="text-brand underline">English</a> · <a href="#hi" className="text-brand underline">हिंदी</a>
        </p>

        {/* ---------------- English ---------------- */}
        <article id="en" className="mt-8">
          <h2 className="text-xl font-semibold">English</h2>
          <p className="mt-3 leading-relaxed">
            Sarvatra Energy Pvt Ltd (&quot;we&quot;, &quot;us&quot;) is a rooftop solar company in Jaipur. This policy explains what
            information we collect when you talk to us on WhatsApp, why we collect it, who it is shared with, and the choices you have.
          </p>

          <Section title="1. Information we collect">
            <ul className="list-disc space-y-1 pl-5">
              <li>Your name and mobile number (WhatsApp number).</li>
              <li>The WhatsApp messages you send us and the messages we send you, including any photo, document or voice note you choose to share (for example an electricity bill).</li>
              <li>If you book a site visit: the area, the day and the time slot you choose.</li>
            </ul>
            <p>We do not ask for payment details, bank details or passwords on WhatsApp.</p>
          </Section>

          <Section title="2. Why we use it">
            <ul className="list-disc space-y-1 pl-5">
              <li>To give you information about rooftop solar that you ask for.</li>
              <li>To book, confirm and carry out a site visit at your premises.</li>
              <li>So that our team can call you or reply to you.</li>
              <li>To send you offers on WhatsApp, only if you have agreed to receive them.</li>
            </ul>
            <p>We do not sell your information.</p>
          </Section>

          <Section title="3. Who we share it with">
            <p>Only with service providers who help us run this service, and only as much as they need:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li><b>WhatsApp / Meta Platforms</b>, to send and receive WhatsApp messages.</li>
              <li><b>Our hosting and database providers</b>, which store our records and run this software. Their servers may be located outside India.</li>
              <li><b>Google</b> (Google Sheets), where our team keeps the list of booked site visits.</li>
            </ul>
            <p>We may also share information when the law requires it.</p>
          </Section>

          <Section title="4. How long we keep it">
            <p>{RETENTION_EN}</p>
          </Section>

          <Section title="5. Your choices">
            <ul className="list-disc space-y-1 pl-5">
              <li>Send <b>STOP</b> on WhatsApp at any time and we will stop sending you promotional messages. Send <b>START</b> to receive them again.</li>
              <li>You can ask us to show, correct or delete your information by writing to the email below or by messaging us on WhatsApp. We will act on your request within a reasonable time.</li>
            </ul>
          </Section>

          <Section title="6. Security">
            <p>Your information is kept in access-controlled systems that only our team can log in to, and it travels over encrypted connections.</p>
          </Section>

          <Section title="7. Contact us">
            <p>Sarvatra Energy Pvt Ltd</p>
            <Contact />
          </Section>
        </article>

        <hr className="my-10 border-line" />

        {/* ---------------- Hindi ---------------- */}
        <article id="hi" lang="hi">
          <h2 className="text-xl font-semibold">हिंदी</h2>
          <p className="mt-3 leading-relaxed">
            सर्वत्र एनर्जी प्राइवेट लिमिटेड (&quot;हम&quot;) जयपुर की रूफटॉप सोलर कंपनी है। यह नीति बताती है कि WhatsApp पर बात करते समय
            हम आपकी कौन सी जानकारी लेते हैं, क्यों लेते हैं, किसके साथ साझा करते हैं, और आपके पास क्या विकल्प हैं।
          </p>

          <Section title="1. हम कौन सी जानकारी लेते हैं">
            <ul className="list-disc space-y-1 pl-5">
              <li>आपका नाम और मोबाइल नंबर (WhatsApp नंबर)।</li>
              <li>आपके द्वारा भेजे गए और हमारे द्वारा भेजे गए WhatsApp मैसेज, साथ ही कोई फ़ोटो, डॉक्यूमेंट या वॉइस नोट जो आप ख़ुद भेजें (जैसे बिजली का बिल)।</li>
              <li>साइट विज़िट बुक करने पर: आपका चुना हुआ एरिया, दिन और समय।</li>
            </ul>
            <p>हम WhatsApp पर पेमेंट, बैंक की जानकारी या पासवर्ड नहीं माँगते।</p>
          </Section>

          <Section title="2. हम इसका उपयोग क्यों करते हैं">
            <ul className="list-disc space-y-1 pl-5">
              <li>आपके माँगने पर रूफटॉप सोलर की जानकारी देने के लिए।</li>
              <li>आपके यहाँ साइट विज़िट बुक करने, कन्फ़र्म करने और करने के लिए।</li>
              <li>ताकि हमारी टीम आपको कॉल कर सके या जवाब दे सके।</li>
              <li>WhatsApp पर ऑफ़र भेजने के लिए, केवल तभी जब आपने इसके लिए सहमति दी हो।</li>
            </ul>
            <p>हम आपकी जानकारी बेचते नहीं हैं।</p>
          </Section>

          <Section title="3. जानकारी किसके साथ साझा होती है">
            <p>केवल उन सेवा प्रदाताओं के साथ जो यह सेवा चलाने में हमारी मदद करते हैं, और उतनी ही जितनी उन्हें ज़रूरत हो:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li><b>WhatsApp / Meta Platforms</b>, WhatsApp मैसेज भेजने और पाने के लिए।</li>
              <li><b>हमारे होस्टिंग और डेटाबेस प्रदाता</b>, जो हमारा रिकॉर्ड रखते हैं और यह सॉफ़्टवेयर चलाते हैं। इनके सर्वर भारत के बाहर हो सकते हैं।</li>
              <li><b>Google</b> (Google Sheets), जहाँ हमारी टीम बुक हुई साइट विज़िट की सूची रखती है।</li>
            </ul>
            <p>कानून द्वारा ज़रूरी होने पर भी जानकारी साझा की जा सकती है।</p>
          </Section>

          <Section title="4. जानकारी कितने समय तक रखते हैं">
            <p>{RETENTION_HI}</p>
          </Section>

          <Section title="5. आपके विकल्प">
            <ul className="list-disc space-y-1 pl-5">
              <li>WhatsApp पर कभी भी <b>STOP</b> या <b>बंद</b> लिखें, हम प्रमोशनल मैसेज भेजना बंद कर देंगे। दोबारा शुरू करने के लिए <b>START</b> लिखें।</li>
              <li>अपनी जानकारी देखने, ठीक करवाने या हटवाने के लिए नीचे दिए ईमेल पर लिखें या WhatsApp पर मैसेज करें। हम उचित समय में आपकी रिक्वेस्ट पूरी करेंगे।</li>
            </ul>
          </Section>

          <Section title="6. सुरक्षा">
            <p>आपकी जानकारी ऐसे सिस्टम में रखी जाती है जिसमें केवल हमारी टीम लॉगिन कर सकती है, और यह एन्क्रिप्टेड कनेक्शन से भेजी जाती है।</p>
          </Section>

          <Section title="7. संपर्क करें">
            <p>सर्वत्र एनर्जी प्राइवेट लिमिटेड</p>
            <Contact hi />
          </Section>
        </article>
      </div>
    </main>
  );
}
