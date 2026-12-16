/**
 * Structured API errors. Every failure returns:
 *
 *   { "error": { "type", "code", "message", "fix", "param"?, "errors"?, "doc_url", "request_id" } }
 *
 * `message` says what went wrong for this request; `fix` says what to change. Codes are stable:
 * clients may branch on `code`, never on `message`. Stack traces and internal details are never sent.
 */

export type ErrorType =
  | 'invalid_request_error'
  | 'authentication_error'
  | 'permission_error'
  | 'idempotency_error'
  | 'rate_limit_error'
  | 'api_error';

interface CodeInfo {
  type: ErrorType;
  status: number;
  /** One-line description for the docs. */
  summary: string;
  /** Default advice; a thrown error may give a more specific one. */
  fix: string;
}

export const ERROR_CODES = {
  authentication_required: {
    type: 'authentication_error', status: 401, summary: 'No API key was sent.',
    fix: 'Send your key in the Authorization header: "Authorization: Bearer pl_live_…". Create keys in Settings › API keys.',
  },
  api_key_invalid: {
    type: 'authentication_error', status: 401, summary: 'The API key is not recognised.',
    fix: 'Check that the whole key was copied. Keys are shown only once; if it is lost, create a new one in Settings › API keys.',
  },
  api_key_revoked: {
    type: 'authentication_error', status: 401, summary: 'The API key was revoked.',
    fix: 'Create a new key in Settings › API keys and update your integration.',
  },
  permission_denied: {
    type: 'permission_error', status: 403, summary: 'The key is read-only and the request changes data.',
    fix: 'Use a key with read and write access for uploads and changes.',
  },
  route_not_found: {
    type: 'invalid_request_error', status: 404, summary: 'No endpoint matches the method and path.',
    fix: 'Check the method and path against the API reference at /docs/api-reference.',
  },
  resource_missing: {
    type: 'invalid_request_error', status: 404, summary: 'The requested object does not exist in this workspace.',
    fix: 'Check the identifier. SKUs are matched without regard to capitalisation; URL-encode SKUs that contain "/" or spaces.',
  },
  parameter_invalid: {
    type: 'invalid_request_error', status: 400, summary: 'A parameter has the wrong type or an invalid value.',
    fix: 'Correct the parameter named in "param" (and every entry in "errors"), then retry.',
  },
  parameter_unknown: {
    type: 'invalid_request_error', status: 400, summary: 'The request contains a parameter this endpoint does not accept.',
    fix: 'Remove the parameter or check its spelling. Unknown parameters are rejected so typos never pass silently.',
  },
  body_invalid_json: {
    type: 'invalid_request_error', status: 400, summary: 'The request body is not valid JSON.',
    fix: 'Send a JSON body with "Content-Type: application/json". Check for trailing commas and unquoted keys.',
  },
  body_too_large: {
    type: 'invalid_request_error', status: 413, summary: 'The request body is larger than 3 MB.',
    fix: 'Split the upload into several requests. JSON uploads take up to 5,000 SKUs each.',
  },
  unsupported_media_type: {
    type: 'invalid_request_error', status: 415, summary: 'The Content-Type is not accepted by this endpoint.',
    fix: 'Use "application/json", or "text/csv" for the CSV import endpoint.',
  },
  version_unknown: {
    type: 'invalid_request_error', status: 400, summary: 'The Passline-Version header names a version that does not exist.',
    fix: 'Omit the header to use your key’s pinned version, or send one of the versions listed in the API changelog.',
  },
  cursor_invalid: {
    type: 'invalid_request_error', status: 400, summary: 'The pagination cursor is malformed or belongs to another list.',
    fix: 'Pass back the "next_cursor" value from the previous page of the same endpoint unchanged.',
  },
  cursor_expired: {
    type: 'invalid_request_error', status: 400, summary: 'The data behind this computed list changed while you were paging.',
    fix: 'Start again from the first page (omit "cursor").',
  },
  import_invalid: {
    type: 'invalid_request_error', status: 422, summary: 'One or more uploaded rows are invalid. Nothing was saved.',
    fix: 'Correct every row listed in "errors" and send the whole upload again.',
  },
  idempotency_key_invalid: {
    type: 'idempotency_error', status: 400, summary: 'The Idempotency-Key header is malformed.',
    fix: 'Send 8 to 255 printable ASCII characters, such as a UUID generated once per logical operation.',
  },
  idempotency_key_reused: {
    type: 'idempotency_error', status: 422, summary: 'The Idempotency-Key was already used with a different request.',
    fix: 'Generate a new key for each distinct operation. Reuse a key only to retry exactly the same request.',
  },
  rate_limited: {
    type: 'rate_limit_error', status: 429, summary: 'Too many requests in the current window.',
    fix: 'Wait for the number of seconds in the Retry-After header, then retry. Spread requests out or batch uploads.',
  },
  request_timeout: {
    type: 'api_error', status: 503, summary: 'The request took longer than the time limit.',
    fix: 'Retry with a smaller page size or upload. Retrying a POST with the same Idempotency-Key is always safe.',
  },
  internal_error: {
    type: 'api_error', status: 500, summary: 'Something went wrong on Passline’s side.',
    fix: 'Retry after a short wait; with an Idempotency-Key the retry is safe. If it persists, contact support with the request_id.',
  },
} satisfies Record<string, CodeInfo>;

export type ErrorCode = keyof typeof ERROR_CODES;

export interface FieldError {
  param: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    public code: ErrorCode,
    message?: string,
    public extra: { param?: string; fix?: string; errors?: FieldError[]; headers?: Record<string, string> } = {},
  ) {
    super(message ?? ERROR_CODES[code].summary);
  }
  get status() {
    return ERROR_CODES[this.code].status;
  }
}

export function errorPayload(e: ApiError, requestId: string, origin: string) {
  const info = ERROR_CODES[e.code];
  return {
    error: {
      type: info.type,
      code: e.code,
      message: e.message,
      fix: e.extra.fix ?? info.fix,
      ...(e.extra.param ? { param: e.extra.param } : {}),
      ...(e.extra.errors?.length ? { errors: e.extra.errors } : {}),
      doc_url: `${origin}/docs/api#error-${e.code.replace(/_/g, '-')}`,
      request_id: requestId,
    },
  };
}
