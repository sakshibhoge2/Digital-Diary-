import { diaryAssets } from '../assets/images/diaryAssets';
import { preloadDeskEnvironment } from '../personalisation/DeskBackdrop';
import { deskCatalog, type DeskName } from '../personalisation/deskCatalog';

let pending: Promise<void> | undefined;
let writingDesk: typeof import('../writing/WritingDesk')['WritingDesk'] | undefined;

export function loadWritingDesk() {
  return import('../writing/WritingDesk').then((module) => {
    writingDesk = module.WritingDesk;
    return { default: module.WritingDesk };
  });
}

export function getPreloadedWritingDesk() { return writingDesk; }

export function preloadPresentation(environment: DeskName = deskCatalog[0].name) {
  if (!pending) {
    const images = [diaryAssets.innerCover, diaryAssets.paper].map((url) => new Promise<void>((resolve) => {
      const image = new Image();
      image.onload = () => { void (image.decode?.() ?? Promise.resolve()).catch(() => {}).then(resolve); };
      image.onerror = () => resolve(); image.src = url;
    }));
    pending = Promise.all([import('../components/three/DiaryScene').catch(() => null),
      loadWritingDesk().catch(() => null), ...images]).then(() => {});
  }
  return Promise.all([pending, preloadDeskEnvironment(environment).catch(() => {})]).then(() => {});
}
