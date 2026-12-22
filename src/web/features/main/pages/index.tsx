/**
 * Public landing page. Product previews are drawn from the real interface components, not stock art.
 */
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowRight, PenLine, CalendarDays, FileInput, Inbox, KanbanSquare, Check, ShieldCheck, Search, Mail, Building2, Sparkles, ThumbsUp, MessageSquare, Repeat2, Send } from 'lucide-react';
import { Logo, LogoMark } from '../../../shared/layout/brand';
import { useSession, homeFor } from '../../../shared/lib/session';
import { cx } from '../../../shared/ui/core';

const JOURNEY = [
  { k: 'Create', icon: PenLine, title: 'Content that sounds like the business', body: 'Concepts written from each customer’s products, services and audience. Designed in a layered editor with their real logo and fonts.' },
  { k: 'Publish', icon: CalendarDays, title: 'Approved, then published on time', body: 'Customers approve every post. LinkedIn publishing runs on schedule through the official API, even when everyone is offline.' },
  { k: 'Capture', icon: FileInput, title: 'Every post can carry an enquiry form', body: 'Branded forms open from any post without a login. Each enquiry lands in the customer’s workspace the moment it is sent.' },
  { k: 'Connect', icon: Inbox, title: 'Outreach that respects people', body: 'Verified prospects, approved emails from the customer’s own mailbox, replies classified and answered in one inbox.' },
  { k: 'Convert', icon: KanbanSquare, title: 'Leads the customer can close', body: 'Qualified leads move through a simple pipeline: meetings, proposals and deals, recorded where the customer works.' },
];
const INDUSTRIES = ['Clinics and doctors', 'Hospitals', 'Retail', 'Real estate', 'Education', 'Software and IT', 'Recruitment', 'Manufacturing', 'Professional services'];

