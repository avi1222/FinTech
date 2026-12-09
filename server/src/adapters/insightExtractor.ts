import { config } from '../config.js';
import type { LanguageCode } from '../types/index.js';

export type ReasonCategory =
  | 'JOB_LOSS'
  | 'MEDICAL'
  | 'BUSINESS_SLOWDOWN'
  | 'CROP_SEASONAL'
  | 'DISPUTE'
  | 'UNWILLING'
  | 'FORGOT'
  | 'COOPERATIVE_COMMITMENT';

export type SentimentLabel = 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE';

export interface ExtractedInsight {
  reasonCategory: ReasonCategory;
  promisedDate: string | null;
  sentiment: number; // -1 to +1
  sentimentLabel: SentimentLabel;
  hardshipFlag: boolean;
  confidence: number; // 0 to 1
  matchedPhrases: string[];
  extractorUsed: string;
}

export function classifySentimentLabel(score: number): SentimentLabel {
  if (score > 0.2) return 'POSITIVE';
  if (score < -0.2) return 'NEGATIVE';
  return 'NEUTRAL';
}

export interface InsightExtractorAdapter {
  readonly name: string;
  extract(text: string, language: LanguageCode, referenceDate?: Date): Promise<ExtractedInsight>;
}

interface RuleEntry {
  reason: ReasonCategory;
  sentiment: number;
  hardship: boolean;
  weight: number;
  patterns: RegExp[];
}

