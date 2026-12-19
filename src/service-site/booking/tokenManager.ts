/* eslint-disable @typescript-eslint/no-explicit-any -- backend error payloads are validated at runtime. */
export const PROACTIVE_REFRESH_BUFFER_SECONDS = 30;
export const BOOKING_CONNECTION_ERROR_MESSAGE = "Couldn't connect, please try again.";
export const BOOKING_CONFIG_ERROR_MESSAGE =
  'Booking is temporarily unavailable due to a configuration issue. Please contact support.';
export const BOOKING_SESSION_NOT_BOUND_MESSAGE =
  'Please verify your details to continue with this booking.';
export const BOOKING_USER_MISMATCH_MESSAGE =
  "This booking couldn't be completed, please start again.";
export const BOOKING_SLOT_TAKEN_MESSAGE =
  'That time slot is no longer available. Please pick another available time.';
export const BOOKING_AVAILABILITY_UNAVAILABLE_MESSAGE =
  "We couldn't confirm slot availability right now. Please try again in a moment.";

export type BookingConfigErrorCode = 'INVALID_APP_KEY' | 'NOT_CONFIGURED';

export class BookingConfigError extends Error {
  readonly status: number;
  readonly errorCode: BookingConfigErrorCode;

  constructor(
    errorCode: BookingConfigErrorCode,
    status: number,
    message = BOOKING_CONFIG_ERROR_MESSAGE
  ) {
    super(message);
    this.name = 'BookingConfigError';
    this.status = status;
    this.errorCode = errorCode;
  }
}

export class BookingAuthConnectionError extends Error {
  readonly status?: number;

  constructor(message = BOOKING_CONNECTION_ERROR_MESSAGE, status?: number) {
    super(message);
    this.name = 'BookingAuthConnectionError';
    this.status = status;
  }
}

export const BAD_SELECTION_ERROR_CODES = new Set([
  'SERVICE_REQUIRED',
  'INVALID_SELECTION',
  'SERVICE_UNAVAILABLE',
  'SERVICE_NOT_AT_BRANCH',
  'RESOURCE_UNAVAILABLE',
  'RESOURCE_NOT_AT_BRANCH',
  'RESOURCE_NOT_FOR_SERVICE',
  'SLOT_REQUIRED',
  'INVALID_PATIENT',
]);

export type BookingWriteErrorAction =
  | 'sign_in'
  | 'restart_service'
  | 'price_mismatch'
  | 'pick_another_slot'
  | 'retry_later'
  | 'show_message';

export interface BookingWriteErrorInfo {
  status: number;
  errorCode: string;
  action: BookingWriteErrorAction;
  message: string;
}

export class BookingWriteError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly action: BookingWriteErrorAction;

  constructor(info: BookingWriteErrorInfo) {
    super(info.message);
    this.name = 'BookingWriteError';
    this.status = info.status;
    this.errorCode = info.errorCode;
    this.action = info.action;
  }
}

/**
 * Branch write-route error handling on JSON `error_code` first, falling back
 * to HTTP status only when `error_code` is absent.
 */
export function classifyBookingWriteError(
  status: number,
  body: Record<string, any> | null | undefined
): BookingWriteErrorInfo {
  const errorCode = String(body?.error_code || '')
    .trim()
    .toUpperCase();
  const serverMsg =
    typeof body?.message === 'string' && body.message.trim() ? body.message.trim() : '';

  if (errorCode === 'SESSION_NOT_BOUND') {
    return {
      status,
      errorCode,
      action: 'sign_in',
      message: serverMsg || BOOKING_SESSION_NOT_BOUND_MESSAGE,
    };
  }

  if (errorCode === 'SESSION_USER_MISMATCH' || status === 403) {
    return {
      status,
      errorCode: errorCode || 'FORBIDDEN',
      action: 'restart_service',
      message: BOOKING_USER_MISMATCH_MESSAGE,
    };
  }

  if (errorCode === 'PRICE_MISMATCH') {
    return {
      status,
      errorCode,
      action: 'price_mismatch',
      message:
        serverMsg ||
        'The consultation fee has changed. Please review the updated price and confirm again.',
    };
  }

  if (errorCode === 'SLOT_NOT_AVAILABLE' || status === 409) {
    return {
      status,
      errorCode: errorCode || 'SLOT_NOT_AVAILABLE',
      action: 'pick_another_slot',
      message: serverMsg || BOOKING_SLOT_TAKEN_MESSAGE,
    };
  }

  if (errorCode === 'AVAILABILITY_UNAVAILABLE' || status === 503) {
    return {
      status,
      errorCode: errorCode || 'AVAILABILITY_UNAVAILABLE',
      action: 'retry_later',
      message: serverMsg || BOOKING_AVAILABILITY_UNAVAILABLE_MESSAGE,
    };
  }

  if (BAD_SELECTION_ERROR_CODES.has(errorCode)) {
    return {
      status,
      errorCode,
      action: 'show_message',
      message: serverMsg || `Booking selection error (${errorCode}). Please review your choices.`,
    };
  }

  return {
    status,
    errorCode,
    action: 'show_message',
    message: serverMsg || `Booking failed (${status})`,
  };
}

