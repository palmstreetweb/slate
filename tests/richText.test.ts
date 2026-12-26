import { describe, expect, it } from 'vitest';
import {
  applyHref,
  applyMark,
  marksInRange,
  normalizePhraseHref,
  parseRuns,
  plainText,
  reattachMarks,
  sanitizePhraseLinks,
  serializeRuns,
} from '@/logic/richText.js';

describe('richText', () => {
  it('leaves plain copy unchanged', () => {
    expect(plainText('Choose all that apply')).toBe('Choose all that apply');
    expect(parseRuns('Choose all that apply')).toEqual([
      { text: 'Choose all that apply', marks: {} },
    ]);
  });

  it('parses and serializes combined marks', () => {
    const marked = 'Choose [[b,d=sweep:all that apply]] first.';
    expect(plainText(marked)).toBe('Choose all that apply first.');
    expect(serializeRuns(parseRuns(marked))).toBe(marked);
  });

  it('keeps unknown marks as literal text', () => {
    expect(plainText('Keep [[nope:this]] here')).toBe('Keep [[nope:this]] here');
  });

  it('applies a mark to a plain-text range', () => {
    const next = applyMark('Choose all that apply first.', 7, 21, 'bold');
    expect(next).toBe('Choose [[b:all that apply]] first.');
    expect(marksInRange(next, 7, 21).bold).toBe(true);
  });

  it('toggles a draw style and drops a plain underline', () => {
    const underlined = applyMark('all that apply', 0, 14, 'underline');
    expect(underlined).toBe('[[u:all that apply]]');
    const drawn = applyMark(underlined, 0, 14, 'sweep');
    expect(drawn).toBe('[[d=sweep:all that apply]]');
    expect(applyMark(drawn, 0, 14, 'sweep')).toBe('all that apply');
  });

  it('reads an old wave mark as a sweep', () => {
    expect(serializeRuns(parseRuns('Choose [[d=wave:all that apply]] first.'))).toBe(
      'Choose [[d=sweep:all that apply]] first.',
    );
  });

  it('stores a circle draw as its own design', () => {
    expect(applyMark('talk', 0, 4, 'circle')).toBe('[[d=circle:talk]]');
    expect(applyMark('[[d=circle:talk]]', 0, 4, 'box')).toBe('[[d=box:talk]]');
  });

  it('stores a draw time and plays medium as the default', () => {
    const slow = applyMark('talk', 0, 4, 'slow');
    expect(slow).toBe('[[d=sweep,t=slow:talk]]');
    expect(applyMark(slow, 0, 4, 'medium')).toBe('[[d=sweep:talk]]');
  });

  it('reattaches marks after a plain inspector edit', () => {
    const old = 'Choose [[d=sweep:all that apply]] first.';
    expect(reattachMarks(old, 'Please choose all that apply first.')).toBe(
      'Please choose [[d=sweep:all that apply]] first.',
    );
    expect(reattachMarks(old, 'Choose something else.')).toBe('Choose something else.');
  });

  it('keeps a colon inside marked words', () => {
    expect(plainText('[[b:Note: read this]]')).toBe('Note: read this');
    expect(serializeRuns(parseRuns('[[b:Note: read this]]'))).toBe('[[b:Note: read this]]');
  });
});

describe('phrase links', () => {
  it('normalizes web, mail, and phone addresses', () => {
    expect(normalizePhraseHref('https://jw.org/medical')).toBe('https://jw.org/medical');
    expect(normalizePhraseHref('http://example.com/a')).toBe('http://example.com/a');
    expect(normalizePhraseHref('jw.org/medical')).toBe('https://jw.org/medical');
    expect(normalizePhraseHref('shara-poster.vercel.app/links/results')).toBe(
      'https://shara-poster.vercel.app/links/results',
    );
    expect(normalizePhraseHref('mailto:hello@example.com')).toBe('mailto:hello@example.com');
    expect(normalizePhraseHref('hello@example.com')).toBe('mailto:hello@example.com');
    expect(normalizePhraseHref('tel:+1 555 0100')).toBe('tel:+15550100');
  });

  it('rejects unsafe schemes', () => {
    expect(normalizePhraseHref('javascript:alert(1)')).toBeNull();
    expect(normalizePhraseHref('data:text/html,hi')).toBeNull();
    expect(normalizePhraseHref('vbscript:msgbox(1)')).toBeNull();
    expect(normalizePhraseHref('file:///etc/passwd')).toBeNull();
  });

  it('stores a link beside bold and a draw mark', () => {
    const linked = applyHref('Read the site today.', 9, 13, 'jw.org/medical');
    expect(linked).toBe('Read the [[h=https%3A%2F%2Fjw.org%2Fmedical:site]] today.');
    const bold = applyMark(linked, 9, 13, 'bold');
    expect(bold).toBe('Read the [[b,h=https%3A%2F%2Fjw.org%2Fmedical:site]] today.');
    const drawn = applyMark(bold, 9, 13, 'circle');
    expect(drawn).toBe('Read the [[b,d=circle,h=https%3A%2F%2Fjw.org%2Fmedical:site]] today.');
    expect(marksInRange(drawn, 9, 13).href).toBe('https://jw.org/medical');
    expect(applyHref(drawn, 9, 13, null)).toBe('Read the [[b,d=circle:site]] today.');
  });

  it('strips an unsafe stored link and keeps the words', () => {
    expect(sanitizePhraseLinks('Open [[h=javascript%3Aalert%281%29:this]] now.')).toBe(
      'Open this now.',
    );
    expect(sanitizePhraseLinks('Open [[b,h=javascript%3Aalert%281%29:this]] now.')).toBe(
      'Open [[b:this]] now.',
    );
  });
});
