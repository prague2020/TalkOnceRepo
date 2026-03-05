import { Component, ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    console.error("[ErrorBoundary] Caught render error:", error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen flex flex-col items-center justify-center gap-4 bg-background text-foreground px-6">
          <div className="text-4xl font-bold">Something went wrong</div>
          <div className="text-muted-foreground text-center max-w-sm">
            The app encountered an unexpected error. Tap the button below to reload.
          </div>
          <button
            onClick={this.handleReload}
            className="mt-2 px-6 py-3 rounded-md bg-primary text-primary-foreground font-medium"
            data-testid="button-error-reload"
          >
            Reload App
          </button>
          {this.state.error && (
            <div className="text-xs text-muted-foreground max-w-sm text-center break-words">
              {this.state.error.message}
            </div>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
