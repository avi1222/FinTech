import { describe, expect, it } from 'vitest';
import { classifySentimentLabel, MultilingualLexiconExtractor } from '../adapters/insightExtractor.js';

describe('Multilingual Sentiment Classifier (3-Way Split & Hardship)', () => {
  const extractor = new MultilingualLexiconExtractor();

  it('classifies neutral band -0.2 to +0.2 as NEUTRAL', () => {
    expect(classifySentimentLabel(0)).toBe('NEUTRAL');
    expect(classifySentimentLabel(0.2)).toBe('NEUTRAL');
    expect(classifySentimentLabel(-0.2)).toBe('NEUTRAL');
    expect(classifySentimentLabel(0.21)).toBe('POSITIVE');
    expect(classifySentimentLabel(-0.21)).toBe('NEGATIVE');
  });

  it('detects Hindi hardship + negative sentiment', async () => {
    const res = await extractor.extract('मेरी नौकरी चली गई है, अस्पताल का खर्च आ गया', 'hi');
    expect(res.hardshipFlag).toBe(true);
    expect(res.sentimentLabel).toBe('NEGATIVE');
    expect(res.sentiment).toBeLessThan(-0.2);
  });

  it('detects cooperative positive commitment across languages', async () => {
    const res = await extractor.extract('Sir main 15 tarikh ko salary aane par EMI bhar dunga, thank you', 'hi');
    expect(res.hardshipFlag).toBe(false);
    expect(res.sentimentLabel).toBe('POSITIVE');
    expect(res.sentiment).toBeGreaterThan(0.2);
  });

  it('outputs NEUTRAL on short factual/ambiguous statements', async () => {
    const res = await extractor.extract('Call back after 5 pm regarding statement', 'en');
    expect(res.sentimentLabel).toBe('NEUTRAL');
  });
});
