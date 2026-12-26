type Handler<P> = (request: Request, context: { params: Promise<P> }) => Promise<Response>;

export interface CallOptions<P> {
  method?: string;
  path?: string;
  body?: unknown;
  token?: string;
  cookie?: string;
  origin?: string | null;
  params?: P;
}

export interface CallResult<T> {
  status: number;
  body: T;
  headers: Headers;
}

export const BASE_URL = "http://localhost:3000";

export async function call<T = Record<string, unknown>, P = Record<string, never>>(handler: Handler<P>, options: CallOptions<P> = {}): Promise<CallResult<T>> {
  const method = options.method ?? (options.body === undefined ? "GET" : "POST");
  const headers = new Headers({ "content-type": "application/json" });
  if (options.token) headers.set("authorization", `Bearer ${options.token}`);
  if (options.cookie) headers.set("cookie", options.cookie);
  const origin = options.origin === undefined ? BASE_URL : options.origin;
  if (origin) headers.set("origin", origin);
  const request = new Request(`${BASE_URL}${options.path ?? "/"}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const response = await handler(request, { params: Promise.resolve((options.params ?? {}) as P) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : {}) as T, headers: response.headers };
}

export interface ErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}
