import { z } from 'zod'

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true')

const DEV_SECRET = 'dev-only-secret'

/** Neon сначала предлагает адрес с общим пулом соединений. Пул есть у нас самих, а миграциям нужно прямое. */
const direct = (url: string) => url.replace(/-pooler(\.[^/@]*neon\.tech)/, '$1')

/** Пользователь, под которым работает сервер, если его адрес не задан целиком. */
const APP_ROLE = 'domino_app'
const appUrl = (ownerUrl: string, password: string) => {
  const url = new URL(ownerUrl)
  url.username = APP_ROLE
  url.password = encodeURIComponent(password)
  return url.href
}

const schema = z
  .object({
    NODE_ENV: z.string().default('development'),
    DATABASE_URL: z.string().min(1),
    /** Пароль пользователя APP_ROLE. Тогда DATABASE_URL не нужен: адрес берём из MIGRATION_DATABASE_URL. */
    DATABASE_APP_PASSWORD: z.string().min(24).optional(),
    /** Владелец базы для миграций. Без него миграции идут под DATABASE_URL, в production это запрещено. */
    MIGRATION_DATABASE_URL: z.string().min(1).optional(),
    BETTER_AUTH_SECRET: z.string().min(32, 'Нужна случайная строка от 32 символов'),
    APP_URL: z.url().transform((v) => new URL(v).origin),
    /** Почта: ключ Brevo или адрес SMTP. Если задано и то и другое, письма идут через Brevo. */
    BREVO_API_KEY: z.string().min(1).optional(),
    SMTP_URL: z.string().min(1).optional(),
    MAIL_FROM: z.string().min(1),
    PORT: z.coerce.number().int().default(3000),
    HOST: z.string().default('127.0.0.1'),
    ALLOW_SIMULATED_FAILURES: flag,
    /** Заголовок, в который хостинг сам кладёт адрес посетителя и не принимает его снаружи. На Render это cf-connecting-ip. */
    CLIENT_IP_HEADER: z.string().toLowerCase().optional(),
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
    if (!c.BREVO_API_KEY && !c.SMTP_URL) {
      ctx.addIssue({ code: 'custom', path: ['BREVO_API_KEY'], message: 'Нужен BREVO_API_KEY или SMTP_URL' })
    }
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

export function loadConfig(source: Record<string, string | undefined> = process.env): Config {
  // Пустая строка в панели хостинга значит то же, что отсутствие переменной.
  const env = Object.fromEntries(Object.entries(source).filter(([, v]) => v?.trim()))
  // Render сам сообщает адрес сайта.
  env.APP_URL ??= env.RENDER_EXTERNAL_URL
  for (const key of ['DATABASE_URL', 'MIGRATION_DATABASE_URL']) {
    if (env[key]) env[key] = direct(env[key].trim())
  }
  if (!env.DATABASE_URL && env.MIGRATION_DATABASE_URL && env.DATABASE_APP_PASSWORD) {
    if (!URL.canParse(env.MIGRATION_DATABASE_URL))
      throw new Error('MIGRATION_DATABASE_URL: это не адрес базы')
    env.DATABASE_URL = appUrl(env.MIGRATION_DATABASE_URL, env.DATABASE_APP_PASSWORD)
  }
  return schema.parse(env)
}
