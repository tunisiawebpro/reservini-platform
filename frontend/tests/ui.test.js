import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatMoney, formatDate, escapeHtml, statusBadge } from '../public/js/core/ui.js';

describe('formatMoney', () => {
  it('formats a decimal string with two decimals', () => {
    expect(formatMoney('12345.678')).toBe('12,345.68');
  });

  it('formats an integer string', () => {
    expect(formatMoney('1000')).toBe('1,000.00');
  });

  it('returns — for null or undefined', () => {
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney(undefined)).toBe('—');
  });

  it('formats zero', () => {
    expect(formatMoney('0')).toBe('0.00');
  });
});

describe('formatDate', () => {
  it('returns — for empty input', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('')).toBe('—');
  });

  it('formats an ISO date string', () => {
    const result = formatDate('2026-10-21T18:00:00.000Z');
    expect(result).toContain('2026');
  });
});

describe('escapeHtml', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert("xss")&lt;/script&gt;'
    );
  });

  it('returns empty string for null/undefined', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });
});

describe('statusBadge', () => {
  it('returns a span with badge class and status label', () => {
    const result = statusBadge('pending');
    expect(result).toContain('badge');
    expect(result).toContain('badge pending');
    expect(result).toContain('Pending');
  });

  it('handles unknown status gracefully', () => {
    const result = statusBadge('unknown_status');
    expect(result).toContain('badge');
    expect(result).toContain('Unknown Status');
  });
});
