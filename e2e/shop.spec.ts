import { expect, type Page, test } from '@playwright/test'
import { addCoins, card, fact, newPlayer } from './player.ts'

const strip = (page: Page) => page.getByRole('link', { name: /Украсьте свой стол/ })
const spend = (page: Page, id: string, price: number) =>
  page.evaluate(
    ([id, price]) =>
      fetch(`/api/shop/${id}/purchase`, {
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

test('полоса в лобби перечисляет некупленное и уходит, когда не к месту', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await expect(strip(page)).toContainText('Фоны, кости, шашки и кубики, от 4 000 монет')
  await addCoins(page, 7_000)
  expect(await spend(page, 'background/walnut', 7_000)).toBe(200)
  await page.reload()
  // Купленного среди миниатюр нет: первые три места занимают самые дорогие из остальных.
  await expect(strip(page).locator('.ft')).toHaveCount(3)
  await expect(strip(page).locator('[data-felt="walnut"]')).toHaveCount(0)

  const change = (edit: (items: { kind: string; price: number; owned: boolean }[]) => void) =>
    page.route('**/api/shop', async (r) => {
      const response = await r.fetch()
      const shop = await response.json()
      edit(shop.items)
      await r.fulfill({ response, json: shop })
    })
  const ready = page.getByRole('button', { name: 'Найти соперника' })
  // Остались одни кубики.
  await change((items) => {
    for (const i of items) i.owned = i.kind !== 'dice'
  })
  await page.reload()
  await expect(strip(page)).toContainText('Кубики, от 4 000 монет')
  await page.unroute('**/api/shop')
  // Всё куплено.
  await change((items) => {
    for (const i of items) i.owned = true
  })
  await page.reload()
  await expect(ready).toBeVisible()
  await expect(strip(page)).toBeHidden()
  await expect(page.locator('.pro')).toHaveCount(0)
  // Список не загрузился.
  await page.unroute('**/api/shop')
  await page.route('**/api/shop', (r) => r.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: '' } }))
  await page.reload()
  await expect(ready).toBeVisible()
  await expect(page.locator('.pro')).toHaveCount(0)
  await page.unroute('**/api/shop')

  // Незавершённая партия важнее магазина.
  await page.reload()
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page).toHaveURL(/\/match\//)
  await page.getByRole('link', { name: 'Дубль' }).click()
  await expect(page.getByRole('link', { name: 'Вернуться за стол' })).toBeVisible()
  await expect(page.locator('.pro')).toHaveCount(0)
})

test('цель накопления видна в магазине и в лобби, покупка её снимает', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await page.goto('/shop/tile?item=mint')
  await expect(fact(page).getByRole('heading')).toHaveText('Мята')
  await fact(page).getByRole('button', { name: 'Копить на это' }).click()
  await expect(page.getByText('Цель: кости «Мята»')).toBeVisible()
  await expect(card(page, 'Мята')).toContainText('Цель')
  await expect(fact(page)).toContainText('Осталось 3 000')
  await page.goto('/lobby')
  const goal = page.getByRole('link', { name: /Кости «Мята»/ })
  await expect(goal).toContainText('Накоплено 1 000, осталось 3 000')
  await expect(strip(page)).toHaveCount(0)
  await addCoins(page, 4_000)
  await expect(goal).toContainText('Можно купить')
  await goal.click()
  await fact(page).getByRole('button', { name: 'Купить за 4 000' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Купить' }).click()
  await expect(page.getByText('Кости «Мята» куплены и уже на столе')).toBeVisible()
  await expect(card(page, 'Мята')).not.toContainText('Цель')
  await page.goto('/lobby')
  await expect(strip(page)).toBeVisible()
  // От цели можно отказаться и без покупки.
  await page.goto('/shop/checkers?item=royal')
  await fact(page).getByRole('button', { name: 'Копить на это' }).click()
  await fact(page).getByRole('button', { name: 'Больше не копить' }).click()
  await expect(fact(page).getByRole('button', { name: 'Копить на это' })).toBeVisible()
  await expect(page.locator('.gl')).toHaveCount(0)
})

test('комплекты: пять карточек, последняя покупка даёт рамку и её можно поставить', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.goto('/shop')
  await page.getByRole('link', { name: 'Комплекты', exact: true }).click()
  await expect(page).toHaveURL(/\/shop\/sets$/)
  await expect(page.locator('.sets li')).toHaveCount(5)
  await page.getByRole('link', { name: /Царское золото/ }).click()
  await expect(page.getByRole('heading', { name: 'Рамка «Царское золото»' })).toBeVisible()
  await expect(page.locator('.sit4 li')).toHaveCount(4)
  await page.getByRole('link', { name: 'Смотреть: Кубики' }).click()
  await expect(fact(page).getByRole('heading')).toHaveText('Царское золото')
  await expect(fact(page)).toContainText('Не хватает 149 000 монет, на счёте 1 000.')

  // Три предмета уже куплены и на четвёртый хватает: ответы сервера подменяем, 600 000 монет в тесте не накопить.
  let last = false
  await page.route('**/api/me', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), balance: 200_000 } })
  })
  await page.route('**/api/shop', async (r) => {
    const response = await r.fetch()
    const shop = await response.json()
    for (const i of shop.items)
      if (i.id === 'royal') i.owned = last || (i.kind !== 'dice' && i.kind !== 'frame')
    await r.fulfill({ response, json: shop })
  })
  await page.route('**/api/shop/dice/royal/purchase', async (r) => {
    last = true
    const { equipped } = await (await page.request.get('/api/shop')).json()
    await r.fulfill({ json: { balance: 50_000, equipped: { ...equipped, dice: 'royal' } } })
  })
  await page.reload()
  await fact(page).getByRole('button', { name: 'Купить за 150 000' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Купить' }).click()
  const done = page.getByRole('dialog', { name: 'Комплект собран' })
  await expect(done).toContainText('Рамка «Царское золото» теперь ваша')
  const sent = page.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('/api/me/equipped'))
  await done.getByRole('button', { name: 'Поставить рамку' }).click()
  expect((await sent).postDataJSON()).toMatchObject({ kind: 'frame', id: 'royal' })
  await expect(done).toBeHidden()
})

test('монет меньше минимальной ставки: полосы нет, магазин в меню есть', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 320, height: 568 })
  await page.route('**/api/me', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), balance: 40 } })
  })
  await page.reload()
  await expect(page.getByRole('button', { name: 'Сыграть с ботом' })).toBeVisible()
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
