/// <reference types="vite/client" />

interface AppBridge {
  minimize(): void;
  toggleMaximize(): void;
  close(): void;
  isMaximized(): Promise<boolean>;
  onMaximizedChange(cb: (maximized: boolean) => void): () => void;
  /** Desktop only: the page zoom in percent after Ctrl + wheel / Ctrl +/-/0. */
  onZoomChange(cb: (percent: number) => void): () => void;
  onShotNavigate(cb: (page: string) => void): () => void;
  userData: import('./lib/userData').UserDataBridge;
  fatalCache: import('./lib/fatalCache').FatalCacheBridge;
  sync: import('./lib/syncRuntime').SyncBridge;
  squads: import('./lib/squadsCloud').SquadsBridge;
  updates: import('./lib/updates').UpdatesBridge;
}

interface Window {
  zenfut?: AppBridge;
}
