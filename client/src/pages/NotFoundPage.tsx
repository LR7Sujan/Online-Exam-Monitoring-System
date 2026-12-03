import { Compass, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { NeonButton } from '../components/ui/NeonButton';

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6 text-center select-none">
      <div className="max-w-md w-full p-8 rounded-2xl border border-border bg-surface space-y-6">
        <Compass className="w-8 h-8 mx-auto text-muted-foreground" />

        <div className="space-y-2">
          <span className="font-mono text-xs font-medium text-muted-foreground">
            404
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
