import type { ClientEvent, ServerEvent } from './types';

type Kind = ServerEvent['type'];
type Message<K extends Kind> = Extract<ServerEvent, { type: K }>;
type Pending = { accept: (event: ServerEvent) => void; reject: (error: Error) => void };
export interface LiveChannel {
  readonly bufferedAmount: number;
  send: (data: ClientEvent | Blob) => void;
  waitFor: <K extends Kind>(type: K) => Promise<Message<K>>;
  onClose: (callback: (message: string) => void) => void;
  close: () => void;
}

export async function connectLive(
  sessionId: string,
  token: string,
  onEvent?: (event: ServerEvent) => void,
): Promise<LiveChannel> {
  const url = new URL(`/api/sessions/${sessionId}/live`, location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  const pending = new Set<Pending>();
  let closeHandler: ((message: string) => void) | undefined;
  let lastError = '连接已中断，请重新连接';
  const channel: LiveChannel = {
    get bufferedAmount() {
      return socket.bufferedAmount;
    },
    send(data) {
      if (socket.readyState !== WebSocket.OPEN) throw new Error(lastError);
      socket.send(data instanceof Blob ? data : JSON.stringify(data));
    },
    waitFor<K extends Kind>(type: K) {
      return new Promise<Message<K>>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pending.delete(waiter);
          reject(new Error('服务器响应超时，请重试'));
          socket.close();
        }, 10000);
        const waiter: Pending = {
          accept(event) {
            if (event.type === type) {
              window.clearTimeout(timer);
              pending.delete(waiter);
              resolve(event as Message<K>);
            }
          },
          reject(error) {
            window.clearTimeout(timer);
            pending.delete(waiter);
            reject(error);
          },
        };
        pending.add(waiter);
      });
    },
    onClose(callback) {
      closeHandler = callback;
    },
    close() {
      socket.close();
    },
  };
  socket.onmessage = ({ data }) => {
    const event = JSON.parse(data as string) as ServerEvent;
    if (event.type === 'error') {
      lastError = event.message;
      for (const waiter of pending) waiter.reject(new Error(lastError));
    }
    for (const waiter of pending) waiter.accept(event);
    onEvent?.(event);
  };
  socket.onclose = () => {
    for (const waiter of pending) waiter.reject(new Error(lastError));
    closeHandler?.(lastError);
  };
  socket.onerror = () => {
    lastError = '无法连接服务，请检查网络后重试';
  };
  const authenticated = channel.waitFor('auth.ok');
  socket.onopen = () => {
    channel.send({ type: 'auth', token });
  };
  await authenticated;
  return channel;
}