export default function Landing() {
  const { user, loading } = useSession();
  const [step, setStep] = useState(0);
  useEffect(() => {
    document.title = 'VoilaMark — Good marketing. Real business.';
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setStep((s) => (s + 1) % 5), 3200);
    return () => clearInterval(t);
  }, []);
  if (!loading && user) return <Navigate to={homeFor(user)} replace />;

  return (
    <div className="min-h-dvh bg-[#F7F8FA] text-[#172033]">
      <header className="sticky top-0 z-30 border-b border-white/5 bg-[#141C2C]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-5">
          <Logo size={26} />
          <nav className="hidden items-center gap-7 text-[14px] font-medium text-[#C9D1E0] md:flex">
            <a href="#journey" className="hover:text-white">How it works</a>
            <a href="#product" className="hover:text-white">Product</a>
            <a href="#trust" className="hover:text-white">Principles</a>
          </nav>
          <Link to="/login" className="inline-flex h-9 items-center gap-1.5 rounded-md bg-white px-3.5 text-[13.5px] font-semibold text-[#141C2C] hover:bg-[#DDE5F5]">Sign in <ArrowRight className="size-4" /></Link>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-[#141C2C] text-white">
        <div className="pointer-events-none absolute inset-0 opacity-[0.06]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '56px 56px' }} />
        <div className="relative mx-auto grid max-w-[1200px] gap-12 px-5 pb-0 pt-16 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:pt-24">
          <div className="pb-12 lg:pb-24">
            <p className="text-[13px] font-semibold tracking-[0.02em] text-[#A9B4FF]">VoilaMark by Voilacode Technologies</p>
            <h1 className="mt-4 text-[44px] font-bold leading-[1.04] tracking-[-0.035em] sm:text-[60px]">Good marketing.<br />Real business.</h1>
            <p className="mt-6 max-w-[520px] text-[18px] leading-relaxed text-[#C9D1E0]">Create exceptional content, discover new customers and turn conversations into business opportunities.</p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href="#journey" className="inline-flex h-11 items-center gap-2 rounded-md bg-[#5145CD] px-5 text-[15px] font-semibold text-white shadow-[0_8px_24px_-8px_rgba(81,69,205,0.8)] hover:bg-[#4338AE]">See how it works <ArrowRight className="size-4" /></a>
              <Link to="/login" className="inline-flex h-11 items-center rounded-md border border-white/15 px-5 text-[15px] font-semibold text-white hover:bg-white/5">Sign in to your workspace</Link>
            </div>
            <ol className="mt-12 flex flex-wrap gap-x-2 gap-y-2" aria-label="The VoilaMark journey">
              {JOURNEY.map((j, i) => (
                <li key={j.k} className="flex items-center gap-2">
                  <button onClick={() => setStep(i)} className={cx('rounded-full px-3 py-1 text-[13px] font-semibold transition-colors', step === i ? 'bg-white text-[#141C2C]' : 'text-[#9AA6BD] hover:text-white')}>{j.k}</button>
                  {i < 4 && <ArrowRight className="size-3.5 text-[#4A5670]" aria-hidden />}
                </li>
              ))}
            </ol>
          </div>
          <div className="relative self-end"><ProductPreview step={step} /><p className="absolute -bottom-0 right-3 hidden pb-2 text-[11px] text-[#697386] lg:block">Illustrative preview of the VoilaMark interface</p></div>
        </div>
      </section>

      {/* Journey */}
      <section id="journey" className="mx-auto max-w-[1200px] px-5 py-24">
        <div className="max-w-[640px]">
          <p className="text-[13px] font-semibold text-[#5145CD]">One connected workflow</p>
          <h2 className="mt-2 text-[36px] font-bold leading-[1.1] tracking-[-0.025em]">From the first post to the signed deal.</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-[#4A5468]">Voilacode runs the marketing for each enrolled business. VoilaMark does the repetitive work and keeps every step visible to the customer.</p>
        </div>
        <ol className="mt-14 grid gap-px overflow-hidden rounded-xl border border-[#E4E8EF] bg-[#E4E8EF] md:grid-cols-5">
          {JOURNEY.map((j, i) => (
            <li key={j.k} className="flex flex-col bg-white p-6">
              <span className="flex items-center gap-2 text-[12px] font-bold text-[#697386]"><span className="tabular">0{i + 1}</span><span className="h-px flex-1 bg-[#E4E8EF]" /></span>
              <j.icon className="mt-6 size-6 text-[#5145CD]" strokeWidth={1.8} />
              <h3 className="mt-4 text-[17px] font-bold tracking-[-0.01em]">{j.k}</h3>
              <p className="mt-1 text-[14px] font-semibold leading-snug">{j.title}</p>
              <p className="mt-2 text-[14px] leading-relaxed text-[#697386]">{j.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Product */}
      <section id="product" className="border-y border-[#E4E8EF] bg-white">
        <div className="mx-auto grid max-w-[1200px] gap-12 px-5 py-24 lg:grid-cols-2">
          <Feature eyebrow="Lead Finder" title="Prospects with sources, not guesses" body="Describe who you are looking for. VoilaMark searches permitted public sources, checks each company against its own website, and keeps three separate scores: profile fit, buying intent and verification confidence. Contacts come only from the company's own pages.">
            <FinderPreview />
          </Feature>
          <Feature eyebrow="Inbox and CRM" title="Every reply in one place, every lead in one pipeline" body="Replies are synchronised from the customer's mailbox and classified: interested, meeting requested, more information, later, not interested. A positive reply becomes a lead the customer can qualify, meet and close.">
            <PipelinePreview />
          </Feature>
        </div>
      </section>

      {/* Trust */}
      <section id="trust" className="mx-auto max-w-[1200px] px-5 py-24">
        <div className="grid gap-10 md:grid-cols-3">
          {[
            [ShieldCheck, 'Nothing goes out unapproved', 'Customers approve every post. Every outreach campaign is reviewed and approved before the first email. Approved content is frozen.'],
            [Search, 'Real leads, real sources', 'No scraping, no invented contacts, no guessed email addresses. Each prospect links back to the public page it came from.'],
            [Mail, 'Their brand, their mailbox', 'Posts publish from the customer’s own LinkedIn. Emails go from their mailbox, with unsubscribe and bounce handling built in.'],
          ].map(([I, t, b]: any) => (
            <div key={t}><I className="size-6 text-[#5145CD]" strokeWidth={1.8} /><h3 className="mt-4 text-[18px] font-bold tracking-[-0.01em]">{t}</h3><p className="mt-2 text-[15px] leading-relaxed text-[#697386]">{b}</p></div>
          ))}
        </div>
        <div className="mt-20 rounded-xl border border-[#E4E8EF] bg-white px-6 py-8">
          <p className="text-[13px] font-semibold text-[#697386]">Built for businesses of every kind</p>
          <p className="mt-3 text-[22px] font-bold leading-snug tracking-[-0.015em] text-[#172033]">{INDUSTRIES.join(' · ')}</p>
        </div>
      </section>

      <section className="bg-[#141C2C]">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-6 px-5 py-16 md:flex-row md:items-center">
          <div><p className="text-[30px] font-bold leading-tight tracking-[-0.025em] text-white">Voilacode manages the marketing.<br />VoilaMark automates the work.</p><p className="mt-3 text-[16px] text-[#C9D1E0]">Customers receive real business opportunities.</p></div>
          <Link to="/login" className="inline-flex h-11 items-center gap-2 rounded-md bg-white px-5 text-[15px] font-semibold text-[#141C2C] hover:bg-[#DDE5F5]">Sign in <ArrowRight className="size-4" /></Link>
        </div>
      </section>
      <footer className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-5 py-8 text-[13px] text-[#697386]">
        <span className="flex items-center gap-2"><LogoMark size={18} /> VoilaMark · Powered by Voilacode Technologies</span>
        <span>Facebook and Instagram integrations are coming soon.</span>
      </footer>
    </div>
  );
}

function Feature({ eyebrow, title, body, children }: { eyebrow: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <p className="text-[13px] font-semibold text-[#5145CD]">{eyebrow}</p>
      <h3 className="mt-2 text-[26px] font-bold leading-[1.15] tracking-[-0.02em]">{title}</h3>
      <p className="mt-3 text-[15.5px] leading-relaxed text-[#4A5468]">{body}</p>
      <div className="mt-8">{children}</div>
    </div>
  );
}

/** A faithful, simplified rendering of the signed-in app that changes with the journey step. */
function ProductPreview({ step }: { step: number }) {
  const nav = ['Dashboard', 'Customers', 'Marketing', 'Lead Finder', 'Email Campaigns', 'Inbox', 'CRM', 'Reports'];
  const active = [2, 2, 2, 5, 6][step];
  return (
    <div className="relative mx-auto w-full max-w-[680px] overflow-hidden rounded-t-xl border border-b-0 border-white/10 bg-[#F7F8FA] shadow-[0_-20px_80px_-20px_rgba(0,0,0,0.6)]" aria-hidden>
      <div className="flex h-[400px] sm:h-[440px]">
        <div className="hidden w-[150px] shrink-0 flex-col gap-0.5 bg-[#0E1524] p-2.5 sm:flex">
          <div className="mb-3 flex items-center gap-1.5 px-1 pt-1"><LogoMark size={16} /><span className="text-[12px] font-bold text-white">VoilaMark</span></div>
          <div className="mb-2 rounded-md bg-[#202A3B] px-2 py-1.5 text-[10.5px] font-semibold text-white">Sunrise Clinic</div>
          {nav.map((n, i) => <div key={n} className={cx('rounded px-2 py-1 text-[10.5px]', i === active ? 'bg-[#202A3B] font-semibold text-white' : 'text-[#9AA6BD]')}>{n}</div>)}
        </div>
        <div className="min-w-0 flex-1 p-4">
          <div key={step} className="vm-enter h-full">
            {step === 0 && <PreviewCreate />}
            {step === 1 && <PreviewCalendar />}
            {step === 2 && <PreviewForm />}
            {step === 3 && <PreviewInbox />}
            {step === 4 && <PipelinePreview compact />}
          </div>
        </div>
      </div>
    </div>
  );
}

const Swatch = ({ c }: { c: string }) => <span className="block h-full w-full" style={{ background: c }} />;

function PreviewCreate() {
  return (
    <div className="flex h-full flex-col">
      <p className="text-[13px] font-bold">Three concepts for “Annual employee health check-ups”</p>
      <div className="mt-3 grid flex-1 grid-cols-2 gap-2.5">
        {[['Problem first', '#0E7C66', 'Most HR teams plan check-ups in March. Here is how to finish in one morning.'], ['Customer outcome', '#12332C', '140 employees screened before lunch, results on the same day.']].map(([a, c, t]) => (
          <div key={a} className="flex flex-col overflow-hidden rounded-md border border-[#E4E8EF] bg-white">
            <div className="flex items-center gap-1.5 px-2 pt-2"><span className="size-5 rounded-sm bg-[#0E7C66]" /><span className="text-[9.5px] font-semibold">Sunrise Multispeciality Clinic</span></div>
            <p className="px-2 py-1.5 text-[9.5px] leading-snug text-[#4A5468]">{t}</p>
            <div className="relative mt-auto aspect-[4/3]"><Swatch c={c} /><p className="absolute bottom-2 left-2 right-8 text-[11px] font-bold leading-tight text-white">Healthier teams start with one morning a year</p></div>
            <p className="border-t border-[#E4E8EF] px-2 py-1 text-[9px] text-[#697386]">Concept · {a}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end"><span className="inline-flex items-center gap-1 rounded bg-[#5145CD] px-2.5 py-1 text-[10px] font-semibold text-white"><Sparkles className="size-3" />Use this concept</span></div>
    </div>
  );
}

function PreviewCalendar() {
  const cells = Array.from({ length: 14 }, (_, i) => i);
  const posts: Record<number, [string, string]> = { 1: ['#0E7C66', '10:00'], 3: ['#12332C', '11:30'], 6: ['#5145CD', '09:00'], 9: ['#F4B860', '10:00'], 12: ['#0E7C66', '16:00'] };
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between"><p className="text-[13px] font-bold">January</p><span className="rounded border border-[#E4E8EF] bg-white px-1.5 text-[10px]">Month</span></div>
      <div className="mt-2 grid flex-1 grid-cols-7 overflow-hidden rounded-md border border-[#E4E8EF] bg-white">
        {cells.map((c) => (
          <div key={c} className="border-b border-r border-[#E4E8EF] p-1 [&:nth-child(7n)]:border-r-0">
            <span className="text-[9px] font-semibold text-[#697386]">{c + 5}</span>
            {posts[c] && <div className="mt-1 flex items-center gap-1 rounded border border-[#E4E8EF] p-0.5"><span className="size-4 shrink-0 rounded-sm" style={{ background: posts[c][0] }} /><span className="text-[8px] text-[#697386]">{posts[c][1]}</span></div>}
          </div>
        ))}
      </div>
      <p className="mt-2 flex items-center gap-1 text-[10px] text-[#16866B]"><Check className="size-3" />Approved by Dr Kavya Rao · publishes automatically</p>
    </div>
  );
}

function PreviewForm() {
  return (
    <div className="mx-auto flex h-full max-w-[280px] flex-col overflow-hidden rounded-lg border border-[#E4E8EF] bg-white">
      <div className="h-1 bg-[#0E7C66]" />
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <p className="text-[10px] font-bold">Sunrise Multispeciality Clinic</p>
        <p className="text-[14px] font-bold leading-tight">Plan your team’s health check-ups</p>
        {['Full name', 'Company name', 'Business email'].map((l) => <div key={l}><p className="text-[9px] font-semibold">{l}</p><div className="mt-0.5 h-6 rounded border border-[#D9DEE7]" /></div>)}
        <div><p className="text-[9px] font-semibold">Project requirements</p><div className="mt-0.5 h-10 rounded border border-[#D9DEE7] p-1 text-[8.5px] text-[#4A5468]">Check-ups for 140 employees in April</div></div>
        <div className="mt-auto flex h-7 items-center justify-center rounded text-[10px] font-semibold text-white" style={{ background: '#0E7C66' }}>Request a consultation</div>
      </div>
    </div>
  );
}

function PreviewInbox() {
  return (
    <div className="flex h-full overflow-hidden rounded-md border border-[#E4E8EF] bg-white">
      <div className="w-[38%] border-r border-[#E4E8EF]">
        {[['Meera Iyer', 'Re: Clinic software', 'Meeting requested', true], ['Arun Das', 'Re: Clinic software', 'More information', false], ['Kiran Rao', 'Your booking app enquiry', 'Interested', false]].map(([n, s, c, on]) => (
          <div key={n as string} className={cx('border-b border-[#E4E8EF] p-2', on && 'bg-[#EEF1FA]')}><p className="text-[10px] font-bold">{n}</p><p className="truncate text-[9px] text-[#697386]">{s}</p><span className="mt-1 inline-block rounded bg-[#E3F3EE] px-1 text-[8px] font-semibold text-[#16866B]">{c}</span></div>
        ))}
      </div>
      <div className="flex flex-1 flex-col p-3">
        <p className="text-[11px] font-bold">Re: Clinic software</p>
        <div className="mt-2 rounded border border-[#E4E8EF] p-2 text-[9.5px] leading-snug">Yes, interested. Can we schedule a call on Thursday afternoon?</div>
        <div className="mt-2 rounded border border-[#5145CD]/20 bg-[#EEF1FA] p-2 text-[9.5px] leading-snug">Thursday 3 pm works. I will send an invitation for 30 minutes.</div>
        <p className="mt-auto flex items-center gap-1 text-[9px] text-[#16866B]"><Check className="size-3" />Accepted by the mail server</p>
      </div>
    </div>
  );
}

function FinderPreview() {
  const rows = [['Lotus Multispeciality Clinic', 'lotusclinic.in', 82, 76, 88, 'Verified'], ['Neem Hospitals', 'neemhospitals.com', 74, 64, 71, 'Verified'], ['Ravi Health', 'linkedin.com/posts', 68, 81, 35, 'Needs verification']];
  return (
    <div className="overflow-hidden rounded-xl border border-[#E4E8EF] bg-white shadow-[0_20px_50px_-24px_rgba(23,32,51,0.25)]" aria-hidden>
      <div className="flex items-center gap-2 border-b border-[#E4E8EF] px-4 py-3"><Search className="size-4 text-[#697386]" /><span className="text-[13px] text-[#4A5468]">Clinics in Hyderabad that need practice management software</span></div>
      <table className="w-full text-[12.5px]">
        <thead><tr className="text-left text-[11.5px] text-[#697386]"><th className="px-4 py-2 font-semibold">Organisation</th><th className="font-semibold">Fit</th><th className="font-semibold">Intent</th><th className="hidden font-semibold sm:table-cell">Confidence</th><th className="px-4 font-semibold">Status</th></tr></thead>
        <tbody>
          {rows.map(([n, d, f, i, c, s]) => (
            <tr key={n as string} className="border-t border-[#E4E8EF]">
              <td className="px-4 py-2.5"><p className="font-semibold">{n}</p><p className="text-[11.5px] text-[#697386]">{d}</p></td>
              {[f, i, c].map((v, k) => <td key={k} className={cx(k === 2 && 'hidden sm:table-cell')}><span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-10 overflow-hidden rounded-full bg-[#F1F3F7]"><span className={cx('block h-full', (v as number) >= 70 ? 'bg-[#16866B]' : (v as number) >= 45 ? 'bg-[#B7791F]' : 'bg-[#9AA6BD]')} style={{ width: `${v}%` }} /></span><span className="font-semibold tabular">{v}</span></span></td>)}
              <td className="px-4"><span className={cx('rounded px-1.5 py-0.5 text-[11px] font-semibold', s === 'Verified' ? 'bg-[#E3F3EE] text-[#16866B]' : 'bg-[#FAF0DF] text-[#B7791F]')}>{s}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PipelinePreview({ compact }: { compact?: boolean }) {
  const cols: Array<[string, string, Array<[string, string]>]> = [
    ['New enquiry', '#5145CD', [['Lotus Analytics', 'Health check-ups'], ['Kiran Rao', 'Booking app']]],
    ['Qualified', '#2F7FC1', [['Neem Hospitals', 'Clinic software']]],
    ['Meeting', '#B7791F', [['Meera Iyer', 'Demo Thursday']]],
    ['Won', '#16866B', [['Sai Diagnostics', '₹4,50,000']]],
  ];
  return (
    <div className={cx('grid gap-2', compact ? 'h-full grid-cols-4' : 'grid-cols-2 sm:grid-cols-4')} aria-hidden>
      {cols.map(([t, c, items]) => (
        <div key={t} className="rounded-lg border border-[#E4E8EF] bg-[#F1F3F7]/70 p-2">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold"><span className="size-1.5 rounded-full" style={{ background: c }} />{t}</p>
          {items.map(([n, s]) => <div key={n} className="mb-1.5 rounded-md border border-[#E4E8EF] bg-white p-2 shadow-[0_1px_0_rgba(23,32,51,0.04)]"><p className="truncate text-[11px] font-semibold">{n}</p><p className="truncate text-[10px] text-[#697386]">{s}</p></div>)}
        </div>
      ))}
      {!compact && <div className="col-span-full mt-2 flex items-center gap-3 text-[12px] text-[#697386]"><span className="flex items-center gap-1"><ThumbsUp className="size-3.5" />Replies classified</span><span className="flex items-center gap-1"><MessageSquare className="size-3.5" />One inbox</span><span className="flex items-center gap-1"><Repeat2 className="size-3.5" />Follow-ups stop on reply</span><span className="hidden items-center gap-1 sm:flex"><Send className="size-3.5" />Sent from their mailbox</span><span className="hidden items-center gap-1 lg:flex"><Building2 className="size-3.5" />Isolated workspaces</span></div>}
    </div>
  );
}
