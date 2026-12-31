import { lazy, Suspense, useEffect, useState } from 'react';
import { installAudioUnlockListeners } from './audio/client';
import { applyThemeToDocument, getSceneTheme } from './scene/themes';
import { useGameStore } from './store/useGameStore';
import { HUD } from './ui/HUD';
import { ZenCover } from './ui/ZenCover';
import { reloadWithVersion } from './ui/useAppUpdate';

const LazyDebug2DView = lazy(() =>
  import('./debug/Debug2DView').then((mod) => ({ default: mod.Debug2DView })),
);
const LazyGameCanvas = lazy(() =>
  import('./scene/GameCanvas').then((mod) => ({ default: mod.GameCanvas })),
);

function hasDebugQueryParam(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('debug') === '1';
  } catch {
    return false;
  }
}

export function App() {
  const [preloadError, setPreloadError] = useState(false);
  const themeId = useGameStore((s) => s.theme);
  const theme = getSceneTheme(themeId);
  const debugQuery = hasDebugQueryParam();
  const showDebug2DEntry = import.meta.env.DEV || debugQuery;
  const debug2D = showDebug2DEntry && debugQuery;

  useEffect(() => {
    applyThemeToDocument(themeId);
  }, [themeId]);

  useEffect(() => {
    const handlePreloadError = (event: Event) => {
      event.preventDefault();
      setPreloadError(true);
    };
    window.addEventListener('vite:preloadError', handlePreloadError);
    const uninstallAudioUnlock = installAudioUnlockListeners();
    return () => {
      window.removeEventListener('vite:preloadError', handlePreloadError);
      uninstallAudioUnlock();
    };
  }, []);

  return (
    <>
      {debug2D ? (
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center bg-[#EDE8DF] text-sm text-[#6B645A]">
              正在加载 2D 调试视图…
            </div>
          }
        >
          <LazyDebug2DView />
        </Suspense>
      ) : (
        <main
          style={{ backgroundColor: theme.bodyBg }}
          className="relative h-full w-full overflow-hidden transition-colors duration-300"
        >
          <Suspense fallback={null}>
            <LazyGameCanvas />
          </Suspense>
          <HUD showDebug2DEntry={showDebug2DEntry} />
          <ZenCover />
        </main>
      )}

      {preloadError && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[#2B303A]/60 p-4 backdrop-blur-xs"
          role="alertdialog"
          aria-modal="true"
          aria-label="发现新版本"
        >
          <div className="w-full max-w-xs rounded-2xl border border-[#D8CFC2] bg-[#F8F5EE] p-5 text-center shadow-xl">
            <h2 className="text-lg font-semibold text-[#2B303A]">发现新版本</h2>
            <p className="mt-2 text-sm text-[#6B645A]">
              页面资源已更新，刷新后即可加载最新内容。
            </p>
            <button
              type="button"
              onClick={() => reloadWithVersion(String(Date.now()))}
              className="mt-4 w-full cursor-pointer touch-manipulation rounded-xl bg-[#C86D51] px-4 py-2.5 text-sm font-medium text-white active:scale-95"
            >
              立即刷新
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default App;
