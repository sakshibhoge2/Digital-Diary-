import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Database, KeyRound, Lock, Palette, Shield, Trash2, UserRound, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { diaryAssets } from '../assets/images/diaryAssets';
import { accountService } from './service';
import type { AccountData } from './types';
import { ProfileSection, SecuritySection, PrivacySection, SessionsSection, StorageSection, BackupSection, PreferencesSection } from './AccountSections';
import { ExportBackupDialog, ToolSuspense } from '../components/common/LazyTools';
import { useAuth } from '../hooks/useAuth';
import './account.css';

const sections = [
  ['profile', 'My Profile', UserRound], ['security', 'Account Security', Shield],
  ['privacy', 'Privacy', Lock], ['sessions', 'Active Sessions', KeyRound],
  ['storage', 'Storage', Database], ['backup', 'Backup and Recovery', BookOpen],
  ['preferences', 'Preferences', Palette], ['delete', 'Delete Account', Trash2],
] as const;
type Section = typeof sections[number][0];

export function AccountCentre() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab: Section = sections.find(([id]) => id === requested)?.[0] ?? 'profile';
  const [data, setData] = useState<AccountData | null>(null), [error, setError] = useState('');
  const [exportMode, setExportMode] = useState<'backup' | 'restore' | null>(null);
  const focus = useRef<HTMLElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    const controller = new AbortController(); setError('');
    accountService.get(controller.signal, user?.id).then((value) => { if (!controller.signal.aborted) setData(value); })
      .catch(() => { if (!controller.signal.aborted) setError('Unable to load account settings. Please try again.'); });
    return () => controller.abort();
  }, [attempt, user?.id]);
  function select(id: Section) { setParams({ tab: id }, { replace: true }); }
  return <main className="account-scene" style={{ backgroundImage: 'url("' + diaryAssets.background + '")' }}>
    <div className="account-top"><span>Dear Diary</span><Link to="/bookshelf"><X size={18} /> Back to bookshelf</Link></div>
    <div className="account-notebook" style={{ '--account-paper': 'url("' + diaryAssets.paper + '")' } as React.CSSProperties}>
      <nav className="account-tabs" aria-label="Account settings sections">
        <p className="account-eyebrow">Account & privacy</p>
        {sections.map(([id, label, Icon]) => <button key={id} type="button" aria-current={tab === id ? 'page' : undefined}
          onClick={() => select(id)}><Icon size={17} aria-hidden="true" />{label}</button>)}
      </nav>
      <section className="account-content" aria-label={sections.find(([id]) => id === tab)?.[1]}>
        <h1>{sections.find(([id]) => id === tab)?.[1]}</h1>
        {error ? <p role="alert">{error} <button onClick={refresh}>Retry</button></p> : !data ? <p role="status">Opening settings…</p> : <>
          {tab === 'profile' && <ProfileSection data={data} refresh={refresh} />}
          {tab === 'security' && <SecuritySection data={data} refresh={refresh} />}
          {tab === 'privacy' && <PrivacySection initial={data.preferences} saved={refresh} />}
          {tab === 'privacy' && <p><Link to="/privacy">Read the privacy notice</Link> · <Link to="/help">Help</Link></p>}
          {tab === 'sessions' && <SessionsSection />}
          {tab === 'storage' && <StorageSection />}
          {tab === 'backup' && <BackupSection data={data} open={(mode, element) => { focus.current = element; setExportMode(mode); }} />}
          {tab === 'preferences' && <PreferencesSection initial={data.preferences} saved={refresh} />}
          {tab === 'delete' && <><p>Deleting your account permanently removes your application data. You can download an encrypted backup first.</p>
            <Link className="account-button danger" to="/account/delete">Continue to account deletion</Link></>}
        </>}
      </section>
    </div>
    {exportMode && <ToolSuspense><ExportBackupDialog initialMode={exportMode} returnFocus={focus.current}
      onClose={() => { setExportMode(null); refresh(); }} /></ToolSuspense>}
  </main>;
}
