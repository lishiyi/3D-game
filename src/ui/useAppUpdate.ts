import { useCallback, useEffect, useRef, useState } from 'react';
import { useGameStore } from '../store/useGameStore';

const POLL_INTERVAL_MS = 5 * 60 * 1000;
const AUTO_CHECK_THROTTLE_MS = 15 * 1000;
const UP_TO_DATE_FEEDBACK_MS = 2500;

interface VersionManifest {
  version?: unknown;
  builtAt?: unknown;
}

export type ManualCheckStatus = 'idle' | 'checking' | 'up-to-date';

export interface AppUpdateState {
  currentVersion: string;
  availableVersion: string | null;
  manualStatus: ManualCheckStatus;
  checkNow: () => Promise<void>;
  applyUpdate: () => void;
}

function isTestMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('testMode') === '1';
  } catch {
    return false;
  }
}

/**
 * Silently strip the cache-busting `_v` query parameter after reload.
 */
export function cleanVersionQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_v')) return;
    url.searchParams.delete('_v');
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch {
    // Ignore restricted history or malformed URLs
  }
}

/**
 * Reload via `_v=<version>` query parameter to bypass iOS Standalone HTML cache.
 */
export function reloadWithVersion(nextVersion: string): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('_v', nextVersion);
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

async function fetchRemoteVersion(): Promise<string | null> {
  if (import.meta.env.DEV) return null;
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as VersionManifest;
    if (typeof data?.version === 'string' && data.version.trim().length > 0) {
      return data.version.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function useAppUpdate(): AppUpdateState {
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [manualStatus, setManualStatus] = useState<ManualCheckStatus>('idle');

  const lastAutoCheckRef = useRef(0);
  const inFlightRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);

  const runCheck = useCallback(async (manual: boolean) => {
    const testMode = isTestMode();
    if (!manual && (import.meta.env.DEV || testMode)) {
      return;
    }

    const now = Date.now();
    if (!manual && now - lastAutoCheckRef.current < AUTO_CHECK_THROTTLE_MS) {
      return;
    }
    if (inFlightRef.current) return;

    if (!manual) {
      lastAutoCheckRef.current = now;
    } else {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      setManualStatus('checking');
    }

    inFlightRef.current = true;
    try {
      const remoteVersion = await fetchRemoteVersion();
      const hasNewVersion =
        remoteVersion !== null && remoteVersion !== __APP_VERSION__;

      if (hasNewVersion) {
        if (manual) {
          reloadWithVersion(remoteVersion);
          return;
        }

        const { state, undoStack } = useGameStore.getState();
        const isCleanInitialState =
          state.moves === 0 && !state.isWon && undoStack.length === 0;

        if (isCleanInitialState && !testMode) {
          reloadWithVersion(remoteVersion);
          return;
        }

        setAvailableVersion(remoteVersion);
      } else if (manual) {
        setManualStatus('up-to-date');
        feedbackTimerRef.current = window.setTimeout(() => {
          setManualStatus('idle');
          feedbackTimerRef.current = null;
        }, UP_TO_DATE_FEEDBACK_MS);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (import.meta.env.DEV || isTestMode()) {
      return undefined;
    }

    void runCheck(false);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    };

    const handlePageShow = () => {
      void runCheck(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void runCheck(false);
      }
    }, POLL_INTERVAL_MS);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.clearInterval(intervalId);
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, [runCheck]);

  const checkNow = useCallback(async () => {
    await runCheck(true);
  }, [runCheck]);

  const applyUpdate = useCallback(() => {
    reloadWithVersion(availableVersion ?? String(Date.now()));
  }, [availableVersion]);

  return {
    currentVersion: __APP_VERSION__,
    availableVersion,
    manualStatus,
    checkNow,
    applyUpdate,
  };
}
