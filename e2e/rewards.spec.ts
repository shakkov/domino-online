import { expect, type Page, test } from '@playwright/test'
import { addCoins, balanceOf, card, fact, newPlayer, playOut, step } from './player.ts'

async function sitTogether(host: Page, friend: Page, stake: string) {
  await host.goto('/room/new')
  const dialog = host.getByRole('dialog', { name: 'Комната для друга' })
  await dialog.getByRole('radio', { name: 'Своя ставка' }).click()
  await dialog.getByRole('textbox', { name: 'Своя ставка' }).fill(stake)
  await dialog.getByRole('button', { name: 'Открыть комнату' }).click()
  await expect(host.getByRole('heading', { name: 'Ждём друга' })).toBeVisible()
  await friend.goto(new URL(host.url()).pathname)
  await friend.getByRole('button', { name: 'Сесть за стол' }).click()
  for (const page of [host, friend]) await expect(page.locator('.bone')).toHaveCount(7)
  await expect(host.getByRole('status').getByText('Начинаем через')).toBeHidden()
}

test('бонус дня забирают один раз, даже из двух вкладок', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const second = await page.context().newPage()
  await second.goto('/lobby')
  const take = (p: Page) => p.getByRole('button', { name: 'Забрать 30 монет' })
  await expect(take(second)).toBeVisible()
  // Приветствие уже ушло, иначе награда просто ждала бы за ним в очереди.
  await expect(page.getByText('Начислили')).toBeHidden()
  // Событие о достижении приходит раньше ответа: его уведомление не должно пропасть.
  await page.route('**/api/me/bonus', async (r) => {
    const response = await r.fetch()
    await new Promise((done) => setTimeout(done, 700))
    await r.fulfill({ response })
  })
  await take(page).click()
  await expect(page.getByText('Бонус дня: +30 монет')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Забрали 30' })).toBeDisabled()
  // Ещё 20 даёт первая ступень достижения «Каждый день».
  await expect(page.getByRole('link', { name: /Каждый день, ступень 1/ })).toBeVisible()
  await expect.poll(() => balanceOf(page)).toBe(1050)
  // Вкладка с прежними данными: второй раз монет нет, блок просто обновился.
  if (await take(second).isVisible()) await take(second).click()
  await expect(second.getByRole('button', { name: 'Забрали 30' })).toBeDisabled()
  await expect(second.getByText('Бонус дня: +')).toBeHidden()
  await page.goto('/wallet')
  await expect(page.locator('.li', { hasText: 'Бонус дня' })).toHaveCount(1)
  await expect(page.locator('.purse')).toContainText(/1\s050/)
  await page.getByRole('button', { name: 'Награды' }).click()
  await expect(page.locator('.li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Покупки' }).click()
  await expect(page.locator('.li')).toHaveCount(0)
})

test('пополнения нет нигде: старый адрес ведёт в кошелёк', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.goto('/wallet/topup')
  await expect(page).toHaveURL(/\/wallet$/)
  for (const path of ['/lobby', '/wallet', '/shop', '/profile', '/room/new', '/rules']) {
    await page.goto(path)
    await page.getByRole('heading').first().waitFor()
    await expect(page.getByText(/пополн/i)).toHaveCount(0)
  }
})

