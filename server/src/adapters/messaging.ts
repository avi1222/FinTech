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
    en: 'Hi {{name}}, gentle reminder that EMI of {{amt}} for A/C XX{{last4}} is overdue. Pay securely via UPI/Card: {{link}}',
    hi: 'नमस्ते {{name}}, आपके खाते XX{{last4}} की {{amt}} की किस्त बकाया है। सुरक्षित UPI भुगतान के लिए क्लिक करें: {{link}}',
    mr: 'नमस्कार {{name}}, आपल्या खाते XX{{last4}} चा {{amt}} हप्ता थकीत आहे. सुरक्षित पेमेंटसाठी लिंक वापरा: {{link}}',
    kn: 'ನಮಸ್ಕಾರ {{name}}, ನಿಮ್ಮ ಖಾತೆ XX{{last4}} ರ {{amt}} EMI ಬಾಕಿ ಇದೆ. ಸುರಕ್ಷಿತ ಪಾವತಿಗಾಗಿ: {{link}}',
    gu: 'નમસ્તે {{name}}, તમારા ખાતા XX{{last4}} નો {{amt}} હપ્તો બાકી છે. સુરક્ષિત ચુકવણી માટે લિંક: {{link}}',
    ta: 'வணக்கம் {{name}}, உங்கள் கணக்கு XX{{last4}} க்கு {{amt}} தவணை நிலுவையில் உள்ளது. பாதுகாப்பான கட்டணம்: {{link}}',
  },
  PAYMENT_LINK: {
    en: 'RecoverIQ Pay: Clear {{amt}} for A/C XX{{last4}} instantly via GPay/PhonePe/UPI. Link expires in 7 days: {{link}}',
    hi: 'RecoverIQ भुगतान: खाते XX{{last4}} के {{amt}} तुरंत UPI से भरें। सुरक्षित लिंक: {{link}}',
    mr: 'RecoverIQ पेमेंट: खाते XX{{last4}} चे {{amt}} त्वरित UPI ने भरा. लिंक: {{link}}',
    kn: 'RecoverIQ ಪಾವತಿ: ಖಾತೆ XX{{last4}} ಗಾಗಿ {{amt}} ತಕ್ಷಣ ಪಾವತಿಸಿ: {{link}}',
    gu: 'RecoverIQ પેમેન્ટ: ખાતા XX{{last4}} ના {{amt}} તરત જ UPI થી ભરો: {{link}}',
    ta: 'RecoverIQ கட்டணம்: கணக்கு XX{{last4}} க்கு {{amt}} உடனே செலுத்தவும்: {{link}}',
  },
  RESTRUCTURE_OFFER: {
    en: 'Hi {{name}}, we understand you may be facing difficulty. Speak to our care desk or pay a flexible token via {{link}}',
    hi: 'नमस्ते {{name}}, हम आपकी परिस्थिति समझते हैं। आसान किस्त विकल्प या आंशिक भुगतान के लिए देखें: {{link}}',
    mr: 'नमस्कार {{name}}, आम्ही तुमची अडचण समजू शकतो. सुलभ हप्ता पुनर्रचना किंवा पेमेंटसाठी पहा: {{link}}',
    kn: 'ನಮಸ್ಕಾರ {{name}}, ನಿಮ್ಮ ಪರಿಸ್ಥಿತಿ ನಮಗೆ ಅರ್ಥವಾಗಿದೆ. ಸುಲಭ ಪಾವತಿ ಆಯ್ಕೆಗಾಗಿ: {{link}}',
    gu: 'નમસ્તે {{name}}, અમે તમારી પરિસ્થિતિ સમજીએ છીએ. સરળ હપ્તા વિકલ્પ માટે: {{link}}',
    ta: 'வணக்கம் {{name}}, உங்கள் சூழ்நிலையை நாங்கள் புரிந்துகொள்கிறோம். எளிய தவணைக்கு: {{link}}',
  },
  FIRM_NOTICE: {
    en: 'Important Notice for A/C XX{{last4}}: {{amt}} overdue. Please settle promptly to avoid credit bureau escalation: {{link}}',
    hi: 'आवश्यक सूचना (खाता XX{{last4}}): {{amt}} बकाया है। क्रेडिट स्कोर प्रभावित होने से बचाने हेतु शीघ्र भुगतान करें: {{link}}',
    mr: 'महत्त्वाची सूचना (खाते XX{{last4}}): {{amt}} थकीत आहे. क्रेडिट रिपोर्टवर परिणाम टाळण्यासाठी त्वरित भरा: {{link}}',
    kn: 'ಪ್ರಮುಖ ಸೂಚನೆ (ಖಾತೆ XX{{last4}}): {{amt}} ಬಾಕಿ ಇದೆ. ದಯವಿಟ್ಟು ಶೀಘ್ರ ಪಾವತಿಸಿ: {{link}}',
    gu: 'મહત્વની સૂચના (ખાતું XX{{last4}}): {{amt}} બાકી છે. ક્રેડિટ સ્કોર બચાવવા તાત્કાલિક ભરો: {{link}}',
    ta: 'முக்கிய அறிவிப்பு (கணக்கு XX{{last4}}): {{amt}} நிலுவை. உடனே செலுத்தவும்: {{link}}',
  },
};

export class MockMessagingProvider implements MessagingAdapter {
  readonly providerName = 'MockGupshup-WhatsApp-SMS';

  renderTemplate(input: RenderNudgeInput): { subject?: string; body: string } {
    const raw = TEMPLATES[input.templateCode]?.[input.language] || TEMPLATES[input.templateCode].en;
    const amtStr = `₹${Math.round(input.amountInr).toLocaleString('en-IN')}`;
    const body = raw
      .replace(/\{\{name\}\}/g, input.borrowerName.split(' ')[0])
      .replace(/\{\{last4\}\}/g, input.accountLast4)
      .replace(/\{\{amt\}\}/g, amtStr)
      .replace(/\{\{link\}\}/g, input.paymentLink);

    return {
      subject: `Payment Reminder for Account XX${input.accountLast4}`,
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
