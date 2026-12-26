/**
 * Every failure a user or agent can act on has a stable code. The CLI maps codes
 * to exit statuses and prints them in `--json` mode; the MCP server returns them
 * unchanged. Add codes, never repurpose them.
 */
export const EXIT = {
  E_USAGE: 2,
  E_SCHEMA: 3,
  E_NOT_FOUND: 4,
  E_PATH_SCOPE: 5,
  E_EXISTS: 6,
  E_INPUT: 7,
  E_LIMIT: 8,
  E_INTEGRITY: 9,
  E_NETWORK: 10,
  E_UNSUPPORTED: 11,
  E_MISSING_OPTIONAL: 12,
  E_VALIDATION: 13,
  E_TIMEOUT: 124,
  E_CANCELLED: 130,
  E_INTERNAL: 1,
} as const;

export type ErrorCode = keyof typeof EXIT;

export class BezelError extends Error {
  readonly code: ErrorCode;
  readonly hint: string | undefined;
  readonly details: unknown;

  constructor(code: ErrorCode, message: string, options: { hint?: string; details?: unknown; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'BezelError';
    this.code = code;
    this.hint = options.hint;
    this.details = options.details;
  }

  get exitCode(): number {
    return EXIT[this.code];
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      ...(this.hint ? { hint: this.hint } : {}),
      ...(this.details !== undefined ? { details: this.details } : {}),
    };
  }
}
