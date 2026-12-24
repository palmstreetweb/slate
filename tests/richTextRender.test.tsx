import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Form, defineSchema } from '@/index.js';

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
