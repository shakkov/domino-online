import { APP_NAME } from '@domino/contracts'
import { createTransport } from 'nodemailer'

export type Mail = { to: string; subject: string; text: string; html: string }
export type Mailer = { send(mail: Mail): Promise<void> }

export function smtpMailer(url: string, from: string): Mailer {
  const transport = createTransport(url)
  return {
    async send(mail) {
      await transport.sendMail({ from, ...mail })
    },
  }
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email'

/** Письма через HTTPS: на бесплатном Render почтовые порты закрыты. */
export function brevoMailer(apiKey: string, from: string, url = BREVO_URL): Mailer {
  const [, name, address] = /^(.*?)\s*<([^<>]+)>$/.exec(from.trim()) ?? [null, '', from.trim()]
  const sender = { name: name || APP_NAME, email: address }
  return {
    async send(mail) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender,
          to: [{ email: mail.to }],
          subject: mail.subject,
          textContent: mail.text,
          htmlContent: mail.html,
        }),
        signal: AbortSignal.timeout(10_000),
      })
      if (res.ok) return void (await res.body?.cancel())
      const answer = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
      // Причина нужна в журнале: неверный ключ, непроверенный отправитель, закрытый IP. Почту игрока туда не пишем.
      const reason = `${answer?.code ?? ''} ${answer?.message ?? ''}`.replace(/\S+@\S+/g, '…').slice(0, 300)
      throw new Error(`Brevo не принял письмо: ${res.status} ${reason}`)
    },
  }
}

export const createMailer = (c: { BREVO_API_KEY?: string; SMTP_URL?: string; MAIL_FROM: string }) =>
  c.BREVO_API_KEY ? brevoMailer(c.BREVO_API_KEY, c.MAIL_FROM) : smtpMailer(c.SMTP_URL ?? '', c.MAIL_FROM)

const page = (title: string, body: string) =>
  `<!doctype html><html lang="ru"><body style="margin:0;padding:32px 16px;background:#EFF1FF;color:#0E1747;font:16px/1.5 system-ui,sans-serif"><div style="max-width:440px;margin:0 auto;padding:32px;border-radius:24px;background:#fff"><p style="margin:0 0 20px;font-size:22px;font-weight:800">${APP_NAME}</p><h1 style="margin:0 0 12px;font-size:26px;line-height:1.2">${title}</h1>${body}</div></body></html>`

export const codeMail = (to: string, code: string): Mail => ({
  to,
  subject: `${code} — код для входа в «${APP_NAME}»`,
  text: `Ваш код: ${code}\nОн действует 5 минут. Если вы не регистрировались, просто удалите это письмо.`,
  html: page(
    'Код из письма',
    `<p style="margin:0 0 16px;padding:16px;border-radius:14px;background:#EFF1FF;font-size:34px;font-weight:700;letter-spacing:8px;text-align:center">${code}</p><p style="margin:0;color:#4F5880">Код действует 5 минут. Если вы не регистрировались, просто удалите это письмо.</p>`,
  ),
})

/** На занятую почту пробовали зарегистрироваться: на сайте об этом не говорим, пишем владельцу. */
export const existingMail = (to: string, link: string): Mail => ({
  to,
  subject: `У вас уже есть аккаунт в «${APP_NAME}»`,
  text: `На эту почту пробовали зарегистрироваться, но аккаунт уже есть. Войти: ${link}\nЕсли это были не вы, ничего не делайте.`,
  html: page(
    'Аккаунт уже есть',
    `<p style="margin:0 0 20px">На эту почту пробовали зарегистрироваться, но она уже занята вашим аккаунтом.</p><p style="margin:0 0 20px"><a href="${link}" style="display:inline-block;padding:14px 26px;border-radius:14px;background:#CB2E16;color:#fff;font-weight:600;text-decoration:none">Войти</a></p><p style="margin:0;color:#4F5880">Если это были не вы, ничего не делайте.</p>`,
  ),
})

export const resetMail = (to: string, link: string): Mail => ({
  to,
  subject: `Новый пароль для «${APP_NAME}»`,
  text: `Чтобы задать новый пароль, откройте ссылку: ${link}\nОна действует 30 минут. Если вы не просили сменить пароль, ничего не делайте.`,
  html: page(
    'Новый пароль',
    `<p style="margin:0 0 20px"><a href="${link}" style="display:inline-block;padding:14px 26px;border-radius:14px;background:#CB2E16;color:#fff;font-weight:600;text-decoration:none">Задать новый пароль</a></p><p style="margin:0;color:#4F5880">Ссылка действует 30 минут. Если вы не просили сменить пароль, ничего не делайте.</p>`,
  ),
})
