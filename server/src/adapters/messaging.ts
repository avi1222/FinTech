import { v4 as uuidv4 } from 'uuid';
import type { LanguageCode } from '../types/index.js';

export type NudgeChannel = 'SMS' | 'WHATSAPP' | 'EMAIL';
export type TemplateCode = 'REMINDER_SOFT' | 'PAYMENT_LINK' | 'RESTRUCTURE_OFFER' | 'FIRM_NOTICE';

export interface RenderNudgeInput {
  borrowerName: string;
  accountLast4: string;
  amountInr: number;
  language: LanguageCode;
  templateCode: TemplateCode;
  paymentLink: string;
  lenderName?: string;
  helpline?: string;
}

export interface SendMessageResult {
  providerRef: string;
  deliveryStatus: 'DELIVERED' | 'SENT';
  costInr: number;
  events: Array<{ status: string; timestamp: string }>;
}

export interface MessagingAdapter {
  readonly providerName: string;
  renderTemplate(input: RenderNudgeInput): { subject?: string; body: string };
  send(channel: NudgeChannel, recipientMasked: string, body: string): SendMessageResult;
}

const TEMPLATES: Record<TemplateCode, Record<LanguageCode, string>> = {
  REMINDER_SOFT: {
    en: '{{lender}}: Dear {{name}}, friendly reminder that Overdue now for A/C XX{{last4}} is {{amt}}. Pay at your convenience via UPI/Card or choose a promise date: {{link}} | Helpline: {{help}} | Reply STOP to opt out.',
    hi: '{{lender}}: नमस्ते {{name}}, खाते XX{{last4}} पर अभी बकाया (Overdue now) राशि {{amt}} है। सुविधा अनुसार UPI से भुगतान या तारीख चुनें: {{link}} | हेल्पलाइन: {{help}} | बंद करने हेतु STOP भेजें।',
    mr: '{{lender}}: नमस्कार {{name}}, खाते XX{{last4}} साठी सध्या थकीत (Overdue now) रक्कम {{amt}} आहे. सोयीने UPI द्वारे भरा किंवा तारीख निवडा: {{link}} | मदत: {{help}} | STOP पाठवून बंद करा.',
    kn: '{{lender}}: ನಮಸ್ಕಾರ {{name}}, ಖಾತೆ XX{{last4}} ಗೆ ಪ್ರಸ್ತುತ ಬಾಕಿ (Overdue now) {{amt}} ಇದೆ. ಅನುಕೂಲಕ್ಕೆ ತಕ್ಕಂತೆ UPI ಮೂಲಕ ಪಾವತಿಸಿ: {{link}} | ಸಹಾಯವಾಣಿ: {{help}} | ನಿಲ್ಲಿಸಲು STOP ಕಳುಹಿಸಿ.',
    gu: '{{lender}}: નમસ્તે {{name}}, ખાતા XX{{last4}} માટે હાલ બાકી (Overdue now) રકમ {{amt}} છે. અનુકૂળતાએ UPI થી ચૂકવો અથવા તારીખ પસંદ કરો: {{link}} | હેલ્પલાઇન: {{help}} | STOP મોકલી બંધ કરો.',
    ta: '{{lender}}: வணக்கம் {{name}}, கணக்கு XX{{last4}} க்கு தற்போதைய நிலுவை (Overdue now) {{amt}}. வசதிக்கேற்ப UPI மூலம் செலுத்தலாம் அல்லது தேதி தேர்வு செய்யலாம்: {{link}} | உதவி: {{help}} | நிறுத்த STOP என அனுப்பவும்.',
  },
  PAYMENT_LINK: {
    en: '{{lender}}: Hello {{name}}, Overdue now for A/C XX{{last4}} is {{amt}}. You can pay securely via UPI/Card or request support here: {{link}} | Helpline: {{help}} | Reply STOP to opt out.',
    hi: '{{lender}}: नमस्ते {{name}}, खाते XX{{last4}} पर अभी बकाया (Overdue now) {{amt}} है। सुरक्षित UPI भुगतान या सहायता विकल्प के लिए देखें: {{link}} | हेल्पलाइन: {{help}} | STOP भेजकर रोकें।',
    mr: '{{lender}}: नमस्कार {{name}}, खाते XX{{last4}} ची सध्या थकीत (Overdue now) रक्कम {{amt}} आहे. सुरक्षित UPI पेमेंट किंवा मदतीसाठी लिंक: {{link}} | मदत: {{help}} | STOP पाठवा.',
    kn: '{{lender}}: ನಮಸ್ಕಾರ {{name}}, ಖಾತೆ XX{{last4}} ಪ್ರಸ್ತುತ ಬಾಕಿ (Overdue now) {{amt}} ಆಗಿದೆ. ಸುರಕ್ಷಿತ UPI ಪಾವತಿ ಅಥವಾ ಸಹಾಯಕ್ಕಾಗಿ: {{link}} | ಸಹಾಯವಾಣಿ: {{help}} | STOP ಕಳುಹಿಸಿ.',
    gu: '{{lender}}: નમસ્તે {{name}}, ખાતા XX{{last4}} ની હાલ બાકી (Overdue now) રકમ {{amt}} છે. સુરક્ષિત UPI ચુકવણી અથવા મદદ માટે લિંક: {{link}} | હેલ્પલાઇન: {{help}} | STOP મોકલો.',
    ta: '{{lender}}: வணக்கம் {{name}}, கணக்கு XX{{last4}} தற்போதைய நிலுவை (Overdue now) {{amt}}. பாதுகாப்பான UPI கட்டணம் அல்லது உதவிக்கு: {{link}} | உதவி: {{help}} | STOP என அனுப்பவும்.',
  },
  RESTRUCTURE_OFFER: {
    en: '{{lender}}: Dear {{name}}, we are here to support you with A/C XX{{last4}} (Overdue now {{amt}}). Explore flexible payment dates or hardship assistance: {{link}} | Care Desk: {{help}} | Reply STOP to opt out.',
    hi: '{{lender}}: नमस्ते {{name}}, हम खाते XX{{last4}} (अभी बकाया {{amt}}) में आपकी सहायता के लिए तैयार हैं। आसान किस्त या सहायता अनुरोध के लिए देखें: {{link}} | केयर डेस्क: {{help}} | STOP भेजें।',
    mr: '{{lender}}: नमस्कार {{name}}, खाते XX{{last4}} (सध्या थकीत {{amt}}) साठी आम्ही मदत करण्यास तयार आहोत. सुलभ हप्ते किंवा मुदतवाढीसाठी पहा: {{link}} | केअर डेस्क: {{help}} | STOP पाठवा.',
    kn: '{{lender}}: ನಮಸ್ಕಾರ {{name}}, ಖಾತೆ XX{{last4}} (ಪ್ರಸ್ತುತ ಬಾಕಿ {{amt}}) ಕುರಿತು ನಿಮಗೆ ಸಹಾಯ ಮಾಡಲು ನಾವು ಸಿದ್ಧರಿದ್ದೇವೆ. ಸುಲಭ ಪಾವತಿ ಆಯ್ಕೆಗಾಗಿ: {{link}} | ಸಹಾಯ: {{help}} | STOP ಕಳುಹಿಸಿ.',
    gu: '{{lender}}: નમસ્તે {{name}}, ખાતા XX{{last4}} (હાલ બાકી {{amt}}) માટે અમે મદદ કરવા તૈયાર છીએ. સરળ હપ્તા વિકલ્પ માટે જુઓ: {{link}} | કેર ડેસ્ક: {{help}} | STOP મોકલો.',
    ta: '{{lender}}: வணக்கம் {{name}}, கணக்கு XX{{last4}} (தற்போதைய நிலுவை {{amt}}) தொடர்பாக உதவ நாங்கள் தயாராக உள்ளோம். எளிய தவணைக்கு: {{link}} | உதவி: {{help}} | STOP என அனுப்பவும்.',
  },
  FIRM_NOTICE: {
    en: '{{lender}} Account Update (A/C XX{{last4}}): Overdue now {{amt}} remains unpaid. Please review options, share a payment date, or raise a query here: {{link}} | Helpline: {{help}} | Reply STOP to opt out.',
    hi: '{{lender}} खाता सूचना (XX{{last4}}): अभी बकाया (Overdue now) {{amt}} शेष है। कृपया भुगतान विकल्प देखें, नई तारीख दर्ज करें या सहायता लें: {{link}} | हेल्पलाइन: {{help}} | STOP भेजें।',
    mr: '{{lender}} खाते अद्यतन (XX{{last4}}): सध्या थकीत (Overdue now) {{amt}} शिल्लक आहे. कृपया पेमेंट पर्याय पहा, तारीख कळवा किंवा तक्रार नोंदवा: {{link}} | मदत: {{help}} | STOP पाठवा.',
    kn: '{{lender}} ಖಾತೆ ಮಾಹಿತಿ (XX{{last4}}): ಪ್ರಸ್ತುತ ಬಾಕಿ (Overdue now) {{amt}} ಬಾಕಿ ಇದೆ. ದಯವಿಟ್ಟು ಪಾವತಿ ಆಯ್ಕೆ ಅಥವಾ ದಿನಾಂಕವನ್ನು ತಿಳಿಸಿ: {{link}} | ಸಹಾಯ: {{help}} | STOP ಕಳುಹಿಸಿ.',
    gu: '{{lender}} ખાતા સૂચના (XX{{last4}}): હાલ બાકી (Overdue now) {{amt}} બાકી છે. કૃપા કરીને ચુકવણી વિકલ્પ જુઓ અથવા તારીખ જણાવો: {{link}} | હેલ્પલાઇન: {{help}} | STOP મોકલો.',
    ta: '{{lender}} கணக்கு தகவல் (XX{{last4}}): தற்போதைய நிலுவை (Overdue now) {{amt}} நிலுவையில் உள்ளது. விருப்பங்களை பார்க்க அல்லது தேதி தெரிவிக்க: {{link}} | உதவி: {{help}} | STOP என அனுப்பவும்.',
  },
};

