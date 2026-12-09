import React, { useRef, useState } from 'react';
import { Mic, MicOff, Sparkles, CheckCircle2, Quote } from 'lucide-react';
import { apiFetch } from '../lib/api';

interface ExtractedSuggestion {
  reasonCategory: string;
  promisedDate: string | null;
  sentiment: number;
  hardshipFlag: boolean;
  confidence: number;
  matchedPhrases: string[];
  extractorUsed: string;
}

const SPEECH_LOCALES: Record<string, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
  kn: 'kn-IN',
  gu: 'gu-IN',
  ta: 'ta-IN',
};

const DEMO_PHRASES: Array<{ lang: 'hi' | 'mr' | 'en'; label: string; text: string }> = [
  {
    lang: 'hi',
    label: 'Hindi (Job Loss)',
    text: 'मेरी नौकरी चली गई है, अगले हफ्ते तक कुछ पैसे जमा कर दूंगा',
  },
  {
    lang: 'mr',
    label: 'Marathi (Medical)',
    text: 'दवाखान्याचा खर्च आला आहे, पुढच्या आठवड्यात हप्ता भरतो',
  },
  {
    lang: 'hi',
    label: 'Hinglish (Cooperative)',
    text: 'Bhul gaya tha, kal subah UPI link se EMI bhar dunga',
  },
];