const MULTILINGUAL_RULES: RuleEntry[] = [
  {
    reason: 'JOB_LOSS',
    sentiment: -0.68,
    hardship: true,
    weight: 10,
    patterns: [
      /\b(job\s*loss|lost\s*(my)?\s*job|laid\s*off|fired|unemployed|no\s*salary|salary\s*stopped|factory\s*closed)\b/i,
      // Hindi Devanagari + Roman/Hinglish
      /नौकरी\s*(चली\s*गई|छूट\s*गई|नहीं\s*है|खत्म)/i,
      /काम\s*(छूट\s*गया|बंद\s*हो\s*गया)/i,
      /\b(naukri\s*(chali|chhoot|gay[ia]|nahi)|kaam\s*(chhoot|band)|berozgar|job\s*chali)\b/i,
      // Marathi Devanagari + Roman
      /नोकरी\s*(गेली|सुटली|नाही)/i,
      /काम\s*(गेले|बंद\s*आहे)/i,
      /\b(nokri\s*(geli|sutli|nahi)|kam\s*(gele|band))\b/i,
      // Kannada, Gujarati, Tamil
      /(ಕೆಲಸ\s*ಹೋಗಿದೆ|ಉದ್ಯೋಗ\s*ಇಲ್ಲ|ನೌಕರಿ\s*ಗಯಿ)/i,
      /(નોકરી\s*ગઈ|કામ\s*બંધ|nokri\s*gayi)/i,
      /(வேலை\s*போய்விட்டது|velai\s*illai)/i,
    ],
  },
  {
    reason: 'MEDICAL',
    sentiment: -0.72,
    hardship: true,
    weight: 11,
    patterns: [
      /\b(hospital|medical|surgery|accident|sick|illness|icu|treatment|medicine|doctor)\b/i,
      // Hindi
      /(अस्पताल|इलाज|बीमार|ऑपरेशन|दवाई|तबीयत|हॉस्पिटल)/i,
      /\b(aspatal|hospital|ilaaj|ilaj|bimar|bimari|dawai|tabiyat)\b/i,
      // Marathi
      /(दवाखाना|दवाखान्याचा|उपचार|आजार|आजारी|ऑपरेशन|औषध)/i,
      /\b(davakhana|davakhanyacha|upchar|ajari|aajar|aushadh)\b/i,
      // Kannada, Gujarati, Tamil
      /(ಆಸ್ಪತ್ರೆ|ಚಿಕಿತ್ಸೆ|ಆರೋಗ್ಯ)/i,
      /(હોસ્પિટલ|સારવાર|બીમાર|દવાખાનું)/i,
      /(மருத்துவமனை|சிகிச்சை|உடல்நிலை)/i,
    ],
  },
  {
    reason: 'CROP_SEASONAL',
    sentiment: -0.45,
    hardship: true,
    weight: 9,
    patterns: [
      /\b(crop|harvest|monsoon|drought|flood|mandi|seasonal|farming)\b/i,
      /(फसल|बारिश|खेती|सूखा|बाढ़|मंडी)/i,
      /\b(fasal|kheti|barish|sukha)\b/i,
      /(पीक|पाऊस|शेती|दुष्काळ)/i,
      /\b(pik|paus|sheti|dushkal)\b/i,
    ],
  },
  {
    reason: 'BUSINESS_SLOWDOWN',
    sentiment: -0.15,
    hardship: false,
    weight: 7,
    patterns: [
      /\b(business\s*(slow|down|loss)|shop\s*closed|low\s*sales|cash\s*crunch|slowdown|no\s*customers)\b/i,
      /(दुकान|व्यापार|धंधा|बिक्री\s*कम|मंदी|नुकसान)/i,
      /\b(dukan|vyapar|dhandha|bikri\s*kam|mandi|nuksan|kammi|vyapara)\b/i,
      /(व्यवसाय|धंदा|विक्री\s*कमी|मंदी)/i,
      /\b(vyavasay|dhanda|vikri\s*kami)\b/i,
      /(ವ್ಯಾಪಾರ\s*ಕಡಿಮೆ|ધંધામાં\s*મંદી|வியாபாரம்\s*மந்தம்)/i,
    ],
  },
  {
    reason: 'DISPUTE',
    sentiment: -0.58,
    hardship: false,
    weight: 10,
    patterns: [
      /\b(dispute|wrong\s*(charge|fee|amount)|already\s*paid|fraud|cheat|complaint|ombudsman|double\s*debit)\b/i,
      /(गलत|विवाद|पहले\s*ही\s*भर|डबल|चार्ज\s*गलत|शिकायत)/i,
      /\b(galat|vivad|pehle\s*hi|already\s*bhara|shikayat)\b/i,
      /(चुकीचे|तक्रार|आधीच\s*भरले|जास्त\s*व्याज)/i,
      /\b(chukiche|takrar|adhich\s*bharle)\b/i,
    ],
  },
  {
    reason: 'UNWILLING',
    sentiment: -0.78,
    hardship: false,
    weight: 9,
    patterns: [
      /\b(won't\s*pay|will\s*not\s*pay|refuse|don't\s*call|stop\s*calling|not\s*paying|do\s*what\s*you\s*want)\b/i,
      /(नहीं\s*दूंगा|पैसा\s*नहीं\s*देना|फोन\s*मत\s*करो|जो\s*करना\s*है\s*करो)/i,
      /\b(nahi\s*dunga|paisa\s*nahi\s*dena|phone\s*mat\s*karo)\b/i,
      /(देणार\s*नाही|फोन\s*करू\s*नका|पैसे\s*नाही)/i,
      /\b(denar\s*nahi|phone\s*karu\s*naka)\b/i,
    ],
  },
  {
    reason: 'FORGOT',
    sentiment: 0.35,
    hardship: false,
    weight: 7,
    patterns: [
      /\b(forgot|missed\s*by\s*mistake|slipped\s*my\s*mind|out\s*of\s*station|travelling)\b/i,
      /(भूल\s*गया|भूल\s*गई|याद\s*नहीं\s*रहा|बाहर\s*था)/i,
      /\b(bhool\s*gaya|bhul\s*gaya|bhool\s*gayi|yaad\s*nahi)\b/i,
      /(विसरलो|विसरले|लक्षात\s*नाही)/i,
      /\b(visarlo|visarle|lakshat\s*nahi)\b/i,
    ],
  },
  {
    reason: 'COOPERATIVE_COMMITMENT',
    sentiment: 0.55,
    hardship: false,
    weight: 6,
    patterns: [
      /\b(will\s*pay|paying|clear\s*by|send\s*link|via\s*upi|tomorrow|next\s*week|salary\s*credited)\b/i,
      /(पैसे\s*(दे\s*दूंगा|जमा\s*कर\s*दूंगा|भेज\s*रहा)|किस्त\s*भर\s*दूंगा|लिंक\s*भेजो|उद्या|कल\s*सुबह)/i,
      /\b(paise\s*(de\s*dunga|bhej|jama)|kist\s*bhar|link\s*bhejo|kal\s*subah)\b/i,
      /(पैसे\s*(पाठवतो|भरतो|देतो)|हप्ता\s*भरतो|लिंक\s*पाठवा|उद्या\s*सकाळी)/i,
      /\b(paise\s*(pathavto|bharto|deto)|hapta\s*bharto|udya\s*sakali)\b/i,
    ],
  },
];

