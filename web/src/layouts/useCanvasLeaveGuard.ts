import { use, useEffect } from 'react';
import { useBlocker } from 'react-router';
import type { canvasSaves } from '../store/canvasSaves';
import { PortalContainer } from '../productRoot';
import { confirmCanvasLeave, useAppStore } from '../store/useAppStore';

declare global {
  interface Window {
    flushCanvasSaves?: typeof canvasSaves.flushAll;
  }
}

export function useCanvasLeaveGuard() {
  const hosted = Boolean(use(PortalContainer));
  const saves = useAppStore(state => state.canvasSaves);
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && saves.hasUnsavedChanges(),
  );

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let cancelled = false;
    void confirmCanvasLeave().then(leave => {
      if (cancelled) return;
      if (leave) blocker.proceed();
      else blocker.reset();
    });
    return () => { cancelled = true; };
  }, [blocker]);

  useEffect(() => {
    if (!hosted) window.flushCanvasSaves = saves.flushAll;
    window.addEventListener('beforeunload', saves.beforeUnload);
    return () => {
      if (!hosted) delete window.flushCanvasSaves;
      window.removeEventListener('beforeunload', saves.beforeUnload);
    };
  }, [hosted, saves]);
}
