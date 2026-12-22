/**
 * Public branded enquiry form (no sign-in). Uses the enrolled customer's logo, colours and typeface.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import '@fontsource-variable/inter';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/playfair-display';
import '@fontsource-variable/lora';
import '@fontsource-variable/montserrat';
import { LogoMark } from '../../../shared/layout/brand';

const FONT: Record<string, string> = { 'Plus Jakarta Sans': 'Plus Jakarta Sans Variable', Inter: 'Inter Variable', 'DM Sans': 'DM Sans Variable', 'Playfair Display': 'Playfair Display Variable', Lora: 'Lora Variable', Montserrat: 'Montserrat Variable' };

export default function PublicFormPage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const [data, setData] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    fetch(`/api/public/forms/${slug}`).then(async (r) => (r.ok ? setData(await r.json()) : setMissing(true))).catch(() => setMissing(true));
  }, [slug]);
  useEffect(() => { if (data) document.title = `${data.form.headline} · ${data.brand.name}`; }, [data]);

  if (missing) return <Shell><p className="text-[18px] font-semibold">This form is no longer available.</p><p className="mt-1 text-[14px] text-[#697386]">The link may have expired. Please contact the business directly.</p></Shell>;
  if (!data) return <Shell><Loader2 className="mx-auto size-5 animate-spin text-[#697386]" /></Shell>;
  const brand = data.brand.colors?.[0] ?? '#5145CD';
  const font = FONT[data.brand.font] ?? FONT['Plus Jakarta Sans'];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const utm: Record<string, string> = {};
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'src']) { const v = params.get(k); if (v) utm[k] = v; }
    const honeypot = (document.getElementById('website_url') as HTMLInputElement | null)?.value ?? '';
    try {
      const r = await fetch(`/api/public/forms/${slug}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...values, consent, _t: data.token, website_url: honeypot, ...utm }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Something went wrong. Please try again.');
      setDone(j.message);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="min-h-dvh bg-[#F7F8FA] px-4 py-8 text-[#172033] sm:py-14" style={{ fontFamily: `"${font}", "Plus Jakarta Sans Variable", system-ui, sans-serif` }}>
      <div className="mx-auto w-full max-w-[560px]">
        <div className="overflow-hidden rounded-2xl border border-[#E4E8EF] bg-white shadow-[0_10px_40px_-18px_rgba(23,32,51,0.25)]">
          <div className="h-1.5" style={{ background: brand }} />
          <div className="px-6 py-7 sm:px-9 sm:py-9">
            <div className="mb-7 flex items-center">{data.brand.hasLogo ? <img src={`/api/public/forms/${slug}/logo`} alt={data.brand.name} className="h-9 max-w-[180px] object-contain" /> : <span className="text-[16px] font-bold">{data.brand.name}</span>}</div>
            {done ? (
              <div className="py-6 text-center">
                <CheckCircle2 className="mx-auto size-10" style={{ color: brand }} />
                <p className="mt-4 text-[20px] font-bold tracking-[-0.01em]">Enquiry received</p>
                <p className="mt-2 text-[15px] leading-relaxed text-[#4A5468]">{done}</p>
              </div>
            ) : (
              <>
                <h1 className="text-[26px] font-bold leading-[1.15] tracking-[-0.02em]">{data.form.headline}</h1>
                {data.form.intro && <p className="mt-2 text-[15px] leading-relaxed text-[#4A5468]">{data.form.intro}</p>}
                <form onSubmit={submit} className="mt-7 flex flex-col gap-4" noValidate={false}>
                  {data.form.fields.map((f: any) => (
                    <label key={f.key} className="flex flex-col gap-1.5">
                      <span className="text-[13.5px] font-semibold">{f.label}{f.required && <span style={{ color: brand }}> *</span>}</span>
                      {f.type === 'textarea' ? (
                        <textarea required={f.required} rows={4} maxLength={4000} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="rounded-lg border border-[#D9DEE7] px-3.5 py-2.5 text-[15px] outline-none focus:border-[var(--b)] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--b)_15%,transparent)]" style={{ ['--b' as any]: brand }} />
                      ) : f.type === 'select' ? (
                        <select required={f.required} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="h-11 rounded-lg border border-[#D9DEE7] bg-white px-3 text-[15px] outline-none focus:border-[var(--b)]" style={{ ['--b' as any]: brand }}>
                          <option value="">Choose…</option>{(f.options ?? []).map((o: string) => <option key={o}>{o}</option>)}
                        </select>
                      ) : f.type === 'radio' ? (
                        <span className="flex flex-wrap gap-2">{(f.options ?? []).map((o: string) => (
                          <button type="button" key={o} onClick={() => setValues({ ...values, [f.key]: o })} className="h-10 rounded-lg border px-4 text-[14px] font-medium" style={values[f.key] === o ? { borderColor: brand, color: brand, background: `${brand}12` } : { borderColor: '#D9DEE7' }}>{o}</button>
                        ))}</span>
                      ) : (
                        <input required={f.required} type={f.type} maxLength={300} autoComplete={f.key === 'fullName' ? 'name' : f.key === 'email' ? 'email' : f.key === 'phone' ? 'tel' : f.key === 'company' ? 'organization' : 'off'} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="h-11 rounded-lg border border-[#D9DEE7] px-3.5 text-[15px] outline-none focus:border-[var(--b)] focus:ring-4 focus:ring-[color-mix(in_srgb,var(--b)_15%,transparent)]" style={{ ['--b' as any]: brand }} />
                      )}
                    </label>
                  ))}
                  <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Leave this empty<input id="website_url" name="website_url" tabIndex={-1} autoComplete="off" /></label></div>
                  <label className="mt-1 flex cursor-pointer items-start gap-3 text-[13px] leading-snug text-[#4A5468]">
                    <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4 shrink-0" style={{ accentColor: brand }} />
                    {data.form.consentText}
                  </label>
                  {err && <p role="alert" className="rounded-lg bg-[#FBE7E7] px-3 py-2 text-[13.5px] text-[#CF4141]">{err}</p>}
                  <button type="submit" disabled={busy} className="mt-2 flex h-12 items-center justify-center gap-2 rounded-lg text-[15px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-60" style={{ background: brand }}>
                    {busy && <Loader2 className="size-4 animate-spin" />}{data.form.submitLabel}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
        <p className="mt-5 flex items-center justify-center gap-1.5 text-[12px] text-[#8A93A6]"><LogoMark size={14} /> Secure form by VoilaMark</p>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center bg-[#F7F8FA] p-6 text-center text-[#172033]"><div>{children}</div></div>;
}
