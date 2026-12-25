import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { FastifyReply } from 'fastify'

/**
 * Страница лобби, на которой разрешён код рекламной сети. Он загружает скрипты со многих адресов, поэтому
 * вместо их списка стоит одноразовая метка: ей доверяем мы, а дальше доверие переходит к загруженному.
 * На всех остальных адресах политика прежняя, строгая: там чужой код не запустится.
 */
export function lobbyPage(file: string, appUrl: string) {
  // По отметке страница узнаёт, что её открыли именно так.
  const html = readFileSync(file, 'utf8').replace('<html ', '<html data-ads ')
  const socket = appUrl.replace(/^http/, 'ws')
  return (reply: FastifyReply) => {
    const nonce = randomBytes(16).toString('base64')
    const policy = [
      "default-src 'self'",
      `script-src 'nonce-${nonce}' 'strict-dynamic'`,
      "style-src 'self' 'unsafe-inline' https:",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https:",
      "media-src 'self' data: blob: https:",
      `connect-src 'self' ${socket} https: wss:`,
      'frame-src https:',
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ')
    reply.headers({
      'content-security-policy': policy,
      // Код может открыть вкладку с любым адресом. У остальных страниц здесь same-origin, и до них он не дотянется.
      'cross-origin-opener-policy': 'same-origin-allow-popups',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      // Сеть проверяет, что код стоит на одобренном сайте. Путь ей не отправляем.
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cache-control': 'no-store',
    })
    return reply
      .type('text/html; charset=utf-8')
      .send(html.replace(/<(script|link rel="modulepreload")(?=[ >])/g, `<$1 nonce="${nonce}"`))
  }
}
