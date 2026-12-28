import { apiErrorMessage } from '@taskflow/schemas';

export const NETWORK_ERROR_MESSAGE =
  'Cannot reach the server. Please check your connection and try again.';

interface ZodIssueLike {
  path: PropertyKey[];
  message: string;
}

export class RequestValidationError extends Error {
  readonly field: string | null;

  constructor(message: string, field: string | null, cause: unknown) {
    super(message, { cause });
    this.name = 'RequestValidationError';
    this.field = field;
  }
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    body: unknown,
    message?: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message ?? (status === 0 ? NETWORK_ERROR_MESSAGE : `HTTP ${status}`));
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function parseRequest<T>(schema: { parse(value: unknown): T }, value: unknown): T {
  try {
    return schema.parse(value);
  } catch (err) {
    const issues = (err as { issues?: ZodIssueLike[] }).issues ?? [];
    const first = issues[0];
    const field = first?.path[0];
    throw new RequestValidationError(
      first?.message?.trim() || 'Please check the form and try again.',
      field === undefined ? null : String(field),
      err,
    );
  }
}

export function parseResponse<T>(
  schema: { parse(value: unknown): T },
  value: unknown,
  endpoint: string,
): T {
  try {
    return schema.parse(value);
  } catch (err) {
    const issues = (err as { issues?: ZodIssueLike[] }).issues ?? [];
    const detail = issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid response from ${endpoint} (${detail || 'validation failed'})`, {
      cause: err,
    });
  }
}

export function extractApiError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 0) return NETWORK_ERROR_MESSAGE;
    const detail = apiErrorMessage(err.body);
    if (err.status === 429 && err.retryAfterSeconds !== null) {
      const waitHint = `Please wait ${err.retryAfterSeconds} ${err.retryAfterSeconds === 1 ? 'second' : 'seconds'} and try again.`;
      if (detail) {
        return /wait|second|retry/i.test(detail) ? detail : `${detail} ${waitHint}`;
      }
      return `Too many requests. ${waitHint}`;
    }
    if (detail) return detail;
  }
  if (err instanceof RequestValidationError) {
    return err.message;
  }
  return fallback;
}
