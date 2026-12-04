import { ShieldAlert, Home, ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/layout/AuthLayout';
import { NeonButton } from '../components/ui/NeonButton';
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
    <AuthLayout visualEmphasis="lock">
      <div className="rounded-3xl border border-danger/30 bg-[color-mix(in_srgb,var(--surface)_94%,transparent)] backdrop-blur-2xl p-6 sm:p-7 shadow-layered-lg text-center space-y-5 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-rose-500 to-amber-500" />

        <div className="w-12 h-12 rounded-2xl border border-danger/30 bg-danger/10 flex items-center justify-center mx-auto text-danger">
          <ShieldAlert className="w-6 h-6" />
        </div>

        <div className="space-y-2">
          <span className="font-mono text-xs font-semibold uppercase tracking-widest text-danger">
            403 · Access Restricted
          </span>
          <h2 className="text-2xl font-bold text-foreground tracking-tight">
            Access denied
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Your current role does not have permission to view this workspace.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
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
    </AuthLayout>
  );
}

export default AccessDeniedPage;
