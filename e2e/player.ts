import { type Browser, expect, type Page } from '@playwright/test'

const MAIL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:8026'
export const PASSWORD = 'domino-e2e-password'

const byte = () => Math.floor(Math.random() * 256)
let n = 0
const unique = () => `${Date.now().toString(36)}${(n++).toString(36)}`

/** Последнее письмо на адрес: ждём, пока оно дойдёт до Mailpit. */
export async function lastMail(to: string): Promise<string> {
  let text = ''
  await expect
    .poll(async () => {
      const found = await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`).then((r) =>
        r.json(),
      )
      const id = found.messages?.[0]?.ID
      if (!id) return false
      text = (await fetch(`${MAIL}/api/v1/message/${id}`).then((r) => r.json())).Text
      return true
    })
    .toBe(true)
  return text
}

export type Player = { page: Page; nickname: string; email: string }

/** Новый игрок в отдельном окне: регистрация, код из письма, ник. */
export async function newPlayer(browser: Browser, viewport = { width: 1440, height: 900 }): Promise<Player> {
  const context = await browser.newContext({
    viewport,
    permissions: ['clipboard-read', 'clipboard-write'],
    // У каждого игрока свой адрес, иначе регистрации упрутся в предел на один адрес.
    extraHTTPHeaders: { 'x-forwarded-for': `10.${byte()}.${byte()}.${byte()}` },
  })
  const page = await context.newPage()
  const id = unique()
  const email = `player-${id}@example.test`
  const nickname = `P_${id}`.slice(0, 16)
  await page.goto('/signup')
  await page.getByLabel('Почта').fill(email)
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Создать аккаунт' }).click()
  await expect(page.getByRole('heading', { name: 'Код из письма' })).toBeVisible()
  const code = (await lastMail(email)).match(/\b\d{6}\b/)?.[0] ?? ''
  await page.getByLabel('Код из 6 цифр').fill(code)
  await expect(page.getByRole('heading', { name: 'Как вас называть за столом?' })).toBeVisible()
  await page.getByLabel('Ник', { exact: true }).fill(nickname)
  await expect(page.getByText('Свободен')).toBeVisible()
  await page.getByRole('button', { name: 'Сесть за стол' }).click()
  await expect(page.getByRole('heading', { name: 'Первая партия' })).toBeVisible()
  return { page, nickname, email }
}

export const balanceOf = async (page: Page) => {
  const label = await page.locator('.bal').getAttribute('aria-label')
  return Number(label?.replace(/\D/g, ''))
}

/** Один шаг за игрока: первая подходящая кость или базар. true, если партия закончилась. */
export async function step(page: Page): Promise<boolean> {
  if (await page.getByRole('dialog', { name: 'Итог партии' }).isVisible()) return true
  const draw = page.getByRole('button', { name: /^Взять из базара/ })
  const bone = page.locator('.bone.can:not([disabled])').first()
  try {
    if (await draw.isVisible()) await draw.click({ timeout: 1000 })
    else if (await bone.isVisible()) {
      await bone.click({ timeout: 1000 })
      const place = page.locator('.ch svg:visible .ghost').first()
      await page.waitForTimeout(60)
      if (await place.isVisible()) await place.click({ timeout: 1000 })
    }
  } catch {
    // Стол изменился между проверкой и нажатием: попробуем на следующем шаге.
  }
  return false
}

/** Один шаг в нардах: бросок, выбор шашки, выбор места или «Готово». */
export async function nardyStep(page: Page): Promise<boolean> {
  if (await page.getByRole('dialog', { name: 'Итог партии' }).isVisible()) return true
  const roll = page.getByRole('button', { name: 'Бросить кости' })
  const done = page.getByRole('button', { name: 'Готово' })
  const spot = (kind: string) => page.locator(`.nb svg:visible [data-kind="${kind}"]`)
  try {
    if (await roll.isVisible()) await roll.click({ timeout: 1000 })
    else if (await done.isEnabled({ timeout: 50 }).catch(() => false)) await done.click({ timeout: 1000 })
    else if (await spot('target').count()) await spot('target').first().click({ timeout: 1000 })
    else if (await spot('checker').count()) await spot('checker').last().click({ timeout: 1000 })
  } catch {
    // Доска изменилась между проверкой и нажатием: попробуем на следующем шаге.
  }
  return false
}

export async function playOut(...pages: Page[]) {
  return playWith(step, 600, pages)
}

export async function playWith(turn: typeof step, limit: number, pages: Page[]) {
  for (let i = 0; i < limit; i++) {
    const over = []
    for (const page of pages) over.push(await turn(page))
    if (over.every(Boolean)) return
    await pages[0]?.waitForTimeout(turn === step ? 120 : 20)
  }
  throw new Error('Партия не закончилась')
}
