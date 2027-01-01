import { defineConfig } from '@neon/config/v1';

/**
 * Neon backend-as-code for Slate (ADR-029).
 * Link the project (`neonctl auth` + project link), then `npx neonctl@latest deploy`.
 */
export default defineConfig({
  preview: {
    storage: {
      buckets: {
        'form-uploads': {
          access: 'private',
        },
      },
    },
    functions: {
      submitresponse: {
        name: 'Slate public form submit',
        source: './neon/functions/submit-response/index.ts',
      },
      storagesign: {
        name: 'Slate Object Storage presign',
        source: './neon/functions/storage-sign/index.ts',
      },
      authemail: {
        name: 'Slate branded auth email',
        source: './neon/functions/auth-email/index.ts',
      },
      invitesend: {
        name: 'Slate collaborator invite emails',
        source: './neon/functions/invite-send/index.ts',
      },
      notifysend: {
        name: 'Slate new-response emails',
        source: './neon/functions/notify-send/index.ts',
        // ADR-072 addendum (2027-01-01): keep the trigger declared so `neon deploy`
        // can reconcile it, but leave it off. A 5-minute poll wakes Neon Postgres
        // even when no email is due, and omitted `enabled` defaults to true.
        triggers: [
          {
            type: 'schedule',
            name: 'response-emails',
            cron: '*/5 * * * *',
            functionPath: '/run',
            enabled: false,
          },
        ],
      },
    },
  },
});