test('скины: свои кости видят оба, соперник может их выключить', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser, { width: 390, height: 844 })])
  await a.page.goto('/shop/tile')
  await addCoins(a.page, 4_000)
  // Карточка с кнопкой одного размера, что бы ни выбрали: поставленный, по карману, дорогой, за уровень.
  for (const width of [1280, 390, 320]) {
    await a.page.setViewportSize({ width, height: 800 })
    const heights = new Set<number>()
    for (const name of ['Классика', 'Сливки', 'Полночь', 'Жар-птица', 'Созвездие']) {
      await card(a.page, name).click()
      await expect(fact(a.page).locator('h2')).toHaveText(name)
      heights.add((await a.page.locator('.fac').boundingBox())?.height ?? 0)
    }
    expect(heights.size, `ширина ${width}`).toBe(1)
  }
  await expect(fact(a.page)).toContainText('Не продаётся. Дают за 165-й уровень.')
  await card(a.page, 'Мята').click()
  await a.page.getByRole('button', { name: 'Купить за 4 000' }).click()
  const dialog = a.page.getByRole('dialog', { name: 'Подтвердить покупку' })
  await expect(dialog).toContainText('его увидит и соперник')
  await dialog.getByRole('button', { name: 'Купить' }).click()
  await expect(a.page.getByText('Кости «Мята» куплены и уже на столе')).toBeVisible()
  await expect(card(a.page, 'Мята')).toContainText('Стоит')

  await sitTogether(a.page, b.page, '60')
  const mint = '[fill="#EAF8F1"]'
  await expect(a.page.locator(`.hand ${mint}`)).toHaveCount(7)
  await expect(b.page.locator(`.hand ${mint}`)).toHaveCount(0)
  const chain = b.page.locator('.tbl svg:visible')
  const shown = () => chain.locator(`[data-tile]:has(${mint})`).count()
  for (let i = 0; i < 80 && !(await shown()); i++) {
    await step(a.page)
    await step(b.page)
    await b.page.waitForTimeout(120)
  }
  // Кость, которую положил A, у соперника на столе тоже мятная.
  expect(await shown()).toBeGreaterThan(0)

  const settings = await b.page.context().newPage()
  await settings.goto('/profile/settings')
  await settings.getByRole('switch', { name: /Скины соперника/ }).uncheck()
  await settings.close()
  await b.page.reload()
  await b.page
    .getByRole('link', { name: 'Вернуться за стол' })
    .or(b.page.locator('.bone').first())
    .first()
    .waitFor()
  await expect(chain.locator('[data-tile]').first()).toBeVisible()
  expect(await shown()).toBe(0)
})

test('монет меньше 50: помощь доводит до 200 и только раз в день', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser, { width: 390, height: 844 }), newPlayer(browser)])
  // 1 000 подарка, 20 за первый предмет: после покупки остаётся 100.
  await addCoins(a.page, 3_080)
  const spent = await a.page.request.post('/api/shop/tile/mint/purchase', {
    data: { price: 4_000 },
    headers: { origin: new URL(a.page.url()).origin },
  })
  expect(spent.status()).toBe(200)
  await sitTogether(a.page, b.page, '60')
  await a.page.getByRole('button', { name: 'Сдаться' }).click()
  await a.page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  const result = a.page.getByRole('dialog', { name: 'Итог партии' })
  await expect(result).toContainText('Опыт не начислен')
  await result.getByRole('link', { name: 'В лобби' }).click()

  await expect(a.page.getByRole('button', { name: 'Сыграть с ботом' })).toBeVisible()
  await a.page.getByRole('button', { name: 'Получить помощь: 160' }).click()
  await expect(a.page.getByText('Помощь: +160 монет')).toBeVisible()
  await expect.poll(() => balanceOf(a.page)).toBe(200)
  await expect(a.page.getByRole('button', { name: 'Найти соперника' })).toBeVisible()
  await expect(a.page.getByRole('region', { name: 'Помощь' })).toHaveCount(0)

  // Снова пусто, а помощь на сегодня уже была: отсчёт без кнопки.
  await a.page.route('**/api/me', async (r) => {
    const response = await r.fetch()
    await r.fulfill({ response, json: { ...(await response.json()), balance: 20 } })
  })
  for (const path of ['/lobby', '/wallet']) {
    await a.page.goto(path)
    const help = a.page.getByRole('region', { name: 'Помощь' })
    await expect(help).toContainText(/Следующую можно взять через \d+:\d\d/)
    await expect(help.getByRole('button')).toHaveCount(0)
  }
})

test('партия с ботом даёт опыт, начисление видно на итоге и в кабинете', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page.locator('.bone').first()).toBeVisible()
  await playOut(page)
  await expect(page.locator('.xp')).toContainText(/\+\d+ опыта/)
  await page.getByRole('dialog').getByRole('link', { name: 'В лобби' }).click()
  await expect(page.locator('section.day')).toBeVisible()
  await page.goto('/profile')
  await expect(page.locator('.lvc')).not.toContainText(/^0 из/)
})
