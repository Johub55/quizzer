import { useCallback, useEffect, useRef, useState } from 'react';
import { buildBackendWsUrl, getActiveBackendOrigin } from '../shared/links';
import type { RoomSnapshot } from '../shared/types';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

interface UseQuizSocketOptions {
  onMessage?: (msg: Record<string, unknown>) => void;
  onReconnect?: (send: (payload: Record<string, unknown>) => void) => void;
}

export function useQuizSocket(options: UseQuizSocketOptions = {}) {
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const queueRef = useRef<string[]>([]);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const send = useCallback((payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(payload);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    } else if (!buildBackendWsUrl(getActiveBackendOrigin())) {
      setLastError(
        'Geen live quizserver verbonden. Open deze pagina via de link van je docent of QR-code.'
      );
    } else {
      queueRef.current.push(serialized);
    }
  }, []);

  useEffect(() => {
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let hasConnectedOnce = false;

    function connect() {
      if (!active) return;
      const wsUrl = buildBackendWsUrl(getActiveBackendOrigin());
      if (!wsUrl) {
        setStatus('disconnected');
        return;
      }

      setStatus('connecting');
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) {
          ws.close();
          return;
        }
        setStatus('connected');
        setLastError(null);

        while (queueRef.current.length > 0) {
          const item = queueRef.current.shift();
          if (item) ws.send(item);
        }

        if (hasConnectedOnce) {
          optionsRef.current.onReconnect?.(send);
        }
        hasConnectedOnce = true;
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as Record<string, unknown>;
          if (data.type === 'room:state' && data.snapshot) {
            setSnapshot(data.snapshot as RoomSnapshot);
          } else if (data.type === 'room:created' && data.snapshot) {
            setSnapshot(data.snapshot as RoomSnapshot);
          } else if (data.type === 'player:joined' && data.snapshot) {
            setSnapshot(data.snapshot as RoomSnapshot);
          } else if (data.type === 'error' && typeof data.message === 'string') {
            setLastError(data.message);
          }
          optionsRef.current.onMessage?.(data);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setStatus('disconnected');
        reconnectTimer = setTimeout(connect, 1400);
      };

      ws.onerror = () => {
        // Close handler manages reconnect
      };
    }

    connect();

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [send]);

  return {
    status,
    snapshot,
    setSnapshot,
    lastError,
    clearError: () => setLastError(null),
    send,
  };
}
