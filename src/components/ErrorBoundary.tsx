import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Ocurrió un error inesperado.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Error en la aplicación:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  public render() {
    if (this.state.hasError) {
      let friendlyMessage =
        'Se produjo un problema al conectar con la base de datos. Por favor, intenta nuevamente.';
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed?.error) {
          if (String(parsed.error).toLowerCase().includes('permission')) {
            friendlyMessage =
              'Tu sesión actual no tiene permisos para realizar esta operación o consultar estos datos.';
          } else {
            friendlyMessage = String(parsed.error);
          }
        }
      } catch {
        // Error message is plain text
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
            <div className="flex items-center gap-3 text-red-700 mb-4">
              <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900">
                No pudimos completar la acción
              </h2>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed mb-6">
              {friendlyMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
