/**
 * Read and write the marked copy strings the live-preview toolbar edits.
 */

import type { Question } from '@/index.js';

type Listed = { value: string; label: string; description?: string };

function listOf(
  q: Question,
  key: 'options' | 'rows' | 'columns' | 'slots' | 'items',
): Listed[] | null {
  const value = (q as unknown as Record<string, unknown>)[key];
  return Array.isArray(value) ? (value as Listed[]) : null;
}

function patchList(
  q: Question,
  key: 'options' | 'rows' | 'columns' | 'slots' | 'items',
  value: string,
  field: 'label' | 'description',
  text: string,
): Partial<Question> | null {
  const list = listOf(q, key);
  if (!list) return null;
  const next = list.map((item) => (item.value === value ? { ...item, [field]: text } : item));
  return { [key]: next } as Partial<Question>;
}

export function readCopy(q: Question, path: string): string | null {
  if (path === 'title' && 'title' in q && typeof q.title === 'string') return q.title;
  if (path === 'description' && 'description' in q && typeof q.description === 'string') {
    return q.description;
  }
  if (path === 'subtitle' && 'subtitle' in q && typeof q.subtitle === 'string') return q.subtitle;
  if (path === 'body' && 'body' in q && typeof q.body === 'string') return q.body;
  const [kind, value] = path.split(':');
  if (!value) return null;
  if (kind === 'option' || kind === 'optionDesc') {
    const item =
      listOf(q, 'options')?.find((o) => o.value === value) ??
      listOf(q, 'items')?.find((o) => o.value === value);
    if (!item) return null;
    return kind === 'option' ? item.label : (item.description ?? '');
  }
  if (kind === 'row') return listOf(q, 'rows')?.find((o) => o.value === value)?.label ?? null;
  if (kind === 'col') return listOf(q, 'columns')?.find((o) => o.value === value)?.label ?? null;
  if (kind === 'slot' || kind === 'slotDesc') {
    const item = listOf(q, 'slots')?.find((o) => o.value === value);
    if (!item) return null;
    return kind === 'slot' ? item.label : (item.description ?? '');
  }
  if (kind === 'choice' && q.type === 'yes_no') {
    return value === 'yes' ? (q.yesLabel ?? 'Yes') : value === 'no' ? (q.noLabel ?? 'No') : null;
  }
  if (kind === 'choice' && q.type === 'legal') {
    return value === 'accept'
      ? (q.acceptLabel ?? 'I accept')
      : value === 'decline'
        ? (q.declineLabel ?? "I don't accept")
        : null;
  }
  return null;
}

export function writeCopy(q: Question, path: string, text: string): Partial<Question> | null {
  if (path === 'title') return { title: text } as Partial<Question>;
  if (path === 'description') return { description: text || undefined } as Partial<Question>;
  if (path === 'subtitle') return { subtitle: text || undefined } as Partial<Question>;
  if (path === 'body') return { body: text || undefined } as Partial<Question>;
  const [kind, value] = path.split(':');
  if (!value) return null;
  if (kind === 'option') {
    return (
      patchList(q, 'options', value, 'label', text) ?? patchList(q, 'items', value, 'label', text)
    );
  }
  if (kind === 'optionDesc') {
    return (
      patchList(q, 'options', value, 'description', text) ??
      patchList(q, 'items', value, 'description', text)
    );
  }
  if (kind === 'row') return patchList(q, 'rows', value, 'label', text);
  if (kind === 'col') return patchList(q, 'columns', value, 'label', text);
  if (kind === 'slot') return patchList(q, 'slots', value, 'label', text);
  if (kind === 'slotDesc') return patchList(q, 'slots', value, 'description', text);
  if (kind === 'choice' && q.type === 'yes_no') {
    if (value === 'yes') return { yesLabel: text } as Partial<Question>;
    if (value === 'no') return { noLabel: text } as Partial<Question>;
  }
  if (kind === 'choice' && q.type === 'legal') {
    if (value === 'accept') return { acceptLabel: text } as Partial<Question>;
    if (value === 'decline') return { declineLabel: text } as Partial<Question>;
  }
  return null;
}
