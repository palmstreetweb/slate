/**
 * Legal / Consent: Decline ends the form (nothing sent, Back returns), the
 * terms text takes the owner's size, and any answer question can carry a
 * description under its title (2026-12-18).
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Form, defineSchema } from '@/index.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const base = { brand: { name: 'Study' }, theme: 'classic', themeMode: 'light' } as const;

const schema = (bodySize?: 'sm' | 'md' | 'lg') =>
  defineSchema({
    ...base,
    questions: [
      {
        id: 'consent',
        type: 'legal',
        title: 'Consent',
        body: 'Your answers are anonymous.',
        acceptLabel: 'Accept',
        declineLabel: 'Decline',
        ...(bodySize ? { bodySize } : {}),
      },
      {
        id: 'q1',
        type: 'short_text',
        title: 'Your feelings?',
        description: 'Scenario: an unconscious patient\nwith a blood card.',
      },
      { id: 'done', type: 'thanks', title: 'Thanks!' },
    ],
  });

describe('Legal / Consent Decline', () => {
  it('ends the form without sending, and Back returns to the question', async () => {
    const onSubmit = vi.fn();
    const { container } = render(<Form schema={schema()} onSubmit={onSubmit} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Decline/ }));
    await waitFor(() => expect(screen.getByText('Thanks for your time.')).toBeTruthy(), {
      timeout: 3000,
    });
    expect(screen.queryByText('Your feelings?')).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(container.querySelector('.slate-footer')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /Accept/ })).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: /Accept/ }));
    await waitFor(() => expect(screen.getByText('Your feelings?')).toBeTruthy(), {
      timeout: 3000,
    });
  });

  it('Accept moves on as before', async () => {
    render(<Form schema={schema()} onSubmit={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Accept/ }));
    await waitFor(() => expect(screen.getByText('Your feelings?')).toBeTruthy(), {
      timeout: 3000,
    });
  });
});

describe('terms text size', () => {
  it.each([
    [undefined, 'md'],
    ['sm', 'sm'],
    ['lg', 'lg'],
  ] as const)('%s renders the %s size', async (size, cls) => {
    render(<Form schema={schema(size)} onSubmit={vi.fn()} />);
    expect((await screen.findByText('Your answers are anonymous.')).className).toContain(
      `slate-legal-body--${cls}`,
    );
  });
});

describe('question description', () => {
  it('shows under the title', async () => {
    render(<Form schema={schema()} onSubmit={vi.fn()} />);
    fireEvent.click(await screen.findByRole('radio', { name: /Accept/ }));
    const desc = await screen.findByText(/Scenario: an unconscious patient/, {}, { timeout: 3000 });
    expect(desc.className).toContain('slate-q-desc');
    expect(desc.previousElementSibling?.textContent).toBe('Your feelings?');
  });
});
