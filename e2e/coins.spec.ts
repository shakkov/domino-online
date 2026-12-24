import { expect, type Page, test } from '@playwright/test'
import { addCoins, balanceOf, newPlayer, PASSWORD } from './player.ts'

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name })

/** На сервере без COINS_PROVIDER=test и COINS_SALE_ENABLED=true купить нечего. */
async function needsSale(page: Page, open = true) {
  const { available } = await (await page.request.get('/api/coins')).json()
  test.skip(available !== open, open ? 'продажа монет закрыта' : 'продажа монет открыта')
}
/** Покупка на тестовой странице оплаты. Отдаёт номер заказа. */
async function pay(page: Page, action: string, pack = /^Купить 8.000 монет за/) {
  await page.goto('/wallet')
  await button(page, pack).click()
  await dialog(page, 'Купить монеты').getByRole('button', { name: 'Перейти к оплате' }).click()
  await page.waitForURL(/billing-test/)
  const id = page.url().split('/').at(-1) ?? ''
  await page.locator(`button[value="${action}"]`).click()
  await page.waitForURL(/\/wallet/)
  return id
}
/** Решение платёжного сервиса о возврате или споре. */
async function decide(page: Page, id: string, action: string) {
  await page.goto(`/billing-test/coins/${id}`)
  await page.locator(`button[value="${action}"]`).click()
  await page.waitForURL(/\/wallet/)
}
/** «11 000» в подписи карточки ставки и покупок: пробел неразрывный. */
const sum = (text: string) => new RegExp(text.replaceAll(' ', '\\s'))

test('покупка монет: отказ, ожидание, зачисление', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await needsSale(page)
  const start = await balanceOf(page)

  await pay(page, 'decline')
  await dialog(page, 'Оплата не прошла').getByRole('button', { name: 'Повторить' }).click()
  await expect(dialog(page, 'Купить монеты')).toBeVisible()
  await button(page, 'Закрыть').click()
  await expect(page).toHaveURL(/\/wallet$/)

  await pay(page, 'late', /^Купить 48.000 монет за/)
  await expect(page.getByRole('heading', { name: 'Ждём подтверждение оплаты' })).toBeVisible()
  expect(await balanceOf(page)).toBe(start)
  await button(page, 'Закрыть').click()
  await expect(page.locator('.li', { hasText: 'ждём подтверждение' })).toContainText(sum('48 000'))
  // Окно закрыто: о зачислении говорит уведомление.
  await expect(page.locator('.toast')).toContainText(sum('\\+48 000 монет'), { timeout: 20_000 })
  await expect(page.locator('.li', { hasText: 'Покупка монет' })).toHaveCount(1)
  await expect(page.locator('.li', { hasText: 'Покупка монет' })).toContainText(sum('\\+48 000'))
  expect(await balanceOf(page)).toBe(start + 48_000)

  await pay(page, 'pay')
  await expect(dialog(page, 'Монеты зачислены')).toContainText(sum('\\+8 000 монет'))
  await button(page, 'В магазин').click()
  await expect(page).toHaveURL(/\/shop$/)
  await page.goto('/wallet')
  await button(page, 'Покупки').click()
  await expect(page.locator('.li', { hasText: 'Покупка монет' })).toHaveCount(2)
})

test('возврат денег: долг закрывает магазин, пока его не погасят', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await needsSale(page)
  const id = await pay(page, 'pay')
  await button(page, 'Остаться в кошельке').click()
  const { items } = await (await page.request.get('/api/shop')).json()
  const item = items.find((i: { price: number | null; owned: boolean }) => i.price === 4_000 && !i.owned)
  const origin = new URL(page.url()).origin
  const bought = await page.request.post(`/api/shop/${item.kind}/${item.id}/purchase`, {
    data: { price: item.price },
    headers: { origin },
  })
  expect(bought.status()).toBe(200)
  await decide(page, id, 'refund')
  await expect(page.getByText(/^Долг/)).toBeVisible()
  await expect(button(page, /^Не хватает/)).toBeDisabled()
  await expect(page.getByText('Покупка монет откроется, когда вы погасите долг.')).toBeVisible()
  await expect(button(page, /купить пока нельзя/)).toHaveCount(5)
  await expect(page.locator('.li', { hasText: 'Возврат денег за монеты' })).toContainText('вернутся на карту')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  await addCoins(page, 10_000)
  await page.goto('/shop')
  await page.locator('button.fc', { hasText: /4.000/ }).first().click()
  await page.locator('.fact:not(.size)').getByRole('link', { name: 'Сначала погасите долг' }).click()
  await button(page, 'Погасить').click()
  await expect(page.locator('.toast')).toContainText('Долг погашен')
  await expect(page.locator('.debt')).toHaveCount(0)
  await expect(button(page, /^Купить 8.000 монет за/)).toBeEnabled()
})

test('предел покупок за 30 дней', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await needsSale(page)
  for (const _ of [1, 2]) await pay(page, 'pay', /^Купить 290.000 монет за/)
  await button(page, 'Остаться в кошельке').click()
  await expect(page.getByText(/^Вы достигли предела покупок на этот месяц/)).toBeVisible()
  await expect(button(page, /купить пока нельзя/)).toHaveCount(5)
  // С таким балансом слову в шапке места нет, а кнопка остаётся.
  await expect(page.locator('.hpl')).toHaveText('')
  await expect(page.getByRole('link', { name: 'Дубль+', exact: true })).toBeVisible()
})

test('пока продажа закрыта, наборы видны, но купить нельзя', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 360, height: 740 })
  await needsSale(page, false)
  await page.goto('/wallet')
  await expect(page.getByText('Купить пока нельзя, мы готовим оплату.')).toBeVisible()
  await expect(button(page, /купить пока нельзя/)).toHaveCount(5)
  for (const b of await button(page, /купить пока нельзя/).all()) await expect(b).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('«Дубль+» виден до входа и ведёт обратно после регистрации', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Дубль+: играйте без рекламы' })).toBeVisible()
  await expect(page.getByText(/реальных денег|нельзя купить/)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.getByRole('link', { name: 'Дубль+', exact: true }).click()
  await expect(page).toHaveURL(/\/plus$/)
  await expect(page.getByRole('heading', { name: 'Что входит' })).toBeVisible()
  await page.getByRole('link', { name: 'Создать аккаунт' }).click()
  await page.getByLabel('Ник', { exact: true }).fill(`P_${crypto.randomUUID().slice(0, 8)}`)
  await expect(page.getByText('Свободен.')).toBeVisible()
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Создать аккаунт' }).click()
  await expect(page.getByRole('heading', { name: 'Сохраните код восстановления' })).toBeVisible()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.getByLabel('Аватар 2').check({ force: true })
  await page.getByRole('button', { name: 'Сесть за стол' }).click()
  await expect(page).toHaveURL(/\/plus$/)
  await expect(page.getByRole('link', { name: /^Баланс/ })).toBeVisible()
})

test('«Дубль+» в лобби: новичку полосы нет, после партии она есть', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await expect(page.locator('.hpl')).toBeVisible()
  await expect(page.locator('.plg')).toHaveCount(0)
  await button(page, 'Партия с ботом').click()
  await expect(page.locator('.bone')).toHaveCount(7)
  await button(page, 'Сдаться').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  await expect(dialog(page, 'Итог партии')).toBeVisible()
  await page.goto('/lobby')
  await expect(page.locator('.plg:not(.wait)')).toBeVisible()
  await page.locator('.plg').click()
  await expect(page).toHaveURL(/\/plus$/)
})
