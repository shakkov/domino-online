import { expect, test } from '@playwright/test'
import { balanceOf, card, fact, levelUp, newPlayer, playOut } from './player.ts'

test('сезон и таблица: дорожка, лиги и сколько партий осталось до места', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 320, height: 568 })
  const strip = page.getByRole('navigation', { name: 'Сезон и лига' })
  await expect(strip.getByRole('link')).toHaveCount(2)
  await strip.getByRole('link', { name: /Новый сезон/ }).click()
  await expect(page).toHaveURL(/\/season$/)
  await expect(page.getByText('Шаг 0 из 30')).toBeVisible()
  await expect(page.locator('.trk li')).toHaveCount(30)
  await expect(page.locator('.trk .now')).toHaveCount(1)
  await page.getByRole('link', { name: 'Таблица' }).click()
  await expect(page.getByText('Сыграйте ещё 5 партий с подбором соперника')).toBeVisible()
  await expect(page.locator('.lad li')).toHaveCount(5)
  await expect(page.locator('.lad .on')).toHaveCount(0)
  await page.getByText('Нарды', { exact: true }).click()
  await expect(page.getByText('Сыграйте ещё 5 партий')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('первая партия даёт уровень и сундук, его открывают сразу', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  const level = levelUp(a.page)
  await a.page.removeLocatorHandler(level)
  await a.page.goto('/room/new')
  await a.page.getByRole('button', { name: 'Открыть комнату' }).click()
  await expect(a.page.getByRole('heading', { name: 'Ждём друга' })).toBeVisible()
  await b.page.goto(new URL(a.page.url()).pathname)
  await b.page.getByRole('button', { name: 'Сесть за стол' }).click()
  await playOut(a.page, b.page)
  await expect(level).toContainText('Сундук')
  await level.getByRole('button', { name: 'Открыть сундук' }).click()
  await expect(a.page).toHaveURL(/\/chest$/)
  const odds = a.page.locator('.odds li > b.num')
  await expect(odds.first()).toBeVisible()
  const percents = (await odds.allTextContents()).map((t) => Number.parseInt(t, 10))
  expect(percents.reduce((sum, n) => sum + n, 0)).toBe(100)
  const { count } = await (await a.page.request.get('/api/chests')).json()
  await a.page.getByRole('button', { name: 'Открыть', exact: true }).click()
  const prize = a.page.locator('main [role=status] h1')
  await expect(prize).toHaveText(/^\+\d+ монет$|«.+»$/)
  expect((await (await a.page.request.get('/api/chests')).json()).count).toBe(count - 1)
  // Скин сам не надевается.
  const put = a.page.getByRole('button', { name: 'Поставить' })
  if (await put.isVisible()) {
    await put.click()
    await expect(a.page.getByText('Уже стоят')).toBeVisible()
  }
  await a.page.goto('/wallet')
  await a.page.getByRole('button', { name: 'Награды' }).click()
  await expect(a.page.locator('.li', { hasText: '-й уровень' }).first()).toBeVisible()
  expect(await balanceOf(a.page)).toBe((await (await a.page.request.get('/api/me')).json()).balance)
})

test('связь оборвалась при открытии: запрос повторяется сам, приз прежний', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  const id = '01941f29-7c00-7000-8000-000000000001'
  let left = 1
  await page.route('**/api/chests', (r) =>
    r.fulfill({
      json: {
        count: left,
        next: left ? { id, level: 5, odds: [{ kind: 'coins', amount: 150, percent: 100 }] } : null,
      },
    }),
  )
  const asked: string[] = []
  await page.route('**/api/chests/*/open', async (r) => {
    asked.push(new URL(r.request().url()).pathname)
    if (asked.length === 1) return r.abort()
    left = 0
    await r.fulfill({ json: { result: { kind: 'coins', amount: 150 }, balance: 1150 } })
  })
  await page.reload()
  await page.getByRole('link', { name: /Сундук ждёт/ }).click()
  await page.getByRole('button', { name: 'Открыть', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Открываем' })).toBeDisabled()
  await expect(page.getByRole('heading', { name: '+150 монет' })).toBeVisible()
  await expect(page.getByText('Теперь на счёте 1 150.')).toBeVisible()
  expect(asked).toEqual([`/api/chests/${id}/open`, `/api/chests/${id}/open`])
  await expect(page.getByRole('button', { name: /следующий/ })).toHaveCount(0)
})

test('скины сезона и сундука не продаются, но их можно примерить', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.goto('/shop/tile')
  await expect(page.locator('.fgs h3')).toHaveText([
    ...[
      'За монеты',
      'Эксклюзивные',
      'Новинки сезона',
      'За уровень',
      'Сезон «Зимний двор»',
      'С подпиской «Дубль+»',
      'Из сундука',
    ],
  ])
  await card(page, 'Малахит').click()
  await expect(fact(page)).toContainText('особый скин из бесплатного сундука')
  await expect(fact(page).getByRole('link', { name: 'Как получить уровень' })).toBeVisible()
  await card(page, 'Иней').click()
  await expect(fact(page)).toContainText('за 30-й шаг сезона «Зимний двор»')
  await fact(page).getByRole('link', { name: 'К сезону' }).click()
  await expect(page.getByRole('heading', { name: 'Зимний двор' })).toBeVisible()
})

test('итог сезона показывается один раз', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  let seen = false
  await page.route('**/api/season/last', (r) =>
    r.fulfill({
      json: seen
        ? null
        : {
            ...{ id: 'winter1', number: 1, points: 8500, step: 24, coins: 1220 },
            items: [
              { kind: 'dice', id: 'ice' },
              { kind: 'checkers', id: 'snow' },
            ],
            leagues: { domino: { league: 'gold', place: 87 }, nardy: null },
          },
    }),
  )
  await page.route('**/api/season/last/seen', (r) => {
    seen = true
    return r.fulfill({ json: { ok: true } })
  })
  await page.reload()
  const dialog = page.getByRole('dialog', { name: 'Итоги сезона' })
  await expect(dialog).toContainText('Ваш «Зимний двор»')
  await expect(dialog).toContainText('Пройдено 24 шага, получено 1 220 монет и 2 скина.')
  await expect(dialog.locator('.gift')).toHaveCount(1)
  await dialog.getByRole('button', { name: 'К новому сезону' }).click()
  await expect(page).toHaveURL(/\/season$/)
  await page.goto('/lobby')
  await expect(page.getByRole('navigation', { name: 'Сезон и лига' }).getByRole('link')).toHaveCount(2)
  await expect(dialog).toBeHidden()
})