export interface BookingSession {
  token: string;
  sessionId: string | null;
  refreshAt: number;
}

export interface TokenManagerDeps {
  baseUrl?: string;
  appKey?: string;
  appName?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  refreshBufferSeconds?: number;
}

export interface TokenManager {
  fetchNewToken: () => Promise<BookingSession>;
  ensureSession: () => Promise<BookingSession>;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  getSessionId: () => string | null;
  clearToken: () => void;
  getCachedState: () => { hasToken: boolean; sessionId: string | null; refreshAt: number };
}

export function parseExpiresInSeconds(expiresIn: unknown): number {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0) {
    return expiresIn;
  }
  return 900;
}

const DEV_API_BASE_URL = 'https://healthcationdevapi.aiwodev.dpdns.org';
const PROD_API_BASE_URL = 'https://healthcationapi.aiwohealth.com';
const DEV_BOOKING_APP_KEY = '6f77224d2d44b90c628fbdb04645732b158416ff10bface9562684ced518c898';
const PROD_BOOKING_APP_KEY = 'e9bb92ea506266c9d323c0deeef376b406b38c09eabb35d093fa203ea043da83';

function isProductionEnv(): boolean {
  return typeof import.meta !== 'undefined' && Boolean(import.meta.env?.PROD);
}

// Use literal `import.meta.env.VITE_*` accesses so Vite statically inlines them.
function defaultBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  const fallback = isProductionEnv() ? PROD_API_BASE_URL : DEV_API_BASE_URL;
  return (raw || fallback).trim().replace(/\/+$/, '');
}

function defaultAppKey(): string {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_BOOKING_APP_KEY
      : '';
  const fallback = isProductionEnv() ? PROD_BOOKING_APP_KEY : DEV_BOOKING_APP_KEY;
  return (raw || fallback).trim();
}

function resolveUrl(baseUrl: string, url: string): string {
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = url.startsWith('/') ? url : `/${url}`;
  return `${normalizedBase}${normalizedPath}`;
}

