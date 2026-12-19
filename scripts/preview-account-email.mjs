import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

// This command generates local fictional previews and never invokes delivery.
Object.assign(process.env, { NODE_ENV: 'test', SESSION_SECRET: randomBytes(48).toString('base64url'),
  MONGODB_URI: '', RESEND_API_KEY: '', EMAIL_FROM: 'preview@example.invalid', CLIENT_URL: 'http://localhost:5173' });
const { accountEmailTemplate } = await import('../backend/src/services/account-email.ts');
const directory = new URL('../test-results/phase-20/email-preview/', import.meta.url);
await mkdir(directory, { recursive: true });
for (const kind of ['verify', 'change', 'reset']) {
  const message = accountEmailTemplate(kind, 'https://example.invalid/account/action#preview=' + kind, 'reader@example.invalid');
  await writeFile(new URL(kind + '.html', directory), message.html);
}
console.info('Fictional email previews written to test-results/phase-20/email-preview/.');
