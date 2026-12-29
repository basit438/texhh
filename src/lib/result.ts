/**
 * Discriminated `Result<T, E>` utilities for expected, recoverable failures
 * (validation, parsing, network & API responses).
 *
 * Exceptions are reserved for bugs and unrecoverable render-phase errors
 * handled by React Error Boundaries.
 */

export type Result<T, E = Error> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });

export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

export const map = <T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => U,
): Result<U, E> => (result.ok ? ok(fn(result.value)) : result);

export const mapError = <T, E, F>(
  result: Result<T, E>,
  fn: (error: E) => F,
): Result<T, F> => (result.ok ? result : err(fn(result.error)));

export const flatMap = <T, U, E, F>(
  result: Result<T, E>,
  fn: (value: T) => Result<U, F>,
): Result<U, E | F> => (result.ok ? fn(result.value) : result);

export const match = <T, E, U>(
  result: Result<T, E>,
  handlers: {
    readonly ok: (value: T) => U;
    readonly err: (error: E) => U;
  },
): U => (result.ok ? handlers.ok(result.value) : handlers.err(result.error));

export const tryCatch = <T, E>(
  fn: () => T,
  onError: (error: unknown) => E,
): Result<T, E> => {
  try {
    return ok(fn());
  } catch (error) {
    return err(onError(error));
  }
};

export const tryCatchAsync = async <T, E>(
  fn: () => Promise<T>,
  onError: (error: unknown) => E,
): Promise<Result<T, E>> => {
  try {
    return ok(await fn());
  } catch (error) {
    return err(onError(error));
  }
};

/** Fail-fast combination of Results. */
export const combine = <T, E>(results: readonly Result<T, E>[]): Result<T[], E> => {
  const values: T[] = [];
  for (const result of results) {
    if (!result.ok) return result;
    values.push(result.value);
  }
  return ok(values);
};

/** Collect-all combination, ideal for form validation so every invalid field is reported at once. */
export const combineWithAllErrors = <T, E>(
  results: readonly Result<T, E>[],
): Result<T[], E[]> => {
  const values: T[] = [];
  const errors: E[] = [];
  for (const result of results) {
    if (result.ok) values.push(result.value);
    else errors.push(result.error);
  }
  return errors.length > 0 ? err(errors) : ok(values);
};

/** Discriminated error union for all client-side API requests. */
export type ApiError =
  | { readonly code: 'NETWORK_ERROR'; readonly message: string }
  | { readonly code: 'TIMEOUT_ERROR'; readonly message: string }
  | { readonly code: 'ABORTED'; readonly message: string }
  | { readonly code: 'PARSE_ERROR'; readonly message: string; readonly status?: number }
  | { readonly code: 'VALIDATION_ERROR'; readonly message: string; readonly status: number }
  | { readonly code: 'UNAUTHORIZED'; readonly message: string; readonly status: 401 }
  | { readonly code: 'EMAIL_NOT_VERIFIED'; readonly message: string; readonly email?: string; readonly status: number }
  | { readonly code: 'FORBIDDEN'; readonly message: string; readonly status: 403 }
  | { readonly code: 'NOT_FOUND'; readonly message: string; readonly status: 404 }
  | { readonly code: 'CONFLICT'; readonly message: string; readonly status: 409 }
  | { readonly code: 'TOKEN_EXPIRED'; readonly message: string; readonly email?: string; readonly status: number }
  | { readonly code: 'INVALID_TOKEN'; readonly message: string; readonly status: number }
  | { readonly code: 'RATE_LIMITED'; readonly message: string; readonly retryAfter?: number; readonly status: 429 }
  | { readonly code: 'EMAIL_SEND_FAILED'; readonly message: string; readonly status: number }
  | { readonly code: 'SERVER_ERROR'; readonly message: string; readonly status: number };

export function formatRetryAfter(seconds?: number): string {
  if (!seconds || seconds <= 0) return 'a moment';
  if (seconds < 60) return `${Math.ceil(seconds)} seconds`;
  const mins = Math.ceil(seconds / 60);
  return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
}
