/** Минимальный интерфейс журнала. Руки, базар, секрет раздачи и числа игроков сюда не передаём. */
export type Log = {
  info(data: object, message: string): void
  error(data: object, message: string): void
}

/** Ошибка базы хранит параметры запроса, а в них бывают секреты. В журнал идёт только её причина. */
export function safeError(error: unknown) {
  let cause = error
  while (cause instanceof Error && cause.cause instanceof Error) cause = cause.cause
  if (!(cause instanceof Error)) return { type: 'unknown', message: 'не Error', stack: '' }
  const dbQuery = 'params' in cause
  return {
    type: cause.name,
    code: 'code' in cause ? String(cause.code) : undefined,
    message: dbQuery ? 'ошибка запроса к базе' : cause.message,
    stack: dbQuery ? '' : (cause.stack ?? ''),
  }
}

export const loggerOptions = {
  level: 'info',
  redact: ['req.headers', '*.password', '*.token', '*.otp', '*.secret', '*.dealSecret'],
  serializers: {
    err: safeError,
    // Без строки запроса и без кода комнаты: по нему можно сесть за чужой стол.
    req: (req: { method?: string; url?: string; clientIp?: string }) => ({
      method: req.method,
      url: req.url?.split('?')[0]?.replace(/^(\/(?:api\/rooms|room)\/)[^/]+/, '$1…'),
      ip: req.clientIp,
    }),
  },
}
