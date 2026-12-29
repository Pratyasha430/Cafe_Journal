import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('App ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FAF5ED] text-[#332118] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-[8px] border border-[#DFD3C3] bg-[#FFFCF8] p-6 space-y-3 cafe-card-shadow">
            <h1 className="font-display text-2xl font-semibold text-[#332118]">
              Something went wrong
            </h1>
            <p className="text-sm text-[#6E5B4F]">
              Cafe Finder ran into an unexpected error. Refresh the page to continue.
            </p>
            {this.state.message && (
              <p className="text-xs text-[#6E5B4F] bg-[#FAF5ED] border border-[#DFD3C3] rounded-[6px] p-2.5 break-words">
                {this.state.message.slice(0, 260)}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 min-h-[40px] rounded-[8px] bg-[#A85538] text-white text-sm font-medium hover:bg-[#8F442B] cursor-pointer"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
