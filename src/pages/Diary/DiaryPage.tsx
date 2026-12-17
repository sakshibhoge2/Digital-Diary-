import { lazy, Suspense, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { diaryAssets } from '../../assets/images/diaryAssets';
import { useAuth } from '../../hooks/useAuth';
import { useVault } from '../../hooks/useVault';
import { readDiary, useDiaryLibrary, type ShelfDiary } from '../../context/DiaryLibraryContext';
import { diaryService } from '../../services/diaryService';
import '../Bookshelf/bookshelf.css';

const WritingDesk = lazy(() => import('../../writing/WritingDesk').then((m) => ({ default: m.WritingDesk })));
export function DiaryPage() {
  const { diaryId = '' } = useParams();
  const { user } = useAuth();
  const { key } = useVault();
  const library = useDiaryLibrary();
  const cached = library.diaries.find((d) => d.id === diaryId);
  const [loaded, setLoaded] = useState<ShelfDiary | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cached || !key || !user || library.loading) return;
    const controller = new AbortController();
    setError(''); setLoaded(null);
    diaryService.get(diaryId, controller.signal)
      .then(({ diary }) => readDiary(key, user.id, diary))
      .then((row) => { if (!controller.signal.aborted) setLoaded(row); })
      .catch(() => { if (!controller.signal.aborted) setError('Unable to open this diary.'); });
    return () => controller.abort();
  }, [cached, key, user, diaryId, library.loading, attempt]);
  const diary = cached ?? (loaded?.id === diaryId ? loaded : null);
  if (diary?.metadata) return <Suspense fallback={<div className="detail-notice" role="status">Opening writing pages…</div>}>
    <WritingDesk key={diary.id} diaryId={diary.id} cover={diary.metadata.cover} coverTitle={diary.metadata.title} />
  </Suspense>;
  return <main className="diary-desk" style={{ backgroundImage: 'url("' + diaryAssets.background + '")' }}>
    <Link className="back-to-shelf" to="/bookshelf"><ArrowLeft size={19} /> Back to bookshelf</Link>
    {diary && !diary.metadata ? <div className="detail-notice" role="alert">This diary’s metadata could not be decrypted. It has not been changed.</div>
      : error ? <div className="detail-notice" role="alert">{error} <button onClick={() => setAttempt((n) => n + 1)}>Try again</button></div>
      : <div className="detail-notice" role="status">Opening diary…</div>}
  </main>;
}
