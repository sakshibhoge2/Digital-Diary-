import type { AuthMode } from '../../types/diary';

type Rect = { x: number; y: number; width: number; height: number };
type TextMark = Rect & {
  kind: 'text';
  text: string;
  font: string;
  color: string;
  lineHeight: number;
  align: CanvasTextAlign;
  underline?: boolean;
};
type Mark = TextMark
  | (Rect & { kind: 'line'; color: string; thickness: number })
  | (Rect & { kind: 'button'; color: string; radius: number })
  | (Rect & { kind: 'rose' })
  | (Rect & { kind: 'eye'; color: string });

export type PageArtwork = { width: number; height: number; marks: Mark[] };
export type TurnArtwork = { login: PageArtwork; register: PageArtwork; welcome?: PageArtwork };

function measurePage(page: HTMLElement, mode?: AuthMode): PageArtwork {
  const bounds = page.getBoundingClientRect();
  const marks: Mark[] = [];
  const rect = (element: Element): Rect => {
    const box = element.getBoundingClientRect();
    return { x: box.left - bounds.left, y: box.top - bounds.top, width: box.width, height: box.height };
  };
  const text = (selector: string, value: string, align: CanvasTextAlign = 'left', underline = false) => {
    const element = page.querySelector<HTMLElement>(selector);
    if (!element) return;
    const box = rect(element);
    if (!box.width || !box.height) return;
    const css = window.getComputedStyle(element);
    const fontSize = Number.parseFloat(css.fontSize);
    marks.push({
      ...box, kind: 'text', text: value, align, underline,
      font: `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
      color: css.color, lineHeight: Number.parseFloat(css.lineHeight) || fontSize * 1.2,
    });
  };

  if (!mode || page.querySelector('.mobile-welcome')) {
    const welcome = mode ? '.mobile-welcome' : '.welcome-page';
    const heading = page.querySelector<HTMLElement>(`${welcome} .welcome-script`);
    if (heading) {
      text(`${welcome} .welcome-script`, 'Welcome to\nyour little world.', 'center');
    }
    const rose = page.querySelector(`${welcome} .welcome-rose`);
    if (rose && rect(rose).width && rect(rose).height) marks.push({ ...rect(rose), kind: 'rose' });
    text(`${welcome} .welcome-description`, 'A place for your thoughts, your memories, and everything you never said out loud.', 'center');
  }
  if (mode) {
    text('.form-heading-row h1', mode === 'login' ? 'Welcome back' : 'Create your diary', 'center');
    const labels = mode === 'login' ? ['Email address', 'Password'] : ['Full name', 'Email address', 'Password', 'Confirm password'];
    const groups = page.querySelectorAll<HTMLElement>('.field-group');
    groups.forEach((group, index) => {
      const label = group.querySelector<HTMLElement>('label');
      const shell = group.querySelector<HTMLElement>('.input-shell');
      if (label) {
        const css = window.getComputedStyle(label);
        marks.push({ ...rect(label), kind: 'text', text: labels[index], align: 'left', color: css.color,
          font: `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
          lineHeight: Number.parseFloat(css.lineHeight) || Number.parseFloat(css.fontSize) * 1.2 });
      }
      if (shell) {
        const box = rect(shell);
        const css = window.getComputedStyle(shell);
        marks.push({ ...box, y: box.y + box.height, kind: 'line', color: css.borderBottomColor, thickness: Number.parseFloat(css.borderBottomWidth) || 1 });
        const eye = shell.querySelector('.visibility-toggle');
        if (eye) marks.push({ ...rect(eye), kind: 'eye', color: '#513322' });
      }
    });
    const button = page.querySelector<HTMLElement>('.submit-button');
    if (button) {
      const css = window.getComputedStyle(button);
      marks.push({ ...rect(button), kind: 'button', color: css.backgroundColor, radius: Number.parseFloat(css.borderRadius) || 0 });
      text('.submit-button span:first-child', mode === 'login' ? 'Open my diary' : 'Create my diary', 'center');
      text('.submit-button span:last-child', '→', 'center');
    }
    text('.auth-switch span', mode === 'login' ? 'New here?' : 'Already have a diary?', 'center');
    text('.auth-switch button', mode === 'login' ? 'Create a diary' : 'Sign in', 'center', true);
  }
  return { width: bounds.width, height: bounds.height, marks };
}

