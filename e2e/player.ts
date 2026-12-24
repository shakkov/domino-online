import { type Browser, expect, type Page } from '@playwright/test'

export const PASSWORD = 'nine-green-boats'

const byte = () => Math.floor(Math.random() * 256)

export type Player = { page: Page; nickname: string; code: string }

/** Новый игрок в отдельном окне: ник, пароль, код восстановления. */
export async function newPlayer(browser: Browser, viewport = { width: 1440, height: 900 }): Promise<Player> {
  const context = await browser.newContext({
    viewport,
    permissions: ['clipboard-read', 'clipboard-write'],
    // У каждого игрока свой адрес, иначе регистрации упрутся в предел на один адрес.
    extraHTTPHeaders: { 'x-forwarded-for': `10.${byte()}.${byte()}.${byte()}` },
  })
  const page = await context.newPage()
  const nickname = `P_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`
  await page.goto('/signup')
  await page.getByLabel('Ник', { exact: true }).fill(nickname)
  await expect(page.getByText('Свободен.')).toBeVisible()
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Создать аккаунт' }).click()
  await expect(page.getByRole('heading', { name: 'Сохраните код восстановления' })).toBeVisible()
  const code =
    (await page.locator('.rc').getAttribute('aria-label'))?.replace('Код восстановления ', '') ?? ''
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.getByLabel('Аватар 2').check({ force: true })
  await page.getByRole('button', { name: 'Сесть за стол' }).click()
  await expect(page.getByRole('heading', { name: 'Здесь появятся ваши партии' })).toBeVisible()
  return { page, nickname, code }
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
