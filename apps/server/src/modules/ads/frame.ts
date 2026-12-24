import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { Config } from '../../config.ts'

const ROOT = new URL('../../../../ads/', import.meta.url)
const FILES: Record<string, string> = {
  '/frame.html': 'text/html; charset=utf-8',
  '/frame.css': 'text/css; charset=utf-8',
  '/frame.js': 'text/javascript; charset=utf-8',
}

/**
 * Рекламный кадр на отдельном адресе: куки игры туда не попадают, а его скрипты не видят страницу игры.
 * Ничего, кроме трёх своих файлов и проверки здоровья, на этом адресе нет.
 */
export function adsHost(config: Config) {
  if (config.ADS_PROVIDER === 'none' || !config.ADS_ORIGIN) return null
  const host = new URL(config.ADS_ORIGIN).host
  // Сети Google нужны скрипты и кадры с многих адресов. Игру от них защищает то, что это другой сайт.
  const policy = [
    ...(config.ADS_PROVIDER === 'test'
      ? ["default-src 'none'", "script-src 'self'", "style-src 'self'"]
      : []),
    ...["base-uri 'none'", "form-action 'none'", `frame-ancestors ${config.APP_URL}`],
  ].join('; ')
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.headers.host !== host) return
    const path = req.url.split('?')[0] ?? ''
    // Docker проверяет сервер по 127.0.0.1, а локально это и есть адрес рекламы.
    if (path.startsWith('/health/')) return
    const type = Object.hasOwn(FILES, path) && FILES[path]
    if (req.method !== 'GET' || !type) return reply.status(404).type('text/plain').send('')
    reply.headers({
      'content-security-policy': policy,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'origin',
      'cache-control': 'no-cache',
    })
    return reply.type(type).send(await readFile(fileURLToPath(new URL(`.${path}`, ROOT))))
  }
}
