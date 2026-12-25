/**
 * Collaborator invite email (ADR-079). Same look as the sign-in and
 * new-response mail, without a logo attachment. The link host comes from
 * STUDIO_URL so it can match the From domain once Slate has a custom domain.
 */

export const INVITE_EMAIL_FROM = 'Slate <notifications@palmstreetweb.com>';
export const INVITE_REPLY_TO = 'Palm Street Web <hello@palmstreetweb.com>';

const BG = '#15181D';
const PANEL = '#1E232B';
const INK = '#F2EFE8';
const MUTED = '#8A93A1';
const LINE = '#2D333D';
const RED = '#E23B2D';
const FOOT = '#6B7280';
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const NAME_MAX = 80;

export type InviteEmailInput = {
  inviterEmail: string;
  formName: string;
  /** `{studio}/forms/{id}/edit` */
  editUrl: string;
};

export function cleanFormName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const flat = name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ');
  const trimmed = flat.trim();
  const chars = Array.from(trimmed);
  const short = chars.length > NAME_MAX ? `${chars.slice(0, NAME_MAX - 1).join('')}…` : trimmed;
  return short || 'Untitled form';
}

export function inviteEmailSubject(formName: string): string {
  return `You’re invited to edit “${cleanFormName(formName)}” on Slate`;
}

export function buildInviteEmail(input: InviteEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const formName = cleanFormName(input.formName);
  const inviter = cleanEmail(input.inviterEmail);
  const editUrl = safeHttpsLink(input.editUrl);
  if (!inviter || !editUrl) throw new Error('invite email needs an inviter and an https link');
  const subject = inviteEmailSubject(formName);
  const preheader = `${inviter} invited you to edit ${formName} on Slate.`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <meta name="color-scheme" content="dark"/>
  <meta name="supported-color-schemes" content="dark"/>
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BG};">
  ${preheaderHtml(preheader)}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${BG}" style="background:${BG};">
    <tr>
      <td align="center" style="padding:40px 16px 48px;">
        <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:520px;max-width:100%;">
          <tr>
            <td>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PANEL};border:1px solid ${LINE};border-radius:20px;overflow:hidden;">
                <tr>
                  <td height="4" bgcolor="${RED}" style="background:${RED};font-size:0;line-height:4px;height:4px;">&nbsp;</td>
                </tr>
                <tr>
                  <td style="padding:36px 36px 40px;">
                    <p style="margin:0 0 12px;font:700 11px/1 ${SANS};letter-spacing:.2em;text-transform:uppercase;color:${MUTED};">Slate</p>
                    <h1 style="margin:0 0 12px;font:600 28px/1.2 ${SANS};color:${INK};letter-spacing:-0.03em;">You’re invited.</h1>
                    <p style="margin:0 0 32px;font:400 15px/1.6 ${SANS};color:${MUTED};"><span style="color:${INK};">${escapeHtml(inviter)}</span> invited you to edit <span style="color:${INK};">${escapeHtml(formName)}</span> and view its responses. Open Slate with this email address to get started.</p>
                    <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto;">
                      <tr>
                        <td align="center" bgcolor="${RED}" style="background:${RED};border-radius:999px;">
                          <a href="${escapeHtml(editUrl)}" style="display:inline-block;background:${RED};color:${INK};font:600 15px/1 ${SANS};text-decoration:none;padding:16px 36px;border-radius:999px;letter-spacing:.02em;">Open the form</a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin:28px 0 0;font:400 12px/1.55 ${SANS};color:${MUTED};word-break:break-all;">If the button does not work, paste this link into your browser:<br/><a href="${escapeHtml(editUrl)}" style="color:${INK};text-decoration:underline;">${escapeHtml(editUrl)}</a></p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:24px 12px 0;font:400 12px/1.55 ${SANS};color:${FOOT};">
              If you were not expecting this, you can ignore it.<br/>
              <span style="color:${MUTED};">Palm Street Web · Slate</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${inviter} invited you to edit “${formName}” on Slate.`,
    '',
    'Open Slate with this email address to get started:',
    editUrl,
    '',
    'If you were not expecting this, you can ignore it.',
  ].join('\n');

  return { subject, html, text };
}

/** Inbox preview line. Hidden with the usual clip, never painted the same colour as the body. */
export function preheaderHtml(text: string): string {
  return `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(text)}</div>`;
}

function cleanEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return null;
  }
  return email;
}

function safeHttpsLink(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
