import React from 'react';
import { reportError } from '../services/telemetry';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
    reportError(error, {
      source: 'ErrorBoundary',
      componentStack: errorInfo?.componentStack
    });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    } else {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 'var(--sp-6, 24px)',
          textAlign: 'center',
          background: 'var(--bg-color, #0B0B0D)',
          color: 'var(--text-primary, #F4F3F0)',
          fontFamily: 'var(--font-family, var(--sans, system-ui, -apple-system, sans-serif))',
        }}>
          <div style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            background: 'rgba(255, 59, 48, 0.1)',
            color: 'var(--color-error, #FF8A80)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 'var(--sp-4, 16px)',
            fontSize: 24,
          }}>
            ⚠️
          </div>
          <h2 style={{
            fontSize: 'var(--type-title, 22px)',
            fontWeight: 600,
            marginBottom: 'var(--sp-2, 8px)',
            letterSpacing: '-0.02em',
          }}>
            Something unexpected occurred
          </h2>
          <p style={{
            fontSize: 'var(--type-body, 15px)',
            color: 'var(--text-secondary, #A1A1A6)',
            maxWidth: 400,
            lineHeight: 1.5,
            marginBottom: 'var(--sp-5, 20px)',
          }}>
            {import.meta.env.DEV
              ? (this.state.error?.message || "An error occurred while displaying this content.")
              : "An error occurred while displaying this content. Your saved words and progress are safe."}
          </p>
          <button
            className="btn btn-primary"
            onClick={this.handleReset}
            style={{ minWidth: 140, minHeight: 44, padding: '0 20px', borderRadius: 12, border: 0, background: 'var(--accent-color, #4B57E8)', color: '#fff', fontWeight: 600, fontSize: 15, cursor: 'pointer' }}
          >
            Reload Vocapp
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
