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
