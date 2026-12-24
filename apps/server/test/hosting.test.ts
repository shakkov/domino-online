import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import pg from 'pg'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { prepareDatabase } from '../src/db/prepare.ts'
import { brevoMailer, codeMail } from '../src/modules/auth/mailer.ts'
import { FAST, startWorld } from './harness.ts'

const w = await startWorld()
const RENDER = {
  NODE_ENV: 'production',
  RENDER_EXTERNAL_URL: 'https://dubl.onrender.com',
  MIGRATION_DATABASE_URL:
    'postgresql://neondb_owner:own%2Fer@ep-cool-1-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require',
  DATABASE_APP_PASSWORD: 'a+b/c=d-long-enough-password',
  BETTER_AUTH_SECRET: 'x'.repeat(44),
  BREVO_API_KEY: 'key',
  MAIL_FROM: 'me@example.com',
}

describe('настройки хостинга', () => {
  it('хватает того, что задано в render.yaml', () => {
    const c = loadConfig(RENDER)
    expect(c.APP_URL).toBe('https://dubl.onrender.com')
    const url = new URL(c.DATABASE_URL)
    expect(url.host).toBe('ep-cool-1.eu-central-1.aws.neon.tech')
    expect([url.username, decodeURIComponent(url.password)]).toEqual([
      'domino_app',
      RENDER.DATABASE_APP_PASSWORD,
    ])
    expect(url.search).toBe('?sslmode=require')
    expect(c.MIGRATION_DATABASE_URL).not.toContain('-pooler')
  })
  it('без почты сервер не запускается', () => {
    expect(() => loadConfig({ ...RENDER, BREVO_API_KEY: '' })).toThrow('BREVO_API_KEY')
  })
})

describe('Brevo', () => {
  let close = () => {}
  afterEach(() => close())
  const brevo = async (status: number, answer: object) => {
    const got: { key?: unknown; body?: unknown } = {}
    const server = createServer(async (req, res) => {
      let raw = ''
      for await (const part of req) raw += part
      Object.assign(got, { key: req.headers['api-key'], body: JSON.parse(raw) })
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(answer))
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    close = () => server.close()
    return { got, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
  }

  it('отправляет письмо с кодом', async () => {
    const { got, url } = await brevo(201, { messageId: 'x' })
    await brevoMailer('key', 'me@example.com', url).send(codeMail('p@example.com', '123456'))
    expect(got.key).toBe('key')
    expect(got.body).toMatchObject({
      sender: { name: 'Дубль', email: 'me@example.com' },
      to: [{ email: 'p@example.com' }],
      subject: expect.stringContaining('123456'),
      htmlContent: expect.stringContaining('123456'),
      textContent: expect.stringContaining('123456'),
    })
  })
  it('отказ называет причину, но не почту игрока', async () => {
    const { url } = await brevo(400, { code: 'invalid_parameter', message: 'bad p@example.com' })
    const sent = brevoMailer('key', 'Игра <me@example.com>', url).send(codeMail('p@example.com', '123456'))
    await expect(sent).rejects.toThrow('400 invalid_parameter bad …')
  })
})

it('адрес посетителя берётся только из заголовка хостинга', async () => {
  const config = { ...w.config, TRUSTED_PROXIES: [], CLIENT_IP_HEADER: 'cf-connecting-ip' }
  const app = await buildApp(config, { mailer: { send: async () => {} }, logger: false })
  app.get('/ip', async (req) => ({ ip: req.clientIp }))
  const ip = async (headers: Record<string, string>) =>
    (await app.inject({ url: '/ip', headers, remoteAddress: '10.1.1.1' })).json().ip
  expect(await ip({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' })).toBe('203.0.113.7')
  expect(await ip({ 'cf-connecting-ip': 'нет', 'x-forwarded-for': '1.1.1.1' })).toBe('10.1.1.1')
  await app.close()
  await w.restart()
})

it('владелец без прав суперпользователя готовит базу и меняет пароль сервера', async () => {
  const admin = new pg.Client({ connectionString: w.adminUrl })
  await admin.connect()
  const tag = `${process.pid}_${Date.now()}`
  const [owner, role, name] = [`own_${tag}`, `app_${tag}`, `domino_owner_${tag}`]
  await admin.query(`create role ${owner} login password 'p' createdb createrole`)
  await admin.query(`create database ${name} owner ${owner}`)
  const url = (user: string, password: string) => {
    const u = new URL(w.adminUrl)
    Object.assign(u, { username: user, password, pathname: name })
    return u.href
  }
  try {
    for (const password of ['first-password', 'second-password']) {
      await prepareDatabase(url(owner, 'p'), url(role, password), { setPassword: true })
      const app = new pg.Client({ connectionString: url(role, password) })
      await app.connect()
      await expect(app.query('delete from wallet_entries')).rejects.toThrow('permission denied')
      await app.end()
    }
  } finally {
    await admin.query(`drop database ${name} with (force)`)
    await admin.query(`drop role ${role}`)
    await admin.query(`drop role ${owner}`)
    await admin.end()
  }
})

it('при обновлении партию продолжает новый сервер, прежний её не портит', async () => {
  const slow = { ...FAST, returnBy: 5_000 }
  await w.restart(slow)
  const [a, b] = [await w.player(), await w.player()]
  const matchId = await w.pair(100, a, b)
  const total = (await w.balance(a)) + (await w.balance(b)) + 200
  const dropped = Promise.all([a, b].map((p) => new Promise((r) => p.socket?.once('disconnect', r))))
  const old = await w.takeOver(slow)
  await dropped
  // Прежний сервер отпустил игроков, назад не берёт и новую партию не начнёт.
  const bot = await fetch(`${old.base}/api/matches/bot`, {
    method: 'POST',
    headers: { origin: 'http://domino.test', cookie: a.cookie, 'content-type': 'application/json' },
    body: '{"game":"domino"}',
  })
  expect(bot.status).toBe(500)
  expect((await fetch(`${old.base}/health/live`)).status).toBe(200)
  for (const p of [a, b]) {
    p.disconnect()
    await p.connect()
  }
  await w.ready(matchId, a, b)
  await old.app.close()
  await w.playOut(matchId, [a, b])
  expect((await w.balance(a)) + (await w.balance(b))).toBe(total)
})
