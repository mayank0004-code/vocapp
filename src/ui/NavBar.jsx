import React from 'react';

/** Sticky nav bar for pushed pages: back button (named after where it goes), centred title, optional right action. */
export function NavBar({ backLabel = 'Back', onBack, title = '', right = null }) {
  return (
    <header className="navbar">
      {onBack ? (
        <button type="button" className="back-btn" onClick={() => onBack()} aria-label={backLabel === 'Back' ? 'Back' : `Back to ${backLabel}`}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
          {backLabel}
        </button>
      ) : <span />}
      <span className="nav-title">{title}</span>
      {right || <span />}
    </header>
  );
}

export default NavBar;
