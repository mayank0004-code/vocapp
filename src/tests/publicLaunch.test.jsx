// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

vi.mock('../services/ai', () => ({
  reportCachedItem: vi.fn()
}));

import { reportCachedItem } from '../services/ai';
import { scrubText, reportError, resetTelemetryForTest } from '../services/telemetry';
import { ReportIssueButton } from '../ui/ReportIssueButton';
import { LegalPage } from '../pages/LegalPage';
import { CONTACT_EMAIL } from '../config/legal';

afterEach(() => {
  cleanup();
});

describe('telemetry PII scrubbing & limits', () => {
  beforeEach(() => {
    resetTelemetryForTest();
    window.__VOCAPP_TELEMETRY_HOOK__ = undefined;
  });
  afterEach(() => {
    window.__VOCAPP_TELEMETRY_HOOK__ = undefined;
  });

  it('scrubs emails, Bearer headers, and JWT tokens', () => {
    const out = scrubText('Failed for alice@example.com with Bearer abc.def and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456');
    expect(out).not.toContain('alice@example.com');
    expect(out).not.toContain('abc.def');
    expect(out).not.toContain('eyJhbGci');
    expect(out).toContain('[email]');
    expect(out).toContain('[token]');
  });

  it('dedupes identical errors within window and ignores benign noise', () => {
    const seen = [];
    window.__VOCAPP_TELEMETRY_HOOK__ = (p) => seen.push(p);

    expect(reportError(new Error('ResizeObserver loop limit exceeded'))).toBeNull();
    expect(reportError({ code: 'auth/popup-closed-by-user', message: 'closed' })).toBeNull();

    const p1 = reportError(new Error('Boom alice@test.com'), { source: 'test' });
    const p2 = reportError(new Error('Boom alice@test.com'), { source: 'test' });
    expect(p1).not.toBeNull();
    expect(p2).toBeNull();
    expect(seen).toHaveLength(1);
    expect(seen[0].message).toBe('Boom [email]');
  });
});

describe('ReportIssueButton', () => {
  beforeEach(() => {
    reportCachedItem.mockReset();
  });

  it('renders nothing when cacheRef is missing', () => {
    const { container } = render(<ReportIssueButton cacheRef={null} />);
    expect(container.firstChild).toBeNull();
  });

  it('stops Escape propagation so parent sheets stay open', () => {
    const parentKeyDown = vi.fn();
    render(
      <div onKeyDown={parentKeyDown}>
        <ReportIssueButton cacheRef={{ collection: 'dictionary_cache', id: 'color' }} useToast={false} />
      </div>
    );
    fireEvent.click(screen.getByRole('button', { name: /report an issue/i }));
    const textarea = screen.getByLabelText(/optional issue note/i);
    fireEvent.keyDown(textarea, { key: 'Escape' });
    expect(parentKeyDown).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/optional issue note/i)).toBeNull();
  });

  it('handles duplicate report responses and resets when cacheRef changes', async () => {
    reportCachedItem.mockResolvedValueOnce({ recorded: false, duplicate: true });
    const { rerender } = render(
      <ReportIssueButton cacheRef={{ collection: 'dictionary_cache', id: 'color' }} useToast={false} />
    );
    fireEvent.click(screen.getByRole('button', { name: /report an issue/i }));
    fireEvent.click(screen.getByRole('button', { name: /send report/i }));

    await waitFor(() => {
      expect(reportCachedItem).toHaveBeenCalledWith('dictionary_cache', 'color', 'wrong_definition', '');
      expect(screen.getByRole('button')).toHaveProperty('disabled', true);
    });

    // Advancing to a new cached item resets the button state cleanly.
    rerender(
      <ReportIssueButton cacheRef={{ collection: 'dictionary_cache', id: 'lucid' }} useToast={false} />
    );
    expect(screen.getByRole('button', { name: /report an issue/i })).toHaveProperty('disabled', false);
  });
});

describe('LegalPage', () => {
  it('renders Privacy Policy and Terms with contact email and back action', () => {
    const onBack = vi.fn();
    const { rerender } = render(<LegalPage kind="privacy" onBack={onBack} />);
    expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getAllByText(CONTACT_EMAIL).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('link', { name: /back to vocapp/i }));
    expect(onBack).toHaveBeenCalledTimes(1);

    rerender(<LegalPage kind="terms" onBack={onBack} />);
    expect(screen.getByRole('heading', { name: 'Terms of Service' })).toBeTruthy();
  });
});
