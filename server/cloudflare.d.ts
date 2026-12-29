// The few Cloudflare types the worker uses, to avoid a dependency.
declare module 'cloudflare:workers' {
  export class DurableObject<E = unknown> {
    constructor(ctx: DurableObjectState, env: E);
    protected ctx: DurableObjectState;
    protected env: E;
  }
}
interface DurableObjectState {
  storage: {
    sql: { exec(sql: string, ...params: (string | number)[]): { toArray(): Record<string, unknown>[] } };
    setAlarm(time: number): Promise<void>;
  };
  acceptWebSocket(ws: ServerSocket): void;
  getWebSockets(): ServerSocket[];
  setWebSocketAutoResponse(pair: WebSocketRequestResponsePair): void;
}
interface ServerSocket extends WebSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
declare class WebSocketRequestResponsePair { constructor(request: string, response: string) }
declare class WebSocketPair { 0: WebSocket; 1: ServerSocket }
interface ResponseInit { webSocket?: WebSocket }