// Measure a clean, static layout. No values from the live inputs are read.
export function measureTurnArtwork(auth: HTMLElement): TurnArtwork | null {
  const livePage = auth.querySelector<HTMLElement>('.form-page');
  if (!livePage || !livePage.clientWidth || !livePage.clientHeight) return null;
  const welcomePage = auth.querySelector<HTMLElement>('.welcome-page');
  const welcome = welcomePage?.clientWidth ? measurePage(welcomePage) : undefined;
  const measureForm = (mode: AuthMode) => {
    const sample = document.createElement('div');
    sample.className = 'form-page';
    sample.setAttribute('aria-hidden', 'true');
    sample.inert = true;
    Object.assign(sample.style, { position: 'absolute', left: '0', top: '0', width: `${livePage.clientWidth}px`, height: `${livePage.clientHeight}px`, visibility: 'hidden', pointerEvents: 'none', overflow: 'hidden' });
    const labels = mode === 'login' ? ['Email address', 'Password'] : ['Full name', 'Email address', 'Password', 'Confirm password'];
    const mobileWelcome = auth.querySelector('.mobile-welcome')?.cloneNode(true);
    const liveRose = auth.querySelector<HTMLImageElement>('.mobile-welcome .welcome-rose');
    if (mobileWelcome instanceof HTMLElement && liveRose?.naturalWidth) {
      const rose = mobileWelcome.querySelector('img');
      rose?.setAttribute('width', String(liveRose.naturalWidth));
      rose?.setAttribute('height', String(liveRose.naturalHeight));
    }
    if (mobileWelcome) sample.append(mobileWelcome);
    const content = document.createElement('div');
    content.className = 'form-page-inner';
    content.innerHTML = `
      <div class="form-heading-row"><div><h1>${mode === 'login' ? 'Welcome back' : 'Create your diary'}</h1></div></div>
      <div class="auth-form">${labels.map((label) => `<div class="field-group"><label>${label}</label><div class="input-shell"><input tabindex="-1" />${label.includes('Password') || label === 'Confirm password' ? '<span class="visibility-toggle"></span>' : ''}</div></div>`).join('')}
      <div class="submit-button"><span>${mode === 'login' ? 'Open my diary' : 'Create my diary'}</span><span>→</span></div></div>
      <div class="form-feedback-slot"></div>
      <div class="auth-switch"><span>${mode === 'login' ? 'New here?' : 'Already have a diary?'}</span><button tabindex="-1">${mode === 'login' ? 'Create a diary' : 'Sign in'}</button></div>`;
    sample.append(content);
    auth.append(sample);
    sample.scrollTop = livePage.scrollTop;
    try { return measurePage(sample, mode); } finally { sample.remove(); }
  };
  return { login: measureForm('login'), register: measureForm('register'), welcome };
}

export function paintPageArtwork(context: CanvasRenderingContext2D, artwork: PageArtwork, rose: CanvasImageSource) {
  if (!artwork.width || !artwork.height) return;
  context.save();
  context.scale(900 / artwork.width, 1200 / artwork.height);
  for (const mark of artwork.marks) {
    if (mark.kind === 'rose') {
      if (mark.width && mark.height) context.drawImage(rose, mark.x, mark.y, mark.width, mark.height);
    } else if (mark.kind === 'line') {
      context.fillStyle = mark.color;
      context.fillRect(mark.x, mark.y - mark.thickness, mark.width, mark.thickness);
    } else if (mark.kind === 'button') {
      context.fillStyle = mark.color;
      context.beginPath();
      context.roundRect(mark.x, mark.y, mark.width, mark.height, mark.radius);
      context.fill();
    } else if (mark.kind === 'eye') {
      const x = mark.x + mark.width / 2;
      const y = mark.y + mark.height / 2;
      context.strokeStyle = mark.color;
      context.lineWidth = 1.5;
      context.beginPath();
      context.ellipse(x, y, 8, 4, 0, 0, Math.PI * 2);
      context.stroke();
      context.beginPath();
      context.arc(x, y, 2, 0, Math.PI * 2);
      context.stroke();
    } else {
      context.font = mark.font;
      context.fillStyle = mark.color;
      context.textAlign = mark.align;
      context.textBaseline = 'middle';
      const lines: string[] = [];
      for (const paragraph of mark.text.split('\n')) {
        let line = '';
        for (const word of paragraph.split(' ')) {
          const candidate = line ? `${line} ${word}` : word;
          if (line && context.measureText(candidate).width > mark.width) { lines.push(line); line = word; }
          else line = candidate;
        }
        if (line) lines.push(line);
      }
      const x = mark.align === 'center' ? mark.x + mark.width / 2 : mark.x;
      const firstY = mark.y + mark.height / 2 - (lines.length - 1) * mark.lineHeight / 2;
      lines.forEach((line, index) => context.fillText(line, x, firstY + index * mark.lineHeight));
      if (mark.underline) {
        context.fillRect(mark.x, mark.y + mark.height - 1, mark.width, 1);
      }
    }
  }
  context.restore();
}
