import { z } from 'zod'

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true')

const DEV_SECRET = 'dev-only-secret'

const schema = z
  .object({
    NODE_ENV: z.string().default('development'),
    DATABASE_URL: z.string().min(1),
    /** Владелец базы для миграций. Без него миграции идут под DATABASE_URL, в production это запрещено. */
    MIGRATION_DATABASE_URL: z.string().min(1).optional(),
    BETTER_AUTH_SECRET: z.string().min(32, 'Нужна случайная строка от 32 символов'),
    APP_URL: z.url().transform((v) => new URL(v).origin),
    SMTP_URL: z.string().min(1),
    MAIL_FROM: z.string().min(1),
    PORT: z.coerce.number().int().default(3000),
    HOST: z.string().default('127.0.0.1'),
    ALLOW_SIMULATED_FAILURES: flag,
    /** Адреса прокси через запятую, IP или CIDR. Только от них принимаем X-Forwarded-For и X-Forwarded-Proto. */
    TRUSTED_PROXIES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV !== 'production') return
    const deny = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (c.ALLOW_SIMULATED_FAILURES) deny('ALLOW_SIMULATED_FAILURES', 'В production должно быть выключено')
    if (!c.APP_URL.startsWith('https:')) deny('APP_URL', 'В production нужен https')
    if (c.BETTER_AUTH_SECRET.includes(DEV_SECRET)) deny('BETTER_AUTH_SECRET', 'Это секрет для разработки')
    if (!c.MIGRATION_DATABASE_URL || c.MIGRATION_DATABASE_URL === c.DATABASE_URL) {
      deny('MIGRATION_DATABASE_URL', 'В production миграции идут под отдельным пользователем базы')
    }
  })

export type Config = z.infer<typeof schema>
export const loadConfig = (env: Record<string, string | undefined> = process.env): Config => schema.parse(env)
