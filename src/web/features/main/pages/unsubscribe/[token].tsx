/** Public unsubscribe page. One click confirms; nothing else is asked of the recipient. */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { LogoMark } from '../../../../shared/layout/brand';

export default function UnsubscribePage() {
  const { token } = useParams();
  const [info, setInfo] = useState<any>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  useEffect(() => { fetch(`/api/public/unsubscribe/${token}`).then(async (r) => (r.ok ? setInfo(await r.json()) : setState('error'))); }, [token]);
  const confirm = async () => {
    setState('busy');
    const r = await fetch(`/api/public/unsubscribe/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    setState(r.ok ? 'done' : 'error');
  };
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#F7F8FA] p-6 text-[#172033]">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#E4E8EF] bg-white p-8 text-center shadow-sm">
        {state === 'error' && <p className="text-[15px]">This unsubscribe link is not valid.</p>}
        {state !== 'error' && !info && <Loader2 className="mx-auto size-5 animate-spin text-[#697386]" />}
        {info && (state === 'done' || info.unsubscribed) && <><CheckCircle2 className="mx-auto size-9 text-[#16866B]" /><p className="mt-3 text-[18px] font-bold">You are unsubscribed</p><p className="mt-1 text-[14px] text-[#697386]">{info.business} will not email {info.email} again.</p></>}
        {info && state !== 'done' && !info.unsubscribed && (
          <>
            <p className="text-[18px] font-bold">Stop emails from {info.business}?</p>
            <p className="mt-1 text-[14px] text-[#697386]">{info.email} will be removed from all of their outreach.</p>
            <button onClick={confirm} disabled={state === 'busy'} className="mt-6 h-11 w-full rounded-lg bg-[#172033] text-[15px] font-semibold text-white disabled:opacity-60">{state === 'busy' ? 'Unsubscribing…' : 'Unsubscribe'}</button>
          </>
        )}
        <p className="mt-6 flex items-center justify-center gap-1.5 text-[12px] text-[#8A93A6]"><LogoMark size={14} /> VoilaMark</p>
      </div>
    </div>
  );
}
