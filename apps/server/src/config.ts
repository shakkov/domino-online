import { z } from 'zod'

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true')

const https = z.url({ protocol: /^https$/ }).optional()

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
    /** Регистраций в час с одного адреса. В сутки вчетверо больше. Друзьям из одной сети может понадобиться больше. */
    SIGNUPS_PER_HOUR: z.coerce.number().int().min(1).default(5),
    PORT: z.coerce.number().int().default(3000),
    HOST: z.string().default('127.0.0.1'),
    ALLOW_SIMULATED_FAILURES: flag,
    /** Тестовое пополнение без денег. Выключено: монеты дают бонус, задания и уровни. */
    TOPUP_ENABLED: flag,
    /** Общий выключатель рекламы. Без него адреса ниже не действуют, а кнопки в игре видны с пометкой «Скоро». */
    ADS_ENABLED: flag,
    /** Реклама: none её выключает, test показывает свою заглушку, google-test тестовые объявления Google. */
    ADS_PROVIDER: z.enum(['none', 'test', 'google-test']).default('none'),
    /** Отдельный адрес рекламного кадра. Это должен быть другой сайт, иначе скрипты сети увидят игру. */
    ADS_ORIGIN: z
      .url()
      .transform((v) => new URL(v).origin)
      .optional(),
    /** Рекламная ссылка на экране итога партии, например Smartlink от Adsterra. Не задана: места под неё нет. */
    ADS_LINK_URL: https,
    /** Код рекламной сети на странице лобби, каждый выключается отдельно. Native рисует баннер в своём блоке. */
    ADS_CODE_1_URL: https,
    ADS_CODE_2_URL: https,
    ADS_NATIVE_URL: https,
    /** Номер издателя. Для тестового режима подходит пример из документации Google. */
    ADS_GOOGLE_CLIENT: z
      .string()
      .regex(/^ca-pub-\d+$/)
      .default('ca-pub-123456789'),
    /** Оплата подписки: none её закрывает, test открывает нашу страницу тестовой оплаты без денег. */
    BILLING_PROVIDER: z.enum(['none', 'test']).default('none'),
    /** Кто принимает деньги за монеты. Отдельно от подписки: не каждый сервис разрешает продавать монеты. */
    COINS_PROVIDER: z.enum(['none', 'test']).default('none'),
    /** Открывает продажу монет. Без него наборы видны с пометкой «Скоро». */
    COINS_SALE_ENABLED: flag,
    /** Подпись уведомлений тестовой оплаты. Не задана: каждый запуск придумывает свою. */
    BILLING_TEST_SECRET: z.string().min(16).optional(),
    /** Разрешает тестовую оплату на сайте. Подписку и монеты там сможет взять себе любой игрок. */
    ALLOW_TEST_BILLING: flag,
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
    const deny = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (c.ADS_PROVIDER !== 'none') {
      if (!c.ADS_ORIGIN) deny('ADS_ORIGIN', 'Рекламе нужен отдельный адрес')
      else if (new URL(c.ADS_ORIGIN).hostname === new URL(c.APP_URL).hostname)
        deny('ADS_ORIGIN', 'Адрес рекламы не должен совпадать с адресом игры')
    }
    if (c.NODE_ENV !== 'production') return
    if (c.ADS_ORIGIN && !c.ADS_ORIGIN.startsWith('https:')) deny('ADS_ORIGIN', 'В production нужен https')
    for (const key of ['BILLING_PROVIDER', 'COINS_PROVIDER'] as const)
      if (c[key] === 'test' && !c.ALLOW_TEST_BILLING)
        deny(key, 'Тестовая оплата раздаёт купленное бесплатно, для сайта нужен ALLOW_TEST_BILLING')
    if (c.ALLOW_SIMULATED_FAILURES) deny('ALLOW_SIMULATED_FAILURES', 'В production должно быть выключено')
    if (!c.APP_URL.startsWith('https:')) deny('APP_URL', 'В production нужен https')
    if (c.BETTER_AUTH_SECRET.includes(DEV_SECRET)) deny('BETTER_AUTH_SECRET', 'Это секрет для разработки')
    if (!c.MIGRATION_DATABASE_URL || c.MIGRATION_DATABASE_URL === c.DATABASE_URL) {
      deny('MIGRATION_DATABASE_URL', 'В production миграции идут под отдельным пользователем базы')
    }
  })

export type Config = z.infer<typeof schema>

/** Для остального сервера выключенная реклама не отличается от ненастроенной. */
const NO_ADS = {
  ADS_PROVIDER: 'none',
  ADS_LINK_URL: undefined,
  ADS_CODE_1_URL: undefined,
  ADS_CODE_2_URL: undefined,
  ADS_NATIVE_URL: undefined,
} as const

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
  const config = schema.parse(env)
  return config.ADS_ENABLED ? config : { ...config, ...NO_ADS }
}
