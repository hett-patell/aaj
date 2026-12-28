import React from "react";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  message: string;
  reloadLabel: string;
  /** Changing this (e.g. the route) clears the error. */
  resetKey?: string;
}

/** Keeps the rest of the app alive when a screen fails, usually because its code can't be fetched offline. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="rounded-2xl border surface-sheet px-6 py-10 text-center space-y-4">
        <p className="text-sm sm:text-base" style={{ color: "var(--ink-soft)" }}>
          {this.props.message}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-5 py-2 rounded-full text-sm font-semibold cursor-pointer"
          style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
        >
          {this.props.reloadLabel}
        </button>
      </div>
    );
  }
}
