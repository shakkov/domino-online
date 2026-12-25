import { expect, test } from '@playwright/test'
import { addCoins, balanceOf, card, fact, newPlayer } from './player.ts'

const PURCHASE = '**/api/shop/background/*/purchase'

test('магазин: предпросмотр бесплатный, покупка ставит фон на стол и видна в кошельке', async ({
  browser,
}) => {
  const { page } = await newPlayer(browser)
  await page.goto('/shop')
  await addCoins(page, 9_000)
  const preview = page.locator('.fpv')
  await expect(preview).toHaveAttribute('data-felt', 'dusk')
  await card(page, 'Море').click()
  await expect(preview).toHaveAttribute('data-felt', 'sea')
  await expect(fact(page)).toContainText('Не хватает 10 000 монет, на счёте 10 000.')
  await expect(page.getByRole('link', { name: /^(Где взять|Купить) монеты$/ })).toBeVisible()
  // Карточка с кнопкой не прыгает, что бы ни выбрали: на столе, бесплатный, по карману, дорогой, за уровень.
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const heights = new Set<number>()
    for (const name of ['Сумерки', 'Кобальт', 'Орех', 'Море', 'Царское золото', 'Рассвет']) {
      await card(page, name).click()
      await expect(fact(page).locator('h2')).toHaveText(name)
      heights.add((await page.locator('.fac').boundingBox())?.height ?? 0)
    }
    expect(heights.size).toBe(1)
  }
  await card(page, 'Орех').click()
  await page.getByRole('button', { name: 'Купить за 7 000' }).click()
  const dialog = page.getByRole('dialog', { name: 'Подтвердить покупку' })
  await expect(dialog).toContainText('Останется 3 000')
  await dialog.getByRole('button', { name: 'Купить' }).click()
  await expect(page.getByText('«Орех» куплен и на столе')).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(card(page, 'Орех')).toContainText('На столе')
  await expect.poll(() => balanceOf(page)).toBe(3_020)

  await card(page, 'Кобальт').click()
  await page.getByRole('button', { name: 'Поставить на стол' }).click()
  await expect(card(page, 'Кобальт')).toContainText('На столе')
  await page.reload()
  await expect(preview).toHaveAttribute('data-felt', 'cobalt')
  await expect(card(page, 'Орех')).toContainText('Куплен')
  await page.goto('/wallet')
  await expect(page.locator('.li', { hasText: 'Фон «Орех»' })).toContainText('−7 000')
})

test('обрыв и новая цена: пишем только то, что подтвердил сервер', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.goto('/shop')
  await addCoins(page, 4_000)
  await card(page, 'Сукно').click()
  await page.getByRole('button', { name: 'Купить за 4 000' }).click()

  // Цена выросла, пока игрок думал.
  await page.route(PURCHASE, (r) =>
    r.fulfill({ status: 409, json: { code: 'PRICE_CHANGED', message: '', price: 4_500 } }),
  )
  await page.getByRole('button', { name: 'Купить', exact: true }).click()
  await expect(page.getByText('«Сукно» теперь стоит 4 500 монет, раньше было 4 000')).toBeVisible()
  await page.getByRole('button', { name: 'Отмена' }).click()
  await page.unroute(PURCHASE)

  // Запрос не дошёл: про монеты молчим, потому что наверняка не знаем.
  await page.getByRole('button', { name: 'Купить за 4 000' }).click()
  await page.route(PURCHASE, (r) => r.abort())
  await page.getByRole('button', { name: 'Купить', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Проверяем покупку' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Покупка пока не подтверждена' })).toBeVisible()
  await expect(page.getByText('не списаны')).toBeHidden()
  await page.unroute(PURCHASE)

  // Сервер ответил ошибкой, а покупка завершилась через несколько секунд.
  await page.route(PURCHASE, async (r) => {
    const { headers, url, data } = {
      headers: await r.request().allHeaders(),
      url: r.request().url(),
      data: r.request().postDataJSON(),
    }
    setTimeout(() => void page.request.post(url, { headers, data }), 4_000)
    await r.fulfill({ status: 500, json: { code: 'INTERNAL', message: '' } })
  })
  await page.getByRole('button', { name: 'Повторить' }).click()
  await expect(page.getByRole('heading', { name: 'Проверяем покупку' })).toBeVisible()
  await expect(page.getByText('Монеты не списаны')).toBeHidden()
  await expect(page.getByText('«Сукно» куплен и на столе')).toBeVisible()
  await expect(card(page, 'Сукно')).toContainText('На столе')
  await expect.poll(() => balanceOf(page)).toBe(1_020)
})

test('фон в партии: примерка возвращается, покупка остаётся, ходить можно с открытой панелью', async ({
  browser,
}) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await addCoins(page, 4_000)
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  const game = page.locator('.game')
  await expect(game).toHaveAttribute('data-felt', 'dusk')
  const bodyColor = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await expect.poll(bodyColor).toBe('rgb(34, 45, 63)')
  const palette = page.getByRole('button', { name: 'Фон стола' })
  await palette.click()
  // Дорогие фоны в партии не предлагаем.
  await expect(card(page, 'Море')).toHaveCount(0)
  await card(page, 'Орех').click()
  await expect(game).toHaveAttribute('data-felt', 'walnut')
  await expect(page.getByText('Не хватает 2 000 монет')).toBeVisible()
  await expect.poll(bodyColor).toBe('rgb(55, 40, 31)')
  await palette.click()
  await expect(page.getByRole('dialog', { name: 'Фон стола' })).toBeHidden()
  await expect(game).toHaveAttribute('data-felt', 'dusk')

  await palette.click()
  await card(page, 'Асфальт').click()
  await page.getByRole('button', { name: 'Купить «Асфальт» за 4 000' }).click()
  await page.getByRole('button', { name: 'Купить', exact: true }).click()
  await expect(page.getByText('«Асфальт» куплен и на столе')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(game).toHaveAttribute('data-felt', 'asphalt')
  // Панель не закрывает остальную страницу.
  await palette.click()
  await page.getByRole('button', { name: 'Честная раздача' }).click()
  await expect(page.getByRole('dialog', { name: 'Честная раздача' })).toBeVisible()
})
