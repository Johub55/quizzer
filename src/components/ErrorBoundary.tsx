import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('PaaltjesQuiz ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.error) {
      let friendlyMessage = 'Er ging iets mis bij het laden van de quiz.';
      try {
        const parsed = JSON.parse(this.state.error.message) as { error?: string };
        if (parsed.error) {
          friendlyMessage = `Verbindings- of rechtenfout: ${parsed.error}`;
        }
      } catch {
        friendlyMessage = this.state.error.message || friendlyMessage;
      }

      return (
        <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 space-y-4 text-center">
            <h1 className="font-display text-xl font-bold text-slate-900">
              Oeps, even opnieuw verbinden
            </h1>
            <p className="text-sm text-slate-600 break-words">{friendlyMessage}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null });
                window.location.reload();
              }}
              className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors"
            >
              Pagina herladen
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