function extractPromisedDate(text: string, refDate: Date): string | null {
  const lower = text.toLowerCase();
  const isoMatch = lower.match(/\b(202\d-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const addDays = (days: number) => {
    const d = new Date(refDate);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };

  if (/\b(today|aaj|आज)\b/i.test(text)) return addDays(0);
  if (/\b(tomorrow|kal|udya)\b/i.test(text) || /(कल|उद्या)/.test(text)) return addDays(1);
  if (/\b(day\s*after|parso|parva)\b/i.test(text) || /(परसों|परवा)/.test(text)) return addDays(2);
  if (
    /\b(next\s*week|agle\s*hafte|aavta\s*week|pudhc?hya\s*athavdyat)\b/i.test(text) ||
    /(अगले\s*हफ्ते|पुढच्या\s*आठवड्यात)/.test(text)
  ) {
    return addDays(7);
  }
  if (/\b(next\s*month|agle\s*mahine|pudhc?hya\s*mahinyat)\b/i.test(text) || /(अगले\s*महीने|पुढच्या\s*महिन्यात)/.test(text)) {
    return addDays(28);
  }

  const inDays = lower.match(/\bin\s*(\d{1,2})\s*days?\b/);
  if (inDays) {
    const n = Math.min(45, Math.max(1, Number(inDays[1])));
    return addDays(n);
  }

  if (/\b(friday|shukrawar|shukravar)\b/i.test(text) || /(शुक्रवार)/.test(text)) {
    const day = refDate.getUTCDay();
    const diff = (5 - day + 7) % 7 || 7;
    return addDays(diff);
  }
  if (/\b(monday|somwar|somvar)\b/i.test(text) || /(सोमवार)/.test(text)) {
    const day = refDate.getUTCDay();
    const diff = (1 - day + 7) % 7 || 7;
    return addDays(diff);
  }
  if (/\b(salary|pagar|tankha)\b/i.test(text) || /(सैलरी|पगार|तनख्वाह)/.test(text)) {
    return addDays(5);
  }
  return null;
}

export class MultilingualLexiconExtractor implements InsightExtractorAdapter {
  readonly name = 'multilingual-lexicon-v1';

  async extract(
    text: string,
    _language: LanguageCode,
    referenceDate = new Date()
  ): Promise<ExtractedInsight> {
    const matches: Array<{ rule: RuleEntry; phrase: string }> = [];

    for (const rule of MULTILINGUAL_RULES) {
      for (const pat of rule.patterns) {
        const m = text.match(pat);
        if (m) {
          matches.push({ rule, phrase: m[0] });
          break;
        }
      }
    }

    const promisedDate = extractPromisedDate(text, referenceDate);

    if (matches.length === 0) {
      // Fallback heuristic based on whether a date/payment promise exists (supports neutral -0.2..+0.2)
      const hasPositive = /(ok|yes|haan|ho|pay|paid|link|bhar|de|kattuthene|cheppandi|bhari)/i.test(text);
      const hasNeutralCue = /(check|confirm|wait|later|evening|monday|friday|week|sanje)/i.test(text);
      const sentiment = hasPositive ? 0.3 : hasNeutralCue ? 0.0 : -0.1;
      return {
        reasonCategory: hasPositive ? 'COOPERATIVE_COMMITMENT' : 'BUSINESS_SLOWDOWN',
        promisedDate,
        sentiment,
        sentimentLabel: classifySentimentLabel(sentiment),
        hardshipFlag: false,
        confidence: 0.6,
        matchedPhrases: [],
        extractorUsed: this.name,
      };
    }

    // Prioritize highest-weight rule (hardship/dispute take priority over commitment words)
    matches.sort((a, b) => b.rule.weight - a.rule.weight);
    const primary = matches[0].rule;

    // Average sentiment across matched signals so "lost job + will pay next week" reflects nuance
    const avgSentiment = Number(
      (matches.reduce((s, m) => s + m.rule.sentiment, 0) / matches.length).toFixed(2)
    );
    const hardshipFlag = matches.some((m) => m.rule.hardship);
    const confidence = Math.min(0.95, Number((0.72 + matches.length * 0.08).toFixed(2)));

    return {
      reasonCategory: primary.reason,
      promisedDate,
      sentiment: avgSentiment,
      sentimentLabel: classifySentimentLabel(avgSentiment),
      hardshipFlag,
      confidence,
      matchedPhrases: matches.map((m) => m.phrase),
      extractorUsed: this.name,
    };
  }
}

export class LlmInsightExtractor implements InsightExtractorAdapter {
  readonly name = 'external-llm-adapter';
  private fallback = new MultilingualLexiconExtractor();

  async extract(
    text: string,
    language: LanguageCode,
    referenceDate = new Date()
  ): Promise<ExtractedInsight> {
    if (!config.llmApiUrl || !config.llmApiKey) {
      return this.fallback.extract(text, language, referenceDate);
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(config.llmApiUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.llmApiKey}`,
        },
        body: JSON.stringify({
          model: config.llmModel || 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content:
                'Extract JSON {reasonCategory, promisedDate, sentiment, hardshipFlag, confidence} from Indian debt collection borrower note.',
            },
            { role: 'user', content: `Language: ${language}\nNote: ${text}` },
          ],
          temperature: 0.1,
        }),
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error('LLM API error');
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const raw = data.choices?.[0]?.message?.content || '';
      const parsed = JSON.parse(raw);
      const score = Number(parsed.sentiment ?? 0);
      return {
        reasonCategory: parsed.reasonCategory || 'COOPERATIVE_COMMITMENT',
        promisedDate: parsed.promisedDate || null,
        sentiment: score,
        sentimentLabel: classifySentimentLabel(score),
        hardshipFlag: Boolean(parsed.hardshipFlag),
        confidence: Number(parsed.confidence ?? 0.85),
        matchedPhrases: ['llm-extracted'],
        extractorUsed: this.name,
      };
    } catch {
      return this.fallback.extract(text, language, referenceDate);
    }
  }
}

export const insightExtractor: InsightExtractorAdapter =
  config.llmApiUrl && config.llmApiKey
    ? new LlmInsightExtractor()
    : new MultilingualLexiconExtractor();
