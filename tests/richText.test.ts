import { describe, expect, it } from 'vitest';
import {
  applyMark,
  marksInRange,
  parseRuns,
  plainText,
  reattachMarks,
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
});
