import { Link } from 'react-router-dom';
import { informationLinks, type InformationPath as Page } from './links';
import './information.css';
type Section = { title: string; paragraphs: string[] };

const content: Record<Page, Section[]> = {
  '/privacy': [
    { title: 'Account information', paragraphs: [
      'Dear Diary uses your name and email address to identify your account. Your login password is stored as an Argon2id hash. The service also stores session records, account preferences and operational information such as timestamps. Browser and device descriptions may appear in active sessions.',
      'Your email is optional to verify. If email delivery is configured, the email provider receives the address and message needed to deliver verification or recovery links.',
    ] },
    { title: 'Your private diary', paragraphs: [
      'The browser encrypts diary titles, cover choices, entries, photographs, drawings, signatures and private diary settings with your vault key before sending them to the service. Private profile details entered in the encrypted profile area are also encrypted.',
      'The service can see your account identity, record identifiers, ownership, timestamps, revision numbers, ciphertext sizes and request metadata. Some account preferences and settings are stored in readable form. Requests for public artwork can reveal which assets were viewed.',
    ] },
    { title: 'Storage and providers', paragraphs: [
      'The application runs on Vercel and uses MongoDB Atlas for account, session and encrypted data storage. Hosting and database providers may process operational logs and network information. Resend is used only when email delivery is configured.',
      'Encrypted recovery drafts may be stored in your browser on this device. Downloads, printed pages and clipboard copies are outside the application’s control.',
    ] },
    { title: 'Deletion and retention', paragraphs: [
      'Account deletion removes the application’s account records, sessions, vault and associated diary data after confirmation. Interrupted deletion can be resumed by signing in. Copies in backups, provider retention systems or files you downloaded may remain until separately removed.',
      'The application does not establish a fixed retention period for infrastructure logs or provider backups. Contact the service owner through a channel you already know for questions about retention.',
    ] },
  ],
  '/terms': [
    { title: 'Using Dear Diary', paragraphs: [
      'Use the service for content you have permission to store. Keep your account credentials, vault passphrase and recovery key private. Avoid sharing access to an unlocked browser session.',
      'The application is provided as a personal writing tool. Availability can be affected by maintenance, connectivity and third-party services. Keep independent copies of important material.',
    ] },
    { title: 'Your content and backups', paragraphs: [
      'You are responsible for the content you enter and for protecting exported PDFs, printed pages and encrypted backup files. A backup requires its own passphrase for restoration.',
      'Account deletion removes application data. Exports and copies held outside the application remain under your control.',
    ] },
    { title: 'Access and limitations', paragraphs: [
      'A vault recovery key can recover the vault after account sign-in. It cannot reset a forgotten login password. Email-based login recovery is available only when email delivery is configured.',
      'If both the vault passphrase and recovery key are lost, the encrypted diary may be unrecoverable. No independent security certification is claimed.',
    ] },
  ],
  '/help': [
    { title: 'Sign in and unlock', paragraphs: [
      'Open your diary to register or sign in. Set up a separate vault passphrase and save the recovery key somewhere safe. After signing in on a new visit, unlock the vault to open your bookshelf.',
      'If you forget your vault passphrase, use your recovery key after signing in to set a new one. A vault key cannot reset your login password. Email password recovery depends on email delivery being configured.',
    ] },
    { title: 'Writing and saving', paragraphs: [
      'Create a diary from the bookshelf, then open it to write, draw, add photographs or place stationery. The save indicator changes to Saved after the server confirms the write.',
      'When a connection fails, the editor can keep an encrypted recovery draft on this device if browser storage is available. Reconnect, unlock the same vault and choose the recovery draft. Browser data can be cleared or evicted.',
    ] },
    { title: 'Backups and settings', paragraphs: [
      'Use Export & Backup to prepare a PDF or an encrypted backup. PDFs and printouts contain readable content. Keep the backup passphrase separately and test your backup before relying on it.',
      'Account and privacy settings let you change your login password, manage sessions, adjust automatic locking and request account deletion.',
    ] },
  ],
  '/about': [
    { title: 'A personal writing space', paragraphs: [
      'Dear Diary is a digital journal with a leather-bound reading experience, private writing, photographs, stationery, a calendar and personalisation.',
      'The vault encrypts private diary content in your browser. Your account and some operational metadata remain visible to the service. Read the privacy page for details and limitations.',
    ] },
  ],
};

export function InformationPage({ path }: { path: Page }) {
  const title = informationLinks.find((item) => item.path === path)!.title;
  return <main className="information-scene">
    <article className="information-paper">
      <Link className="information-home" to="/">← Dear Diary home</Link>
      <p className="information-eyebrow">Dear Diary</p>
      <h1>{title}</h1>
      {content[path].map((section) => <section key={section.title}>
        <h2>{section.title}</h2>
        {section.paragraphs.map((text) => <p key={text}>{text}</p>)}
      </section>)}
      <nav aria-label="Information pages" className="information-links">
        {informationLinks.map((item) => <Link key={item.path} to={item.path}
          aria-current={item.path === path ? 'page' : undefined}>{item.title}</Link>)}
      </nav>
    </article>
  </main>;
}

export function NotFoundPage() {
  return <main className="information-scene"><article className="information-paper">
    <p className="information-eyebrow">Dear Diary</p><h1>Page not found</h1>
    <p>This page could not be found.</p><Link className="information-home" to="/">← Dear Diary home</Link>
  </article></main>;
}
