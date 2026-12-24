import { expect, type Page, test } from '@playwright/test'
import { newPlayer } from './player.ts'

const strip = (page: Page) => page.getByRole('link', { name: /Смените фон стола/ })
const spend = (page: Page, id: string, price: number) =>
  page.evaluate(
    ([id, price]) =>
      fetch(`/api/backgrounds/${id}/purchase`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ price }),
      }).then((r) => r.status),
    [id, price] as const,
  )

test('магазин открывается из меню, из лобби и по старому адресу', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const title = page.getByRole('heading', { name: 'Магазин', level: 1 })
  await page.getByRole('link', { name: 'Магазин', exact: true }).first().click()
  await expect(page).toHaveURL(/\/shop$/)
  await expect(title).toBeVisible()
  await page.goto('/lobby')
  await strip(page).click()
  await expect(title).toBeVisible()
  // Старая ссылка не остаётся в истории: «Назад» возвращает в лобби.
  await page.goto('/lobby')
  await page.goto('/profile/backgrounds')
  await expect(page).toHaveURL(/\/shop$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/lobby/)
  await page.goto('/profile')
  await expect(page.getByRole('navigation', { name: 'Разделы кабинета' }).getByRole('link')).toHaveCount(3)
})

test('полоса в лобби считает некупленные фоны и уходит, когда не к месту', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await expect(strip(page)).toContainText('Шесть фонов, от 300 монет')
  expect(await spend(page, 'walnut', 600)).toBe(200)
  await page.reload()
  await expect(strip(page)).toContainText('Пять фонов, от 300 монет')

  const change = (edit: (items: { price: number; owned: boolean }[]) => void) =>
    page.route('**/api/backgrounds', async (r) => {
      const response = await r.fetch()
      const shop = await response.json()
      edit(shop.items)
      await r.fulfill({ response, json: shop })
    })
  const ready = page.getByRole('button', { name: 'Найти соперника' })
  // Всё куплено.
  await change((items) => {
    for (const i of items) i.owned = true
  })
  await page.reload()
  await expect(ready).toBeVisible()
  await expect(strip(page)).toBeHidden()
  await expect(page.locator('.pro')).toHaveCount(0)
  // Список не загрузился.
  await page.unroute('**/api/backgrounds')
  await page.route('**/api/backgrounds', (r) =>
    r.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: '' } }),
  )
  await page.reload()
  await expect(ready).toBeVisible()
  await expect(page.locator('.pro')).toHaveCount(0)
  await page.unroute('**/api/backgrounds')

  // Незавершённая партия важнее магазина.
  await page.reload()
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page).toHaveURL(/\/match\//)
  await page.getByRole('link', { name: 'Дубль' }).click()
  await expect(page.getByRole('link', { name: 'Вернуться за стол' })).toBeVisible()
  await expect(page.locator('.pro')).toHaveCount(0)
})

test('монет меньше минимальной ставки: полосы нет, магазин в меню есть', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 320, height: 568 })
  await page.route('**/api/me', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), balance: 40 } })
  })
  await page.reload()
  await expect(page.getByText(/а минимальная ставка 50/)).toBeVisible()
  await expect(page.locator('.pro')).toHaveCount(0)
  const tabs = page.locator('nav.tabs a')
  await expect(tabs).toHaveCount(4)
  // Четыре пункта помещаются на самом узком телефоне: подписи не обрезаны и не вылезают.
  for (const tab of await tabs.all()) {
    await expect(tab).toBeInViewport({ ratio: 1 })
    expect(await tab.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
  }
  await tabs.nth(1).click()
  await expect(page.getByRole('heading', { name: 'Магазин', level: 1 })).toBeVisible()
})

test('верхнее меню на планшете не налезает на большой баланс', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 721, height: 900 })
  await page.route('**/api/me', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), balance: 1_234_567 } })
  })
  await page.reload()
  await expect(page.locator('.bal')).toContainText(/1\s234\s567/)
  for (const width of [721, 768, 844, 901, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    const parts = page.locator('header.top > a:visible, header.top .nav a')
    const boxes = await parts.evaluateAll((all) =>
      all.map((e) => {
        const range = document.createRange()
        range.selectNodeContents(e)
        const text = range.getBoundingClientRect()
        const box = e.getBoundingClientRect()
        return [Math.min(box.left, text.left), Math.max(box.right, text.right)] as const
      }),
    )
    for (let i = 1; i < boxes.length; i++)
      expect(boxes[i]?.[0], `ширина ${width}, пункт ${i}`).toBeGreaterThanOrEqual(
        (boxes[i - 1]?.[1] ?? 0) - 1,
      )
  }
})
