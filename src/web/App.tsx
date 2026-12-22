import { BrowserRouter } from 'react-router-dom';
import { PageRouter } from './lib/page-router';
import { SessionProvider } from './shared/lib/session';
import { ToastProvider } from './shared/ui/toast';
import { TooltipProvider } from '@voilajsx/uikit/tooltip';

export default function App() {
  return (
    <BrowserRouter>
      <TooltipProvider delayDuration={300}>
        <ToastProvider>
          <SessionProvider>
            <PageRouter />
          </SessionProvider>
        </ToastProvider>
      </TooltipProvider>
    </BrowserRouter>
  );
}
