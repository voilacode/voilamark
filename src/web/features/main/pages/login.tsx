import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useSession, homeFor } from '../../../shared/lib/session';
import { api } from '../../../shared/lib/api';
import { Button, Field, Input, ErrorNote, Notice } from '../../../shared/ui/core';
import { Logo, LogoMark } from '../../../shared/layout/brand';

export default function LoginPage() {
  const { user, loading, signIn } = useSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const resetToken = params.get('reset');
  const [mode, setMode] = useState<'signin' | 'forgot' | 'reset'>(resetToken ? 'reset' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!loading && user && mode === 'signin') return <Navigate to={safeNext(params.get('next')) || homeFor(user)} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      if (mode === 'signin') {
        const u = await signIn(email, password);
        navigate(safeNext(params.get('next')) || homeFor(u), { replace: true });
      } else if (mode === 'forgot') {
        const r = await api.post('/auth/forgot', { email });
        setDone(r.message);
      } else {
        await api.post('/auth/reset', { token: resetToken, password });
        setDone('Your password has been changed. Sign in with the new password.');
        setMode('signin'); setPassword('');
      }
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Link to="/" aria-label="VoilaMark home"><Logo tone="dark" /></Link>
        <div className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center py-12">
          <h1 className="t-display">{mode === 'signin' ? 'Sign in' : mode === 'forgot' ? 'Reset your password' : 'Choose a new password'}</h1>
          <p className="mt-1.5 text-[14px] text-muted-foreground">
            {mode === 'signin' ? 'For Voilacode staff and enrolled customers.' : mode === 'forgot' ? 'We will email you a link that works for 30 minutes.' : 'Use at least 10 characters.'}
          </p>
          <form onSubmit={submit} className="mt-7 flex flex-col gap-4">
            {done && <Notice tone="success">{done}</Notice>}
            {err && <ErrorNote>{err}</ErrorNote>}
            {mode !== 'reset' && (
              <Field label="Work email" htmlFor="email">
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
              </Field>
            )}
            {mode !== 'forgot' && (
              <Field label={mode === 'reset' ? 'New password' : 'Password'} htmlFor="password"
                aside={mode === 'signin' ? <button type="button" onClick={() => { setMode('forgot'); setErr(null); setDone(null); }} className="text-[12.5px] font-medium text-primary hover:underline">Forgot password?</button> : undefined}>
                <Input id="password" type="password" autoComplete={mode === 'reset' ? 'new-password' : 'current-password'} required minLength={mode === 'reset' ? 10 : 1} value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            )}
            <Button type="submit" variant="primary" loading={busy} className="mt-1 h-10" iconRight={!busy ? <ArrowRight className="size-4" /> : undefined}>
              {mode === 'signin' ? 'Sign in' : mode === 'forgot' ? 'Send reset link' : 'Save password'}
            </Button>
            {mode !== 'signin' && <button type="button" onClick={() => { setMode('signin'); setErr(null); }} className="text-[13px] font-medium text-muted-foreground hover:text-foreground">Back to sign in</button>}
          </form>
        </div>
        <p className="text-[12.5px] text-muted-foreground">VoilaMark · Powered by Voilacode Technologies</p>
      </div>

      <div className="relative hidden overflow-hidden bg-nav lg:block">
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '44px 44px' }} />
        <div className="relative flex h-full flex-col justify-between p-12">
          <LogoMark size={36} />
          <div className="max-w-[520px]">
            <p className="text-[34px] font-bold leading-[1.12] tracking-[-0.025em] text-white">Good marketing.<br />Real business.</p>
            <p className="mt-4 text-[15px] leading-relaxed text-nav-foreground">Create exceptional content, discover new customers and turn conversations into business opportunities.</p>
            <ol className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-semibold text-nav-foreground">
              {['Create', 'Publish', 'Capture', 'Connect', 'Convert'].map((s, i) => (
                <li key={s} className="flex items-center gap-3">
                  <span className="flex items-center gap-2"><span className="flex size-6 items-center justify-center rounded-full border border-white/15 text-[11px] text-white tabular">{i + 1}</span>{s}</span>
                  {i < 4 && <span className="h-px w-5 bg-white/20" aria-hidden />}
                </li>
              ))}
            </ol>
          </div>
          <p className="text-[12.5px] text-nav-muted">Voilacode manages the marketing. VoilaMark automates the work.</p>
        </div>
      </div>
    </div>
  );
}

/** Only same-site relative paths are accepted as a post-login destination. */
function safeNext(n: string | null) {
  return n && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/\\') ? n : null;
}
