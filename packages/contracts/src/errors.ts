export const ERROR_CODES = [
  'AUTH_REQUIRED', 'PERMISSION_DENIED', 'APPROVAL_REQUIRED', 'INVALID_CONFIGURATION',
  'PROVIDER_DISCONNECTED', 'PROVIDER_UNAVAILABLE', 'CAPABILITY_UNSUPPORTED', 'CREDENTIAL_EXPIRED',
  'QUOTA_EXCEEDED', 'QUOTA_UNKNOWN', 'BUDGET_EXCEEDED', 'BILLING_STATE_UNKNOWN', 'REGION_UNAVAILABLE',
  'RESOURCE_NOT_FOUND', 'RESOURCE_CONFLICT', 'RATE_LIMITED', 'DEPLOYMENT_FAILED', 'VALIDATION_FAILED',
  'OPERATION_IN_PROGRESS', 'OPERATION_CANCELLED', 'USER_ACTION_REQUIRED', 'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorBody {
  code: ErrorCode;
  message: string;
  provider?: string;
  retryable: boolean;
  details: Record<string, unknown>;
}

/** The only error that may reach a client. Never put a raw answer from a provider into it. */
export class SkyrigError extends Error {
  readonly code: ErrorCode;
  readonly provider: string | undefined;
  readonly retryable: boolean;
  readonly details: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    options: { provider?: string; retryable?: boolean; details?: Record<string, unknown>; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'SkyrigError';
    this.code = code;
    this.provider = options.provider;
    this.retryable = options.retryable ?? false;
    this.details = options.details ?? {};
  }

  toBody(): ErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.provider === undefined ? {} : { provider: this.provider }),
      retryable: this.retryable,
      details: this.details,
    };
  }
}

export interface Meta { requestId: string; nextCursor?: string }
export type Envelope<T> =
  | { success: true; data: T; meta: Meta }
  | { success: false; error: ErrorBody; meta: Meta };
