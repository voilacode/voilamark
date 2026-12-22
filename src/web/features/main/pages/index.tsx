import { Link } from 'react-router-dom';
import { Logo } from '../../../shared/layout/brand';

/** Placeholder until the public landing page is built (step 12). */
export default function Landing() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-nav text-center">
      <Logo size={32} />
      <p className="text-[34px] font-bold tracking-[-0.025em] text-white">Good marketing. Real business.</p>
      <Link to="/login" className="font-semibold text-white underline">Sign in</Link>
    </div>
  );
}
