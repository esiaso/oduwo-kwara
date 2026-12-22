import { t } from './text';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** Calls the API. Every rule lives there; this only carries the request and the answer. */
export async function api<T = void>(path: string, method: Method = 'GET', body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        'X-Requested-With': 'family-web',
        ...(body !== undefined && !isForm && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(t('No connection. Check your internet and try again.'), 0, {});
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Not from our API, for example a proxy's error page. Handled below.
  }
  if (!response.ok) {
    const details = (data ?? {}) as Record<string, unknown>;
    const message = typeof details.message === 'string' ? details.message : t('Something went wrong. Please try again.');
    throw new ApiError(message, response.status, details);
  }
  return data as T;
}

export function query(values: Record<string, string | number | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}
