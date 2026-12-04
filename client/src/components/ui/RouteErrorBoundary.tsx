import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { NeonButton } from './NeonButton';
import { Logo } from '../aurora/Logo';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class RouteErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[RouteErrorBoundary] Uncaught route error:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[50vh] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl border border-danger/30 bg-[color-mix(in_srgb,var(--surface)_92%,transparent)] backdrop-blur-2xl p-6 shadow-layered-lg text-center space-y-4">
            <div className="flex justify-center">
              <Logo variant="static" size="sm" />
            </div>
            <div className="w-12 h-12 rounded-2xl bg-danger/10 border border-danger/30 flex items-center justify-center mx-auto text-danger">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-foreground">Something went wrong</h2>
              <p className="text-xs text-muted-foreground leading-relaxed">
                We could not display this view right now. Try reloading the page or returning to your workspace.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="px-4 py-2 text-xs font-mono rounded-xl border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Try Again
              </button>
              <NeonButton
                variant="primary"
                size="sm"
                onClick={this.handleReload}
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
              >
                Reload Page
              </NeonButton>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