export class MockMessagingProvider implements MessagingAdapter {
  readonly providerName = 'MockGupshup-WhatsApp-SMS';

  renderTemplate(input: RenderNudgeInput): { subject?: string; body: string } {
    const raw = TEMPLATES[input.templateCode]?.[input.language] || TEMPLATES[input.templateCode].en;
    const amtStr = `₹${Math.round(input.amountInr).toLocaleString('en-IN')}`;
    const lender = input.lenderName || 'RecoverIQ Partner NBFC';
    const help = input.helpline || '1800-000-2026';
    const body = raw
      .replace(/\{\{lender\}\}/g, lender)
      .replace(/\{\{help\}\}/g, help)
      .replace(/\{\{name\}\}/g, input.borrowerName.split(' ')[0])
      .replace(/\{\{last4\}\}/g, input.accountLast4)
      .replace(/\{\{amt\}\}/g, amtStr)
      .replace(/\{\{link\}\}/g, input.paymentLink);

    return {
      subject: `${lender} — Account XX${input.accountLast4} Update (Overdue now ${amtStr})`,
      body,
    };
  }

  send(channel: NudgeChannel, _recipientMasked: string, _body: string): SendMessageResult {
    const now = new Date().toISOString();
    const costInr = channel === 'WHATSAPP' ? 0.85 : channel === 'SMS' ? 0.25 : 0.05;
    return {
      providerRef: `${channel.toLowerCase()}_${uuidv4().slice(0, 10)}`,
      deliveryStatus: 'DELIVERED',
      costInr,
      events: [
        { status: 'QUEUED', timestamp: now },
        { status: 'SENT', timestamp: now },
        { status: 'DELIVERED', timestamp: now },
      ],
    };
  }
}

export const messagingAdapter: MessagingAdapter = new MockMessagingProvider();
