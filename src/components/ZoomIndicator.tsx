import { useEffect, useState } from 'react';

const SHOW_MS = 1200;

/** Desktop app only: shows "110 %" for a moment after the zoom changes (Ctrl + wheel, Ctrl +/-/0). Nothing in the web build. */
export function ZoomIndicator() {
  const [percent, setPercent] = useState<number | null>(null);

  useEffect(() => window.zenfut?.onZoomChange?.(setPercent), []);
  useEffect(() => {
    if (percent === null) return undefined;
    const timer = window.setTimeout(() => setPercent(null), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [percent]);

  return (
    <div className="zoom-indicator" role="status" aria-live="polite" data-visible={percent !== null}>
      {percent !== null ? `Zoom ${percent} %` : ''}
    </div>
  );
}
