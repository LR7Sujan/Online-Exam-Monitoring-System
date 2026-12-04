import { ShieldAlert, Home, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { NeonButton } from '../components/ui/NeonButton';
import { Logo } from '../components/aurora/Logo';
import { useAuthStore } from '../store/authStore';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export function AccessDeniedPage() {
  useDocumentTitle('Access Denied · ProctorIQ');
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const fallbackRoute =
    user?.role === 'ADMIN'
      ? '/admin'
      : user?.role === 'PROCTOR'
        ? '/proctor'
        : user?.role === 'STUDENT'
          ? '/student'
          : '/';

  return (
    <div className="min-h-screen bg-transparent flex flex-col items-center justify-center p-6 text-center select-none">
      <div className="max-w-md w-full p-8 rounded-3xl border border-danger/30 bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-2xl shadow-layered-lg space-y-6">
        <div className="flex justify-center">
          <Logo variant="static" size="md" />
        </div>

        <div className="w-12 h-12 rounded-2xl border border-danger/30 bg-danger/10 flex items-center justify-center mx-auto text-danger">
          <ShieldAlert className="w-6 h-6" />
        </div>

        <div className="space-y-2">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-danger">
            403 · Access Restricted
          </span>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">
            Access denied
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Your current role does not have permission to view this workspace.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex-1 py-2.5 px-4 rounded-xl border border-border bg-surface-2 text-xs font-medium text-foreground hover:bg-muted transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Go Back</span>
          </button>
          <NeonButton
            variant="primary"
            size="md"
            leftIcon={<Home className="w-4 h-4" />}
            onClick={() => navigate(fallbackRoute)}
            className="flex-1 justify-center"
          >
            My Workspace
          </NeonButton>
        </div>
      </div>
    </div>
  );
}

export default AccessDeniedPage;
