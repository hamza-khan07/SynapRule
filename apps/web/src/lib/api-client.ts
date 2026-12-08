import type { AuthUserDto, LoginRequest, LoginResponse } from '@synaprule/shared';

export type NavigationMenuKey =
  | 'agent-home'
  | 'task-check'
  | 'ask-policy'
  | 'policy-packs'
  | 'rules-studio'
  | 'users-roles'
  | 'ai-governance'
  | 'reviewer-queue'
  | 'analytics'
  | 'audit-console'
  | 'tenants'
  | 'developer-portal';

export interface MeResponse {
  user: AuthUserDto;
  allowedMenus: NavigationMenuKey[];
}

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
    requestId?: string;
    details?: unknown;
  };
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: unknown;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    details?: unknown;
  }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
    this.details = options.details;
  }
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  const base = configured && configured.length > 0 ? configured : 'http://localhost:4000';
  return base.replace(/\/+$/, '').replace(/\/api\/v1$/, '');
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  let code = 'API_ERROR';
  let message = `Request failed with status ${response.status}`;
  let requestId: string | undefined;
  let details: unknown;

  try {
    const json = (await response.json()) as ApiErrorPayload;
    if (json.error) {
      if (typeof json.error.code === 'string' && json.error.code.length > 0) {
        code = json.error.code;
      }
      if (typeof json.error.message === 'string' && json.error.message.length > 0) {
        message = json.error.message;
      }
      if (typeof json.error.requestId === 'string') {
        requestId = json.error.requestId;
      }
      details = json.error.details;
    }
  } catch {
    // non-JSON response fallback
  }

  return new ApiClientError({
    status: response.status,
    code,
    message,
    requestId,
    details,
  });
}

export async function apiRequest<TResponse>(
  path: string,
  init: RequestInit = {},
): Promise<TResponse> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;
  const headers = new Headers(init.headers);

  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch (err) {
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message:
        err instanceof Error
          ? `Unable to reach SynapRule API (${err.message})`
          : 'Unable to reach SynapRule API',
    });
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  if (response.status === 204) {
    return undefined as TResponse;
  }

  return (await response.json()) as TResponse;
}

/**
 * Multipart upload via XMLHttpRequest so callers can render real byte-level upload progress
 * (`fetch` does not expose request upload progress in browsers).
 */
export function apiUpload<TResponse>(
  path: string,
  formData: FormData,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<TResponse> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${getApiBaseUrl()}${normalizedPath}`;

  return new Promise<TResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    xhr.responseType = 'text';

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total);
    };

    xhr.onload = () => {
      let json: unknown = undefined;
      try {
        json = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
      } catch {
        json = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(json as TResponse);
        return;
      }
      const payload = (json ?? {}) as ApiErrorPayload;
      reject(
        new ApiClientError({
          status: xhr.status,
          code: payload.error?.code ?? 'API_ERROR',
          message: payload.error?.message ?? `Upload failed with status ${xhr.status}`,
          requestId: payload.error?.requestId,
          details: payload.error?.details,
        }),
      );
    };

    xhr.onerror = () =>
      reject(
        new ApiClientError({
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'Unable to reach SynapRule API',
        }),
      );
    xhr.onabort = () =>
      reject(new ApiClientError({ status: 0, code: 'ABORTED', message: 'Upload cancelled' }));

    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(formData);
  });
}

/** Human-readable message for any error thrown by the API layer. */
export function describeApiError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 0) return 'The SynapRule API could not be reached. Check that it is running.';
    if (error.status === 403) return 'Your role does not have access to this resource.';
    const details = error.details as { issues?: Array<{ message?: string; path?: unknown }> } | undefined;
    const firstIssue = details?.issues?.find((issue) => typeof issue.message === 'string');
    if (firstIssue?.message) return `${error.message}: ${firstIssue.message}`;
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export const apiClient = {
  get: <TResponse>(path: string, init?: RequestInit) =>
    apiRequest<TResponse>(path, { ...init, method: 'GET' }),

  post: <TResponse, TBody = unknown>(path: string, body?: TBody, init?: RequestInit) =>
    apiRequest<TResponse>(path, {
      ...init,
      method: 'POST',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    }),

  patch: <TResponse, TBody = unknown>(path: string, body?: TBody, init?: RequestInit) =>
    apiRequest<TResponse>(path, {
      ...init,
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  put: <TResponse, TBody = unknown>(path: string, body?: TBody, init?: RequestInit) =>
    apiRequest<TResponse>(path, {
      ...init,
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),

  delete: <TResponse>(path: string, init?: RequestInit) =>
    apiRequest<TResponse>(path, { ...init, method: 'DELETE' }),

  auth: {
    login: (payload: LoginRequest) =>
      apiRequest<LoginResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    logout: () =>
      apiRequest<{ ok: boolean }>('/api/v1/auth/logout', {
        method: 'POST',
      }),

    me: () =>
      apiRequest<MeResponse>('/api/v1/me', {
        method: 'GET',
      }),
  },
};
