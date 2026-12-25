import { expect, type Page, test } from '@playwright/test'
import { newPlayer, PASSWORD, playOut } from './player.ts'

const link = (page: Page, name: string) => page.getByRole('link', { name })
const button = (page: Page, name: string) => page.getByRole('button', { name })

async function playBot(page: Page) {
  await page.goto('/lobby')
  await button(page, 'Партия с ботом').click()
  await expect(page.locator('.bone')).toHaveCount(7)
  await playOut(page)
}
/** На сервере без BILLING_PROVIDER=test платить негде. */
async function needsBilling(page: Page) {
  const { plans } = await (await page.request.get('/api/plus')).json()
  test.skip(plans.length === 0, 'оплата закрыта')
}
/** Тестовая оплата: нужен сервер с BILLING_PROVIDER=test. */
async function pay(page: Page, action: string) {
  await page.goto('/plus')
  await button(page, 'Оформить за').click()
  await page.locator(`button[value="${action}"]`).click()
}

test('разбор без подписки: пометка и дорога на страницу подписки', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await playBot(page)
  const entry = page
    .getByRole('dialog', { name: 'Итог партии' })
    .getByRole('link', { name: 'Разобрать партию' })
  await expect(entry.getByRole('img', { name: 'Подписка Дубль+' })).toBeVisible()
  await entry.click()
  await expect(page.getByRole('heading', { name: 'Разбор входит в «Дубль+»' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('link', { name: /^(Подключить от .+ в месяц|Что входит)$/ }).click()
  await expect(page).toHaveURL(/\/plus$/)
  await expect(page.getByRole('row', { name: /Разбор партий/ })).toHaveText(/Разбор партийНетДо 20 в день/)

  await page.goto('/profile/history')
  await link(page, 'Бот').first().click()
  await expect(page.locator('.panel', { hasText: 'Разбор партии' })).toContainText('Дубль+')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await link(page, 'Подробнее').click()
  await expect(page.getByRole('heading', { name: 'Разбор входит в «Дубль+»' })).toBeVisible()
  await link(page, 'К партии').click()
  await expect(page.locator('.panel', { hasText: 'Разбор партии' })).toBeVisible()
  // Разбор сделали, пока подписка была.
  await page.route('**/api/matches/*/analysis', (r) => r.fulfill({ json: { status: 'locked', ready: true } }))
  await link(page, 'Подробнее').click()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Разбор сохранился' })).toBeVisible()
})

test('разбор с подпиской: готовый открывается снова', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await needsBilling(page)
  await pay(page, 'pay')
  await expect(page.getByRole('heading', { name: 'Дубль+ включён' })).toBeVisible()
  await playBot(page)
  await button(page, 'Разобрать партию').click()
  await expect(page).toHaveURL(/\/analysis$/)
  await expect(page.getByText('точность ходов')).toBeVisible({ timeout: 120_000 })
  const moves = page.locator('.aml li')
  const count = await moves.count()
  expect(count).toBeGreaterThan(0)
  await moves.first().getByRole('button').click()
  await expect(page.getByText(`Ваш ход 1 из ${count}`)).toBeVisible()
  if (count > 1) {
    await page.keyboard.press('ArrowRight')
    await expect(page.getByText(`Ваш ход 2 из ${count}`)).toBeVisible()
    await expect(moves.nth(1)).toHaveAttribute('aria-current', 'true')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await link(page, 'Партия с ботом').click()
  await link(page, 'Открыть разбор').click()
  await expect(page.getByText('точность ходов')).toBeVisible()
})

test('подписка: оплата не прошла, прошла с задержкой, отмена оставляет доступ', async ({ browser }) => {
  const { page, nickname } = await newPlayer(browser)
  await needsBilling(page)
  await page.goto('/profile/stats')
  await expect(page.getByRole('heading', { name: 'Входит в «Дубль+»' })).toBeVisible()
  await pay(page, 'decline')
  await expect(page.getByRole('dialog', { name: 'Оплата не прошла' })).toBeVisible()
  await button(page, 'Не сейчас').click()
  expect((await (await page.request.get('/api/me')).json()).plus.active).toBe(false)

  // Адрес возврата сам по себе подписку не включает: ждём сервис.
  await pay(page, 'late')
  await expect(page.getByText('Ждём подтверждение оплаты')).toBeVisible()
  const done = page.getByRole('dialog', { name: 'Подписка включена' })
  await expect(done.getByRole('heading', { name: 'Дубль+ включён' })).toBeVisible()
  await button(page, 'Посмотреть').click()
  await expect(page.getByRole('heading', { name: 'Что сейчас доступно' })).toBeVisible()
  await expect(page.getByText('Сегодня осталось 20 из 20')).toBeVisible()

  await page.goto('/profile')
  await expect(page.locator('h1').getByRole('img', { name: 'Подписка Дубль+' })).toBeVisible()
  await link(page, 'Подробная статистика').click()
  await expect(page.getByText('Сыграйте ещё 5 партий')).toBeVisible()
  await page.goto('/plus')
  const shown = page.getByRole('switch', { name: 'Показывать значок' })
  await shown.click()
  await expect(shown).not.toBeChecked()
  await page.goto('/profile')
  await expect(page.getByRole('heading', { name: nickname })).toBeVisible()
  await expect(page.locator('h1 .plb')).toHaveCount(0)

  await page.goto('/plus')
  await button(page, 'Отменить подписку').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Отменить' }).click()
  await expect(page.getByRole('heading', { name: 'Подписка отменена' })).toBeVisible()
  expect((await (await page.request.get('/api/me')).json()).plus.active).toBe(true)

  await page.goto('/profile/settings')
  await button(page, 'Удалить').click()
  await page.getByLabel('Пароль для подтверждения').fill(PASSWORD)
  await button(page, 'Удалить навсегда').click()
  await expect(page.getByText('Аккаунт удалён')).toBeVisible()
})

test('наборы: без подписки один, с подпиской пять, вид меняется одним нажатием', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await needsBilling(page)
  const cards = page.locator('.lks > li:not(.new)')
  const save = async (name?: string) => {
    await page.goto('/shop')
    await link(page, 'Мои наборы').click()
    await button(page, 'Сохранить нынешний вид').click()
    if (name) await page.getByLabel('Название').fill(name)
    await button(page, 'Сохранить').last().click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await save()
  await expect(cards).toHaveCount(1)
  await expect(cards.getByText('На столе')).toBeVisible()
  await expect(page.getByText('Ещё 4 набора')).toBeVisible()

  await pay(page, 'pay')
  await expect(page.getByRole('heading', { name: 'Дубль+ включён' })).toBeVisible()
  await page.goto('/shop')
  await page.locator('button.fc:not(.gh *)', { hasText: 'Кобальт' }).click()
  // Уйдём со страницы раньше ответа, и сервер не успеет запомнить фон.
  const worn = page.waitForResponse('**/api/me/equipped')
  await button(page, 'Поставить на стол').click()
  await worn
  await save('Синий')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(1)).toHaveClass('on')
  await button(page, 'Поставить «Набор 1»').click()
  await expect(cards.nth(0)).toHaveClass('on')
  expect((await (await page.request.get('/api/me')).json()).equipped.background).toBe('dusk')
  await button(page, 'Удалить «Синий»').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить' }).click()
  await expect(cards).toHaveCount(1)
})
