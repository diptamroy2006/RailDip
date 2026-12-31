import { Component } from "react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {}

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[var(--bg-canvas)] flex items-center justify-center p-6">
          <div className="rd-card max-w-[380px] w-full p-6 text-center space-y-3">
            <div className="text-[length:calc(17px*var(--rd-fs))] font-extrabold text-[var(--maroon-800)]">
              Something went wrong
            </div>
            <p className="text-[length:calc(13px*var(--rd-fs))] text-[var(--text-secondary)]">
              RailDip hit an unexpected display error. Your saved searches are safe.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rd-btn-primary px-5 py-2.5 text-[length:calc(13.5px*var(--rd-fs))]"
            >
              Reload RailDip
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
