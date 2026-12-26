import { describe, expect, it } from 'vitest';
import {
  isTestModeSearch,
  resolveManualCheckOutcome,
  shouldRegisterServiceWorker,
} from '../../src/ui/useAppUpdate';

describe('useAppUpdate PWA & offline helpers', () => {
  it('detects ?testMode=1 accurately from search params', () => {
    expect(isTestModeSearch('?testMode=1')).toBe(true);
    expect(isTestModeSearch('?debug=1&testMode=1')).toBe(true);
    expect(isTestModeSearch('?testMode=0')).toBe(false);
    expect(isTestModeSearch('')).toBe(false);
  });

  it('registers Service Worker only in production outside ?testMode=1 when supported', () => {
    expect(shouldRegisterServiceWorker(false, '', true)).toBe(true);
    expect(shouldRegisterServiceWorker(false, '?debug=1', true)).toBe(true);
    expect(shouldRegisterServiceWorker(true, '', true)).toBe(false);
    expect(shouldRegisterServiceWorker(false, '?testMode=1', true)).toBe(false);
    expect(shouldRegisterServiceWorker(false, '', false)).toBe(false);
  });

  it('merges version.json, SW needRefresh, offline, and up-to-date manual check outcomes', () => {
    expect(
      resolveManualCheckOutcome({
        fetchResult: { status: 'ok', version: 'next-sha' },
        currentVersion: 'curr-sha',
        swNeedRefresh: false,
      }),
    ).toEqual({
      nextAvailableVersion: 'next-sha',
      nextManualStatus: 'idle',
    });

    expect(
      resolveManualCheckOutcome({
        fetchResult: { status: 'ok', version: 'curr-sha' },
        currentVersion: 'curr-sha',
        swNeedRefresh: true,
      }),
    ).toEqual({
      nextAvailableVersion: null,
      nextManualStatus: 'idle',
    });

    expect(
      resolveManualCheckOutcome({
        fetchResult: { status: 'offline' },
        currentVersion: 'curr-sha',
        swNeedRefresh: false,
      }),
    ).toEqual({
      nextAvailableVersion: null,
      nextManualStatus: 'offline',
    });

    expect(
      resolveManualCheckOutcome({
        fetchResult: { status: 'ok', version: 'curr-sha' },
        currentVersion: 'curr-sha',
        swNeedRefresh: false,
      }),
    ).toEqual({
      nextAvailableVersion: null,
      nextManualStatus: 'up-to-date',
    });
  });
});
