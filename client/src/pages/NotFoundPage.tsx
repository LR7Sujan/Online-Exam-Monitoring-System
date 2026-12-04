import { Compass, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { NeonButton } from '../components/ui/NeonButton';
import { Logo } from '../components/aurora/Logo';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Page Not Found · ProctorIQ');
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-transparent flex flex-col items-center justify-center p-6 text-center select-none">
      <div className="max-w-md w-full p-8 rounded-3xl border border-border bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-2xl shadow-layered-lg space-y-6">
        <div className="flex justify-center">
          <Logo variant="static" size="md" />
        </div>

        <div className="w-12 h-12 rounded-2xl border border-border bg-surface-2 flex items-center justify-center mx-auto text-muted-foreground">
          <Compass className="w-6 h-6" />
        </div>

        <div className="space-y-2">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-accent">
            404 · Not Found
          </span>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">
            Page not found
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The page you requested does not exist or has been moved.
          </p>
        </div>

        <div className="pt-2">
          <NeonButton
            variant="primary"
            size="md"
            leftIcon={<Home className="w-4 h-4" />}
            onClick={() => navigate('/')}
            className="w-full justify-center"
          >
            Return to Home
          </NeonButton>
        </div>
      </div>
    </div>
  );
}

export default NotFoundPage;
