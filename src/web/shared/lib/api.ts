/**
 * API client. Same-origin, cookie session; every request carries the CSRF header the server expects.
 */
export class ApiError extends Error {
  constructor(message: string, public status: number, public type?: string) { super(message); }
}

type Body = Record<string, unknown> | unknown[] | FormData | undefined;

async function request<T>(method: string, path: string, body?: Body): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(path.startsWith('/api') ? path : `/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'x-vm-request': '1', ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? (isForm ? (body as FormData) : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/api/auth/')) window.dispatchEvent(new CustomEvent('vm:unauthorized'));
    throw new ApiError(data?.message || `Request failed (${res.status})`, res.status, data?.error);
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: Body) => request<T>('POST', path, body ?? {}),
  put: <T = any>(path: string, body?: Body) => request<T>('PUT', path, body ?? {}),
  patch: <T = any>(path: string, body?: Body) => request<T>('PATCH', path, body ?? {}),
  del: <T = any>(path: string) => request<T>('DELETE', path),
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