export function BorrowerNoteCapture({
  caseId,
  defaultLanguage = 'hi',
  disabled = false,
  onSaved,
}: {
  caseId: string;
  defaultLanguage?: string;
  disabled?: boolean;
  onSaved: () => void;
}) {
  const [language, setLanguage] = useState(defaultLanguage || 'hi');
  const [verbatimText, setVerbatimText] = useState('');
  const [listening, setListening] = useState(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [suggestion, setSuggestion] = useState<ExtractedSuggestion | null>(null);
  const [createPromise, setCreatePromise] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      setSpeechNotice('Web Speech API unavailable in this browser — type or tap a sample phrase below.');
      return;
    }

    const rec = new SR();
    rec.lang = SPEECH_LOCALES[language] || 'en-IN';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (evt) => {
      const last = evt.results[evt.results.length - 1];
      const transcript = last?.[0]?.transcript || '';
      if (transcript) {
        setVerbatimText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setSpeechNotice('Voice capture interrupted — you can edit or type the borrower note directly.');
      setListening(false);
    };
    rec.onend = () => setListening(false);

    recognitionRef.current = rec;
    setSpeechNotice(`Listening in ${SPEECH_LOCALES[language] || 'en-IN'}...`);
    setListening(true);
    rec.start();
  };

  const handleExtract = async () => {
    if (verbatimText.trim().length < 2) return;
    setExtracting(true);
    setError(null);
    try {
      const res = await apiFetch<{ suggestion: ExtractedSuggestion }>(
        `/api/cases/${caseId}/notes/extract`,
        {
          method: 'POST',
          body: JSON.stringify({ verbatimText, language }),
        }
      );
      setSuggestion(res.suggestion);
      setCreatePromise(Boolean(res.suggestion.promisedDate));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExtracting(false);
    }
  };

  const handleConfirmSave = async () => {
    if (!suggestion) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/cases/${caseId}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          verbatimText,
          language,
          reasonCategory: suggestion.reasonCategory,
          promisedDate: suggestion.promisedDate || null,
          sentiment: suggestion.sentiment,
          hardshipFlag: suggestion.hardshipFlag,
          confidence: suggestion.confidence,
          extractorUsed: suggestion.extractorUsed,
          createPromise,
        }),
      });
      setVerbatimText('');
      setSuggestion(null);
      setSpeechNotice(null);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-slate-100 dark:border-[#223247] pt-3 mt-3 text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          Capture Borrower's Exact Words (Voice or Text)
        </span>
        <div className="flex items-center gap-1.5">
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={Boolean(suggestion) || disabled}
            className="px-2 py-1 rounded-lg border dark:bg-[#0B131E] dark:border-[#223247] text-xs"
          >
            <option value="hi">Hindi (hi-IN)</option>
            <option value="mr">Marathi (mr-IN)</option>
            <option value="en">English (en-IN)</option>
            <option value="kn">Kannada (kn-IN)</option>
            <option value="gu">Gujarati (gu-IN)</option>
            <option value="ta">Tamil (ta-IN)</option>
          </select>
          <button
            type="button"
            disabled={disabled || Boolean(suggestion)}
            onClick={toggleVoice}
            className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 ${
              listening
                ? 'bg-red-600 text-white animate-pulse'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{listening ? 'Stop' : 'Voice'}</span>
          </button>
        </div>
      </div>

      {!suggestion && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_PHRASES.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  setLanguage(p.lang);
                  setVerbatimText(p.text);
                }}
                className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-[11px] font-medium"
              >
                Sample: {p.label}
              </button>
            ))}
          </div>

          <textarea
            rows={2}
            disabled={disabled}
            value={verbatimText}
            onChange={(e) => setVerbatimText(e.target.value)}
            placeholder="Record exact borrower words in English, Hindi, Marathi..."
            className="w-full p-2.5 rounded-xl border dark:bg-[#0B131E] dark:border-[#223247]"
          />

          {speechNotice && <div className="text-[11px] text-slate-500">{speechNotice}</div>}

          <button
            type="button"
            disabled={disabled || extracting || verbatimText.trim().length < 2}
            onClick={handleExtract}
            className="w-full py-2 rounded-xl bg-[#0F2942] text-white font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{extracting ? 'Extracting Insights...' : 'Extract Structured Insights'}</span>
          </button>
        </>
      )}

      {suggestion && (
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B131E] border border-emerald-300 dark:border-emerald-800 space-y-3">
          <div className="p-2.5 rounded-lg bg-white dark:bg-[#111C2B] border dark:border-[#223247]">
            <div className="text-[11px] text-slate-500 flex items-center gap-1 mb-1">
              <Quote className="w-3 h-3" /> Immutable Verbatim Record ({language.toUpperCase()} — cannot be overwritten)
            </div>
            <div className="italic font-medium text-slate-900 dark:text-slate-100">
              “{verbatimText}”
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">Reason Category</label>
              <select
                value={suggestion.reasonCategory}
                onChange={(e) =>
                  setSuggestion({ ...suggestion, reasonCategory: e.target.value })
                }
                className="w-full p-2 rounded-lg border dark:bg-[#111C2B] dark:border-[#223247]"
              >
                <option value="JOB_LOSS">Job Loss</option>
                <option value="MEDICAL">Medical Emergency</option>
                <option value="BUSINESS_SLOWDOWN">Business Slowdown</option>
                <option value="CROP_SEASONAL">Crop / Seasonal</option>
                <option value="DISPUTE">Billing Dispute</option>
                <option value="UNWILLING">Unwilling to Pay</option>
                <option value="FORGOT">Forgot / Oversight</option>
                <option value="COOPERATIVE_COMMITMENT">Cooperative Commitment</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">
                Sentiment ({suggestion.sentiment})
              </label>
              <input
                type="range"
                min="-1"
                max="1"
                step="0.05"
                value={suggestion.sentiment}
                onChange={(e) =>
                  setSuggestion({ ...suggestion, sentiment: Number(e.target.value) })
                }
                className="w-full mt-2"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Promised Date</label>
              <input
                type="date"
                value={suggestion.promisedDate || ''}
                onChange={(e) =>
                  setSuggestion({ ...suggestion, promisedDate: e.target.value || null })
                }
                className="w-full p-2 rounded-lg border dark:bg-[#111C2B] dark:border-[#223247]"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={suggestion.hardshipFlag}
                  onChange={(e) =>
                    setSuggestion({ ...suggestion, hardshipFlag: e.target.checked })
                  }
                />
                <span>Hardship Flag (Soft-Touch)</span>
              </label>
              {suggestion.promisedDate && (
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={createPromise}
                    onChange={(e) => setCreatePromise(e.target.checked)}
                  />
                  <span>Also log Promise-to-Pay</span>
                </label>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>
              Confidence: <strong>{Math.round(suggestion.confidence * 100)}%</strong> ·{' '}
              {suggestion.extractorUsed}
            </span>
            <button
              type="button"
              onClick={() => setSuggestion(null)}
              className="underline text-slate-600"
            >
              Edit text
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleConfirmSave}
            className="w-full py-2.5 rounded-xl bg-[#0D7A5F] text-white font-bold flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Confirm & Save Verbatim Note'}</span>
          </button>
        </div>
      )}

      {error && <div className="text-red-600">{error}</div>}
    </div>
  );
}
