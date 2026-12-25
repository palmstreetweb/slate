import { describe, expect, it } from 'vitest';
import { buildInviteEmail, inviteEmailSubject } from '../neon/functions/invite-send/inviteEmail.js';

describe('buildInviteEmail', () => {
  const base = {
    inviterEmail: 'alex@example.com',
    formName: 'Nursing Study Questionnaire',
    editUrl: 'https://slate.example/forms/f_abc123def456/edit',
  };

  it('names the inviter and the form, and links to the studio edit URL', () => {
    const email = buildInviteEmail(base);
    expect(email.subject).toBe('You’re invited to edit “Nursing Study Questionnaire” on Slate');
    expect(email.html).toContain('alex@example.com');
    expect(email.html).toContain('Nursing Study Questionnaire');
    expect(email.html).toContain('https://slate.example/forms/f_abc123def456/edit');
    expect(email.html).toContain('Open the form');
    expect(email.html).toContain('Open Slate with this email address to get started.');
    expect(email.html).not.toContain('create one with this same address');
    expect(email.html).not.toContain('Sign in to Slate with this email address');
    expect(email.text).toContain('https://slate.example/forms/f_abc123def456/edit');
  });

  it('hides the preheader without painting it the body colour', () => {
    const email = buildInviteEmail(base);
    expect(email.html).toContain('mso-hide:all');
    expect(email.html).not.toContain('opacity:0;color:#15181D');
  });

  it('escapes the form name and refuses a non-https link', () => {
    const email = buildInviteEmail({
      ...base,
      formName: '<img src=x onerror=alert(1)>',
    });
    expect(email.html).not.toContain('<img src=x');
    expect(inviteEmailSubject('X')).toContain('X');
    expect(() => buildInviteEmail({ ...base, editUrl: 'javascript:alert(1)' })).toThrow();
  });
});
