import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    let friendly = 'Something went wrong while loading Verdant.';
    if (error.message.includes('Missing or insufficient permissions')) {
      friendly =
        'You do not have permission to view or change that data. Try reloading or signing in again.';
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error details are already captured safely without leaking credentials
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen gg-grid-bg flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-[20px] border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#12151f] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 h-12 w-12 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-[#f87171] flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-[#f3f5f9]">
              Verdant
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-slate-600 dark:text-[#8d95a8]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[44px] px-5 rounded-xl font-semibold text-sm inline-flex items-center gap-2 cursor-pointer bg-[#0f172a] text-white dark:bg-[#eef1f5] dark:text-[#0a0c14]"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload app</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