function buildHeaders(
  baseHeaders: HeadersInit | undefined,
  token: string,
  appName: string,
  body: BodyInit | null | undefined
): Headers {
  const headers = new Headers(baseHeaders);
  if (!headers.has('x-application-name')) {
    headers.set('x-application-name', appName);
  }
  if (
    !headers.has('Content-Type') &&
    !(typeof FormData !== 'undefined' && body instanceof FormData)
  ) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${token}`);
  return headers;
}

export function createTokenManager(deps: TokenManagerDeps = {}): TokenManager {
  const baseUrl = (deps.baseUrl ?? defaultBaseUrl()).replace(/\/+$/, '');
  const appKey = deps.appKey ?? defaultAppKey();
  const appName = deps.appName ?? 'healthportal';
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const now = deps.now ?? (() => Date.now());
  const refreshBufferSeconds = deps.refreshBufferSeconds ?? PROACTIVE_REFRESH_BUFFER_SECONDS;

  // Module-scoped in-memory cache ONLY (never localStorage or sessionStorage).
  let cachedToken: string | null = null;
  let cachedSessionId: string | null = null;
  let cachedRefreshAt = 0;
  let inflightSessionPromise: Promise<BookingSession> | null = null;

  function clearToken(): void {
    cachedToken = null;
    cachedSessionId = null;
    cachedRefreshAt = 0;
  }

  function hasValidToken(): boolean {
    return Boolean(cachedToken) && now() < cachedRefreshAt;
  }

  async function fetchNewToken(): Promise<BookingSession> {
    if (inflightSessionPromise) return inflightSessionPromise;

    inflightSessionPromise = (async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-application-name': appName,
        };
        if (appKey) {
          headers['X-App-Key'] = appKey;
        }

        // Direct fetchImpl — /api/auth/token must NEVER be retried on 401 or 503.
        const res = await fetchImpl(`${baseUrl}/api/auth/token`, {
          method: 'POST',
          headers,
        });

        const payload = await res.json().catch(() => ({}));
        const errorCode = String(payload?.error_code || '')
          .trim()
          .toUpperCase();

        if (res.status === 401 || errorCode === 'INVALID_APP_KEY') {
          clearToken();
          throw new BookingConfigError(
            'INVALID_APP_KEY',
            401,
            'Booking configuration error: invalid app key for this environment.'
          );
        }

        if (res.status === 503 || errorCode === 'NOT_CONFIGURED') {
          clearToken();
          throw new BookingConfigError(
            'NOT_CONFIGURED',
            503,
            'Booking service is not configured for this environment yet.'
          );
        }

        if (!res.ok) {
          clearToken();
          throw new BookingAuthConnectionError(BOOKING_CONNECTION_ERROR_MESSAGE, res.status);
        }

        const token =
          (typeof payload?.token === 'string' && payload.token.trim()) ||
          (typeof payload?.data?.token === 'string' && payload.data.token.trim()) ||
          '';

        if (!token) {
          clearToken();
          throw new BookingAuthConnectionError(BOOKING_CONNECTION_ERROR_MESSAGE, res.status);
        }

        const rawExpiresIn = payload?.expires_in ?? payload?.data?.expires_in;
        const expiresInSeconds = parseExpiresInSeconds(rawExpiresIn);
        const refreshAt = now() + Math.max(0, (expiresInSeconds - refreshBufferSeconds) * 1000);

        const sessionId =
          (typeof payload?.session_id === 'string' && payload.session_id.trim()) ||
          (typeof payload?.data?.session_id === 'string' && payload.data.session_id.trim()) ||
          null;

        cachedToken = token;
        cachedSessionId = sessionId;
        cachedRefreshAt = refreshAt;

        return { token, sessionId, refreshAt };
      } catch (err) {
        clearToken();
        if (err instanceof BookingConfigError || err instanceof BookingAuthConnectionError) {
          throw err;
        }
        throw new BookingAuthConnectionError(BOOKING_CONNECTION_ERROR_MESSAGE);
      } finally {
        inflightSessionPromise = null;
      }
    })();

    return inflightSessionPromise;
  }

  async function ensureSession(): Promise<BookingSession> {
    if (hasValidToken() && cachedToken) {
      return { token: cachedToken, sessionId: cachedSessionId, refreshAt: cachedRefreshAt };
    }
    clearToken();
    return fetchNewToken();
  }

  async function apiFetch(url: string, options: RequestInit = {}): Promise<Response> {
    const targetUrl = resolveUrl(baseUrl, url);
    const session = await ensureSession();

    const firstRes = await fetchImpl(targetUrl, {
      ...options,
      headers: buildHeaders(options.headers, session.token, appName, options.body),
    });

    // Only 401 on protected routes means token expiry/invalidity.
    // 400 / 403 / 409 / 503 are payload/business responses — never retry.
    if (firstRes.status !== 401) {
      return firstRes;
    }

    clearToken();
    const freshSession = await fetchNewToken();

    const retryRes = await fetchImpl(targetUrl, {
      ...options,
      headers: buildHeaders(options.headers, freshSession.token, appName, options.body),
    });

    if (retryRes.status === 401) {
      clearToken();
      throw new BookingAuthConnectionError(BOOKING_CONNECTION_ERROR_MESSAGE, 401);
    }

    return retryRes;
  }

  return {
    fetchNewToken,
    ensureSession,
    apiFetch,
    getSessionId: () => cachedSessionId,
    clearToken,
    getCachedState: () => ({
      hasToken: Boolean(cachedToken),
      sessionId: cachedSessionId,
      refreshAt: cachedRefreshAt,
    }),
  };
}

const defaultManager = createTokenManager();

export const fetchNewToken = (): Promise<BookingSession> => defaultManager.fetchNewToken();
export const ensureBookingSession = (): Promise<BookingSession> => defaultManager.ensureSession();
export const apiFetch = (url: string, options?: RequestInit): Promise<Response> =>
  defaultManager.apiFetch(url, options);
export const getBookingSessionId = (): string | null => defaultManager.getSessionId();
export const clearBookingToken = (): void => defaultManager.clearToken();
