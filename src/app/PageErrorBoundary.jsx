import React from 'react';
import Button from '../ui/Button';
import { reportError } from '../services/telemetry';

// A page that fails to load (or crashes while rendering) shows a recoverable
// screen inside its own slot instead of replacing the whole app. A missing
// code chunk, usually left behind by a new deploy, is fixed by reloading.
export function isChunkLoadError(error) {
  const msg = String(error?.message || error || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk|ChunkLoadError|MIME type/i.test(msg);
}

export default class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Page failed to render:', error, info);
    reportError(error, {
      source: 'PageErrorBoundary',
      level: isChunkLoadError(error) ? 'info' : 'error',
      componentStack: info?.componentStack
    });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const isChunk = isChunkLoadError(error);

    return (
      <div
        style={this.props.overlay
          ? { position: 'fixed', inset: 0, zIndex: 80, background: 'var(--bg)', display: 'flex', flexDirection: 'column' }
          : { minHeight: '100%', display: 'flex', flexDirection: 'column' }}
      >
        <header className="navbar">
          <button type="button" className="back-btn" onClick={this.props.onBack}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            Back
          </button>
          <span />
          <span />
        </header>
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            padding: '40px 32px',
            textAlign: 'center'
          }}
        >
          <h2 style={{ margin: 0, fontSize: '20px', fontWeight: 600 }}>
            {isChunk ? 'A new version is ready' : 'This page hit a snag'}
          </h2>
          <p style={{ margin: '0 0 10px', fontSize: '15px', color: 'var(--fg3)', lineHeight: 1.5, maxWidth: '320px' }}>
            {isChunk
              ? 'Vocapp was updated while it was open. Reload to pick up the latest version.'
              : 'Something went wrong while showing this page. Your words and progress are safe.'}
          </p>
          <div style={{ display: 'flex', gap: '10px', width: '100%', maxWidth: '320px' }}>
            <Button variant="grey" size="sm" onClick={this.props.onBack}>Go back</Button>
            <Button variant="pri" size="sm" onClick={() => window.location.reload()}>Reload</Button>
          </div>
        </div>
      </div>
    );
  }
}
