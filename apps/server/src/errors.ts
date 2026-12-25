import type { ErrorCode } from '@domino/contracts'

const statuses: Partial<Record<ErrorCode, number>> = {
  UNAUTHORIZED: 401,
  INVALID_CREDENTIALS: 401,
  RECOVERY_FAILED: 400,
  PASSWORD_TOO_SHORT: 422,
  PASSWORD_TOO_LONG: 422,
  PASSWORD_TOO_WEAK: 422,
  VALIDATION_FAILED: 422,
  TOPUP_FAILED: 502,
  ROOM_NOT_FOUND: 404,
  ROOM_EXPIRED: 410,
  NOT_FOUND: 404,
  MATCH_NOT_FOUND: 404,
  FORBIDDEN: 403,
  PLUS_REQUIRED: 403,
  BILLING_UNAVAILABLE: 502,
  RATE_LIMITED: 429,
  INTERNAL: 500,
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly fields: Record<string, string> | undefined
  /** Кого касается ошибка, если в операции участвуют двое. */
  readonly userId: string | undefined
  /** Нынешняя цена, если игрок видел другую. */
  readonly price: number | undefined
  constructor(
    code: ErrorCode,
    extra: { fields?: Record<string, string>; userId?: string; price?: number } = {},
  ) {
    super(code)
    this.name = 'AppError'
    this.code = code
    this.fields = extra.fields
    this.userId = extra.userId
    this.price = extra.price
  }
  get status() {
    return statuses[this.code] ?? 409
  }
}

/** Имя нарушенного уникального индекса или null. */
export function uniqueViolation(error: unknown): string | null {
  for (let e = error; e instanceof Error; e = e.cause) {
    if ('code' in e && e.code === '23505') return 'constraint' in e ? String(e.constraint) : ''
  }
  return null
}
