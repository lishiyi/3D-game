import { useEffect, useState } from 'react';
import { Debug2DView } from './debug/Debug2DView';

export function App() {
  const [preloadError, setPreloadError] = useState(false);

  useEffect(() => {
    const handlePreloadError = (event: Event) => {
      event.preventDefault();
      setPreloadError(true);
    };
    window.addEventListener('vite:preloadError', handlePreloadError);
    return () => {
      window.removeEventListener('vite:preloadError', handlePreloadError);
    };
  }, []);

  return (
    <>
      <Debug2DView />
      {preloadError && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2B303A]/60 p-4 backdrop-blur-xs"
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
              onClick={() => window.location.reload()}
              className="mt-4 w-full rounded-xl bg-[#C86D51] px-4 py-2.5 text-sm font-medium text-white active:scale-95"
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
