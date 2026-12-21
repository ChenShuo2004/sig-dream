import { useCallback, useEffect, useState } from 'react';
import type { AgentTaskSummary } from '@shared/types';

const STORAGE_KEY = 'opentv.agent.readTurnIds.v1';

function readStoredMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function isTaskResultUnread(
  task: Pick<AgentTaskSummary, 'id' | 'state' | 'lastTurnId'>,
  readMap: Record<string, string>,
): boolean {
  if (!task.lastTurnId) return false;
  if (task.state === 'running') return false;
  return readMap[task.id] !== task.lastTurnId;
}

export function useReadTaskResults() {
  const [readMap, setReadMap] = useState<Record<string, string>>(() => readStoredMap());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        setReadMap(readStoredMap());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const markRead = useCallback((sessionId: string, lastTurnId?: string) => {
    if (!sessionId || !lastTurnId) return;
    setReadMap((prev) => {
      if (prev[sessionId] === lastTurnId) return prev;
      const next = { ...prev, [sessionId]: lastTurnId };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }, []);

  const isUnread = useCallback(
    (task: Pick<AgentTaskSummary, 'id' | 'state' | 'lastTurnId'>) => isTaskResultUnread(task, readMap),
    [readMap],
  );

  return { readMap, markRead, isUnread };
}
