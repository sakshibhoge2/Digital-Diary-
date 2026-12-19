import { Eye, EyeOff } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { diaryAssets } from '../../assets/images/diaryAssets';
import type { PageTurnDirection } from '../three/diary/TurningPage';
import type { AuthMode } from '../../types/diary';
import type { FieldErrors } from '../../types/auth';
import { useAuth } from '../../hooks/useAuth';
import { ApiError } from '../../services/api';

type Props = {
  mode: AuthMode;
  isTurning: boolean;
  isOpening: boolean;
  turnDirection?: PageTurnDirection;
  isSmall: boolean;
  pageStyle: CSSProperties;
  authRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onModeRequest: (mode: AuthMode) => void;
};

function SecretField({
  id,
  label,
  autoComplete,
  value,
  onChange,
  error,
  disabled,
  name,
}: {
  id: string;
  label: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled: boolean;
  name: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="field-group">
      <label htmlFor={id}>{label}</label>
      <div className="input-shell">
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          required
        />
        <button
          className="visibility-toggle"
          type="button"
          disabled={disabled}
          onClick={() => setVisible((previous) => !previous)}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

function EmailField({ id, value, onChange, error, disabled }: {
  id: string; value: string; onChange: (value: string) => void; error?: string; disabled: boolean;
}) {
  return (
    <div className="field-group">
      <label htmlFor={id}>Email address</label>
      <div className="input-shell">
        <input
          id={id}
          name="email"
          type="email"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="email"
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          required
        />
      </div>
      {error && <span id={`${id}-error`} className="field-error">{error}</span>}
    </div>
  );
}

function WelcomeCopy() {
  return (
    <div className="welcome-copy">
      <p className="welcome-script">Welcome to{' '}<br />your little world.</p>
      <img className="welcome-rose" src={diaryAssets.rose} alt="" aria-hidden="true" draggable={false} />
      <p className="welcome-description">A place for your thoughts, your memories, and everything you never said out loud.</p>
    </div>
  );
}

export function AuthSpread({
  mode,
  isTurning,
  isOpening,
  turnDirection,
  isSmall,
  pageStyle,
  authRef,
  onClose,
  onModeRequest,
}: Props) {
  const prefix = useId();
  const navigate = useNavigate();
  const { login, register, loading } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [feedback, setFeedback] = useState('');
  const [pending, setPending] = useState(false);
  const [moreFormContent, setMoreFormContent] = useState(false);
  const formPageRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const previousMode = useRef(mode);

  useEffect(() => {
    const page = formPageRef.current;
    if (!page || !isSmall) { setMoreFormContent(false); return; }
    const update = () => setMoreFormContent(page.scrollHeight - page.clientHeight - page.scrollTop > 2);
    const observer = new ResizeObserver(update);
    observer.observe(page);
    const contents = page.querySelector('.form-page-inner');
    if (contents) observer.observe(contents);
    page.addEventListener('scroll', update);
    update();
    return () => { observer.disconnect(); page.removeEventListener('scroll', update); };
  }, [isSmall, mode, feedback, errors]);

  useEffect(() => {
    const manageDialogKeys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !authRef.current) return;
      const closeButton = document.querySelector<HTMLElement>('#scene-close-button');
      const controls = [
        ...(closeButton ? [closeButton] : []),
        ...Array.from(authRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), a[href]')),
      ].filter((control) => control.offsetParent !== null && window.getComputedStyle(control).visibility !== 'hidden');
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', manageDialogKeys);
    document.querySelector<HTMLButtonElement>('#scene-close-button')?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', manageDialogKeys);
  }, [authRef, onClose]);

  useEffect(() => {
    if (isTurning || previousMode.current === mode) return;
    previousMode.current = mode;
    setErrors({});
    setFeedback('');
    setPassword('');
    setConfirmPassword('');
    const frame = window.requestAnimationFrame(() => {
      const page = authRef.current?.querySelector<HTMLElement>('.form-page');
      const heading = page?.querySelector<HTMLElement>('.form-heading-row');
      if (page && heading && page.scrollHeight > page.clientHeight) {
        page.scrollTop += heading.getBoundingClientRect().top - page.getBoundingClientRect().top - 12;
      }
      page?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode, isTurning, authRef]);

  const clearField = (field: keyof FieldErrors) => {
    setErrors((previous) => ({ ...previous, [field]: undefined }));
    setFeedback('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || loading || isTurning || isOpening) return;
    const next: FieldErrors = {};
    if (mode === 'register' && !name.trim()) next.fullName = 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email.trim())) next.email = 'Enter a valid email address.';
    if (mode === 'register' && Array.from(password).length < 15) next.password = 'Use at least 15 characters.';
    if (mode === 'login' && !password) next.password = 'Enter your password.';
    if (mode === 'register' && password !== confirmPassword) next.confirmPassword = 'Passwords do not match.';
    setErrors(next);
    setFeedback('');
    if (Object.keys(next).length) return;
    submitting.current = true;
    setPending(true);
    try {
      const signedIn = mode === 'login' ? await login({ email, password }) : null;
      if (mode === 'register') await register({ fullName: name, email, password, confirmPassword });
      setPassword('');
      setConfirmPassword('');
      setName('');
      setEmail('');
      navigate(signedIn?.accountState === 'deleting' ? '/account/delete' : mode === 'register' ? '/vault/setup' : '/vault/unlock', { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.fields) setErrors(error.fields);
        const messages: Record<string, string> = {
          INVALID_CREDENTIALS: 'Invalid login credentials.',
          EMAIL_UNAVAILABLE: 'Unable to create an account with this email.',
          TOO_MANY_ATTEMPTS: 'Too many attempts. Please try again later.',
          CSRF_REJECTED: 'Please try again.',
          VALIDATION_ERROR: 'Check the highlighted fields.',
        };
        setFeedback(messages[error.code] || 'The server is unavailable. Please try again.');
      } else setFeedback('The server is unavailable. Please try again.');
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };

  const changeMode = (nextMode: AuthMode) => {
    if (isTurning || nextMode === mode) return;
    setErrors({});
    setFeedback('');
    setPassword('');
    setConfirmPassword('');
    onModeRequest(nextMode);
    document.querySelector<HTMLButtonElement>('#scene-close-button')?.focus({ preventScroll: true });
  };

  return (
    <section
      ref={authRef}
      className={`auth-surface book-spread${isSmall ? ' book-spread--mobile' : ''}${isTurning ? ' book-spread--turning' : ''}${isOpening ? ' book-spread--opening' : ''}`}
      data-turn-direction={turnDirection}
      style={pageStyle}
      role="dialog"
      aria-modal="true"
      aria-busy={isTurning || isOpening}
      aria-labelledby={`${prefix}-heading`}
    >
      <aside className="welcome-page">
        <WelcomeCopy />
      </aside>

      <div className="page-seam" aria-hidden="true" />

      <div id={`${prefix}-form-page`} ref={formPageRef} className="form-page" aria-live="polite" inert={isTurning || isOpening} aria-hidden={isTurning || isOpening}>
        <aside className="mobile-welcome">
          <WelcomeCopy />
        </aside>
        <div className="form-page-inner">
          <div className="form-heading-row">
            <div>
              <h1 id={`${prefix}-heading`}>{mode === 'login' ? 'Welcome back' : 'Create your diary'}</h1>
            </div>
          </div>

          <form className="auth-form" onSubmit={submit} noValidate>
            {mode === 'register' && (
              <div className="field-group">
                <label htmlFor={`${prefix}-name`}>Full name</label>
                <div className="input-shell">
                  <input
                    id={`${prefix}-name`}
                    name="fullName"
                    type="text"
                    value={name}
                    onChange={(event) => { setName(event.target.value); clearField('fullName'); }}
                    autoComplete="name"
                    disabled={pending}
                    aria-invalid={Boolean(errors.fullName)}
                    aria-describedby={errors.fullName ? `${prefix}-name-error` : undefined}
                    required
                  />
                </div>
                {errors.fullName && <span id={`${prefix}-name-error`} className="field-error">{errors.fullName}</span>}
              </div>
            )}
            <EmailField id={`${prefix}-email`} value={email} error={errors.email} disabled={pending}
              onChange={(value) => { setEmail(value); clearField('email'); }} />
            <SecretField
              id={`${prefix}-password`}
              label="Password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(value) => { setPassword(value); clearField('password'); }}
              name="password" error={errors.password} disabled={pending}
            />
            {mode === 'login' && <button className="auth-forgot" type="button" onClick={() => navigate('/account/forgot')}>Forgot password?</button>}
            {mode === 'register' && (
              <SecretField
                id={`${prefix}-confirm`}
                label="Confirm password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(value) => { setConfirmPassword(value); clearField('confirmPassword'); }}
                name="confirmPassword" error={errors.confirmPassword} disabled={pending}
              />
            )}

            <button className="submit-button" type="submit" disabled={pending || loading} aria-busy={pending}>
              {pending && <span className="submit-spinner" aria-hidden="true" />}
              <span>{mode === 'login' ? 'Open my diary' : 'Create my diary'}</span>
              <span aria-hidden="true">→</span>
            </button>
          </form>

          <div className="form-feedback-slot" aria-live="polite">
            {feedback && <p className="form-feedback form-feedback--error" role="alert">{feedback}</p>}
          </div>

          <div className="auth-switch">
            {mode === 'login' ? (
              <>
                <span>New here?</span>
                <button type="button" onClick={() => changeMode('register')}>Create a diary</button>
              </>
            ) : (
              <>
                <span>Already have a diary?</span>
                <button type="button" onClick={() => changeMode('login')}>Sign in</button>
              </>
            )}
          </div>
        </div>
      </div>
      {isSmall && moreFormContent && !isTurning && !isOpening && <button type="button" className="mobile-form-scroll"
        aria-controls={`${prefix}-form-page`} onClick={() => {
          const page = formPageRef.current;
          if (page) page.scrollBy({ top: page.clientHeight * .75 });
        }}>Scroll for more ↓</button>}
    </section>
  );
}
