import { Link } from 'react-router-dom';
import { Logo } from './brand';

export function NotFound() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <Logo tone="dark" />
      <h1 className="t-title mt-4">This page does not exist</h1>
      <p className="text-muted-foreground">The link may be out of date, or you may not have access to it.</p>
      <Link to="/" className="font-semibold text-primary hover:underline">Go to VoilaMark</Link>
    </div>
  );
}
