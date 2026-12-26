import { useCallback, useEffect, useRef, useState } from 'react';

const POLL_INTERVAL_MS = 5 * 60 * 1000;
const AUTO_CHECK_THROTTLE_MS = 15 * 1000;
const UP_TO_DATE_FEEDBACK_MS = 2500;
const OFFLINE_FEEDBACK_MS = 3500;

interface VersionManifest {
  version?: unknown;
  builtAt?: unknown;
}

export type VersionFetchResult =
  | { status: 'ok'; version: string }
  | { status: 'offline' }
  | { status: 'unavailable' };

export type ManualCheckStatus = 'idle' | 'checking' | 'up-to-date' | 'offline';

export interface AppUpdateState {
  currentVersion: string;
  availableVersion: string | null;
  needRefresh: boolean;
  hasUpdate: boolean;
  manualStatus: ManualCheckStatus;
  checkNow: () => Promise<void>;
  applyUpdate: () => void;
}

export function isTestModeSearch(search: string): boolean {
  try {
    return new URLSearchParams(search).get('testMode') === '1';
  } catch {
    return false;
  }
}

function isTestMode(): boolean {
  if (typeof window === 'undefined') return false;
  return isTestModeSearch(window.location.search);
}

/**
 * Service Worker is only registered in production builds outside `?testMode=1`
 * so DEV HMR and deterministic Playwright E2E runs stay isolated from SW caches.
 */
export function shouldRegisterServiceWorker(
  isDev: boolean = import.meta.env.DEV,
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  hasServiceWorker: boolean = typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
): boolean {
  return !isDev && !isTestModeSearch(search) && hasServiceWorker;
}

/**
 * Pure decision helper for manual update check outcomes across online, offline,
 * version.json, and Service Worker waiting states.
 */
export function resolveManualCheckOutcome(params: {
  fetchResult: VersionFetchResult;
  currentVersion: string;
  swNeedRefresh: boolean;
}): { nextAvailableVersion: string | null; nextManualStatus: ManualCheckStatus } {
  const { fetchResult, currentVersion, swNeedRefresh } = params;
  if (fetchResult.status === 'ok' && fetchResult.version !== currentVersion) {
    return { nextAvailableVersion: fetchResult.version, nextManualStatus: 'idle' };
  }
  if (swNeedRefresh) {
    return { nextAvailableVersion: null, nextManualStatus: 'idle' };
  }
  if (fetchResult.status === 'offline') {
    return { nextAvailableVersion: null, nextManualStatus: 'offline' };
  }
  return { nextAvailableVersion: null, nextManualStatus: 'up-to-date' };
}

/**
 * Silently strip the cache-busting `_v` query parameter after reload.
 */
export function cleanVersionQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_v')) return;
    try {
      window.sessionStorage?.setItem('helio-terrarium:skip-cover-once', '1');
    } catch {
      // Ignore restricted sessionStorage
    }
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

async function fetchRemoteVersion(): Promise<VersionFetchResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline' };
  }
  if (import.meta.env.DEV) {
    return { status: 'unavailable' };
  }
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return { status: 'unavailable' };
    const data = (await res.json()) as VersionManifest;
    if (typeof data?.version === 'string' && data.version.trim().length > 0) {
      return { status: 'ok', version: data.version.trim() };
    }
    return { status: 'unavailable' };
  } catch {
    return { status: 'offline' };
  }
}

export function useAppUpdate(): AppUpdateState {
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [needRefresh, setNeedRefresh] = useState(false);
  const [manualStatus, setManualStatus] = useState<ManualCheckStatus>('idle');

  const lastAutoCheckRef = useRef(0);
  const inFlightRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const needRefreshRef = useRef(false);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  const triggerServiceWorkerUpdate = useCallback(async () => {
    const registration = swRegistrationRef.current;
    if (!registration) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      await registration.update();
    } catch {
      // Ignore offline or transient SW update check errors
    }
  }, []);

  const scheduleFeedbackReset = useCallback((durationMs: number) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setManualStatus('idle');
      feedbackTimerRef.current = null;
    }, durationMs);
  }, []);

  const runCheck = useCallback(
    async (manual: boolean) => {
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
        const [fetchResult] = await Promise.all([
          fetchRemoteVersion(),
          triggerServiceWorkerUpdate(),
        ]);

        const outcome = resolveManualCheckOutcome({
          fetchResult,
          currentVersion: __APP_VERSION__,
          swNeedRefresh: needRefreshRef.current,
        });

        if (outcome.nextAvailableVersion !== null) {
          // Never auto-reload silently; always prompt the player to confirm updating
          setAvailableVersion(outcome.nextAvailableVersion);
          if (manual) {
            setManualStatus('idle');
          }
        } else if (manual) {
          setManualStatus(outcome.nextManualStatus);
          if (outcome.nextManualStatus === 'offline') {
            scheduleFeedbackReset(OFFLINE_FEEDBACK_MS);
          } else if (outcome.nextManualStatus === 'up-to-date') {
            scheduleFeedbackReset(UP_TO_DATE_FEEDBACK_MS);
          }
        }
      } finally {
        inFlightRef.current = false;
      }
    },
    [scheduleFeedbackReset, triggerServiceWorkerUpdate],
  );

  // Manual Service Worker registration via virtual:pwa-register (production & non-testMode only)
  useEffect(() => {
    if (!shouldRegisterServiceWorker()) {
      return undefined;
    }

    let cancelled = false;
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return;
        updateSWRef.current = registerSW({
          immediate: true,
          onNeedRefresh() {
            needRefreshRef.current = true;
            setNeedRefresh(true);
            setManualStatus('idle');
          },
          onRegisteredSW(_swScriptUrl, registration) {
            swRegistrationRef.current = registration;
          },
          onRegisterError() {
            // Gracefully ignore SW registration failures in restricted browser contexts
          },
        });
      })
      .catch(() => {
        // Ignore registration module load errors when offline or unsupported
      });

    return () => {
      cancelled = true;
    };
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
    try {
      window.sessionStorage?.setItem('helio-terrarium:skip-cover-once', '1');
    } catch {
      // Ignore restricted sessionStorage
    }
    const fallbackVersion = availableVersion ?? String(Date.now());
    if (needRefreshRef.current && updateSWRef.current) {
      void updateSWRef.current(true).catch(() => {
        reloadWithVersion(fallbackVersion);
      });
      return;
    }
    reloadWithVersion(fallbackVersion);
  }, [availableVersion]);

  const hasUpdate = Boolean(availableVersion) || needRefresh;

  return {
    currentVersion: __APP_VERSION__,
    availableVersion,
    needRefresh,
    hasUpdate,
    manualStatus,
    checkNow,
    applyUpdate,
  };
}
