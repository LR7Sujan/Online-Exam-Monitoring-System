import { Compass, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/layout/AuthLayout';
import { NeonButton } from '../components/ui/NeonButton';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function NotFoundPage() {
  useDocumentTitle('Page Not Found · ProctorIQ');
  const navigate = useNavigate();

  return (
    <AuthLayout>
      <div className="rounded-3xl border border-border bg-[color-mix(in_srgb,var(--surface)_94%,transparent)] backdrop-blur-2xl p-6 sm:p-7 shadow-layered-lg text-center space-y-5 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-accent-from via-accent-via to-accent-to" />

        <div className="w-12 h-12 rounded-2xl border border-border bg-surface-2 flex items-center justify-center mx-auto text-muted-foreground">
          <Compass className="w-6 h-6" />
        </div>

        <div className="space-y-2">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-accent">
            404 · Not Found
          </span>
          <h2 className="text-2xl font-bold text-foreground tracking-tight">
            Page not found
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            The page you requested does not exist or has been moved.
          </p>
        </div>

        <div className="pt-1">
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
    </AuthLayout>
  );
}

export default NotFoundPage;
