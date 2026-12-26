import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Form, defineSchema } from '@/index.js';
import { RichText } from '@/components/RichText.js';

describe('phrase styling', () => {
  it('renders marked description copy and leaves the words readable', () => {
    const schema = defineSchema({
      brand: { name: 'Preview' },
      theme: 'editorial',
      themeMode: 'light',
      questions: [
        {
          id: 'q1',
          type: 'short_text',
          title: 'Your name?',
          description: 'Choose [[d=sweep:all that apply]] first.',
        },
        { id: 'thanks', type: 'thanks', title: 'Thanks.' },
      ],
    });
    const { container } = render(<Form schema={schema} onSubmit={() => undefined} />);
    const desc = container.querySelector('.slate-q-desc');
    expect(desc?.textContent).toBe('Choose all that apply first.');
    expect(desc?.querySelector('.slate-em--draw-sweep')?.textContent).toBe('all that apply');
  });

  it('plays a slow draw at the stored duration', () => {
    const schema = defineSchema({
      brand: { name: 'Preview' },
      theme: 'editorial',
      themeMode: 'light',
      questions: [
        {
          id: 'q1',
          type: 'short_text',
          title: 'Your name?',
          description: 'Choose [[d=sweep,t=slow:all that apply]] first.',
        },
        { id: 'thanks', type: 'thanks', title: 'Thanks.' },
      ],
    });
    const { container } = render(<Form schema={schema} onSubmit={() => undefined} />);
    const mark = container.querySelector('.slate-em--draw-sweep') as HTMLElement | null;
    expect(mark?.classList.contains('slate-em--time-slow')).toBe(true);
  });

  it('renders a thanks subtitle link and keeps mail links in the same tab', () => {
    const schema = defineSchema({
      brand: { name: 'Preview' },
      theme: 'sunset',
      themeMode: 'light',
      questions: [
        {
          id: 'thanks',
          type: 'thanks',
          title: 'Thanks.',
          subtitle:
            'Read [[h=https%3A%2F%2Fjw.org%2Fmedical:the site]] or [[h=mailto%3Ahello%40example.com:write us]].',
        },
      ],
    });
    const { container } = render(<Form schema={schema} onSubmit={() => undefined} />);
    const links = container.querySelectorAll('.slate-subtitle a.slate-em');
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe('https://jw.org/medical');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[1]?.getAttribute('href')).toBe('mailto:hello@example.com');
    expect(links[1]?.getAttribute('target')).toBeNull();
  });

  it('renders a linked phrase that is also bold, underlined, and drawn', () => {
    const schema = defineSchema({
      brand: { name: 'Preview' },
      theme: 'editorial',
      themeMode: 'light',
      questions: [
        {
          id: 'q1',
          type: 'short_text',
          title: 'Your name?',
          description:
            'See [[b,u,h=https%3A%2F%2Fexample.com%2F:the note]] and [[d=circle,h=https%3A%2F%2Fexample.com%2F:the mark]].',
        },
        { id: 'thanks', type: 'thanks', title: 'Thanks.' },
      ],
    });
    const { container } = render(<Form schema={schema} onSubmit={() => undefined} />);
    const note = container.querySelector('.slate-q-desc a.slate-em--bold.slate-em--underline');
    const mark = container.querySelector('.slate-q-desc a.slate-em--draw-circle');
    expect(note?.getAttribute('href')).toBe('https://example.com/');
    expect(note?.textContent).toBe('the note');
    expect(mark?.getAttribute('href')).toBe('https://example.com/');
    expect(mark?.textContent).toBe('the mark');
  });

  it('does not turn an unsafe stored address into a link', () => {
    const schema = defineSchema({
      brand: { name: 'Preview' },
      theme: 'editorial',
      themeMode: 'light',
      questions: [
        {
          id: 'q1',
          type: 'short_text',
          title: 'Your name?',
          description: 'Open [[h=javascript%3Aalert%281%29:this]] now.',
        },
        { id: 'thanks', type: 'thanks', title: 'Thanks.' },
      ],
    });
    const { container } = render(<Form schema={schema} onSubmit={() => undefined} />);
    expect(container.querySelector('.slate-q-desc a')).toBeNull();
    expect(container.querySelector('.slate-q-desc')?.textContent).toBe('Open this now.');
  });

  it('keeps a preview link from navigating so the owner can still highlight it', () => {
    const { container } = render(
      <div
        data-slate-forms=""
        data-slate-preview=""
        onClickCapture={(event) => {
          const link = (event.target as Element | null)?.closest?.('a');
          if (link) event.preventDefault();
        }}
      >
        <RichText text="Read [[h=https%3A%2F%2Fjw.org%2Fmedical:the site]] first." />
      </div>,
    );
    const link = container.querySelector('a.slate-em') as HTMLAnchorElement;
    expect(fireEvent.click(link)).toBe(false);
  });

  it('leaves unmarked titles as plain text', () => {
    const schema = defineSchema({
      brand: { name: 'Preview' },
      theme: 'editorial',
      themeMode: 'light',
      questions: [
        { id: 'q1', type: 'short_text', title: 'Your name?' },
        { id: 'thanks', type: 'thanks', title: 'Thanks.' },
      ],
    });
    const { container } = render(<Form schema={schema} onSubmit={() => undefined} />);
    expect(container.querySelector('.slate-title')?.textContent).toBe('Your name?');
    expect(container.querySelector('.slate-em')).toBeNull();
  });
});
