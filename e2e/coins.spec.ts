import { expect, type Page, test } from '@playwright/test'
import { addCoins, balanceOf, card, fact, newPlayer, PASSWORD } from './player.ts'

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
  await expect(page.locator('.li', { hasText: 'Возврат денег за монеты' })).toContainText('1,99 $ вернули')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  await addCoins(page, 10_000)
  await page.goto('/shop')
  await page.locator('button.fc:not(.gh *)', { hasText: /4.000/ }).first().click()
  await page.locator('.fact:not(.size)').getByRole('link', { name: 'Сначала погасите долг' }).click()
  await button(page, 'Погасить').click()
  await expect(page.locator('.toast')).toContainText('Долг погашен')
  await expect(page.locator('.debt')).toHaveCount(0)
  await expect(button(page, /^Купить 8.000 монет за/)).toBeEnabled()
})

/** Просит вернуть деньги за самую старую из покупок в истории. */
async function askBack(page: Page) {
  await button(page, /^Вернуть деньги до /)
    .last()
    .click()
  const ask = dialog(page, 'Вернуть деньги')
  await expect(ask).toContainText(sum('С баланса сразу спишутся 8 000 монет, останется'))
  await ask.getByRole('button', { name: 'Вернуть деньги' }).click()
}
const row = (page: Page, text: string) => page.locator('.li', { hasText: text })

test('вернуть деньги: сервис согласился сразу', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await needsSale(page)
  const start = await balanceOf(page)
  await pay(page, 'pay')
  await button(page, 'Остаться в кошельке').click()
  await expect(row(page, 'Покупка монет')).toContainText('1,99 $')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await button(page, /^Вернуть деньги до /).click()
  await button(page, 'Оставить монеты').click()
  expect(await balanceOf(page)).toBe(start + 8_000)
  await askBack(page)
  await expect(dialog(page, 'Возврат одобрен')).toContainText('1,99 $ придут тем же способом')
  await button(page, 'Понятно').click()
  await expect(row(page, 'Возврат денег за монеты')).toContainText('1,99 $ вернули')
  await expect(button(page, /^Вернуть деньги до /)).toHaveCount(0)
  await expect(page.locator('.debt')).toHaveCount(0)
  expect(await balanceOf(page)).toBe(start)
})

test('вернуть деньги: сервис отвечает позже, отказывает, а потом соглашается', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await needsSale(page)
  const id = await pay(page, 'pay')
  await button(page, 'Остаться в кошельке').click()
  const bought = await balanceOf(page)
  await decide(page, id, 'wait')
  await askBack(page)
  const waiting = dialog(page, 'Ждём ответ сервиса')
  await expect(waiting).toBeVisible()
  // Вторая вкладка вместо сервиса: в первой окно ответа приходит само.
  const service = await page.context().newPage()
  await decide(service, id, 'reject')
  const refused = dialog(page, 'Вернуть деньги не получилось')
  await expect(refused).toContainText(sum('8 000 монет снова на счёте. Попросить ещё раз можно до'))
  expect(await balanceOf(page)).toBe(bought)
  await refused.getByRole('button', { name: 'Попросить снова' }).click()
  await dialog(page, 'Вернуть деньги').getByRole('button', { name: 'Вернуть деньги' }).click()
  await waiting.getByRole('button', { name: 'Закрыть' }).click()
  await expect(row(page, 'ждём ответ сервиса')).toHaveCount(1)
  await expect(row(page, 'сервис отказал в возврате 1,99 $')).toContainText(sum('\\+8 000'))
  await expect(row(page, '1,99 $, отказ')).toHaveCount(1)
  // На другой странице об ответе говорит строка внизу.
  await page.getByRole('link', { name: 'Магазин' }).first().click()
  await expect(page).toHaveURL(/\/shop/)
  await decide(service, id, 'refund')
  await expect(page.locator('.toast')).toContainText('Возврат одобрен')
  expect(await balanceOf(page)).toBe(bought - 8_000)
})

test('вернуть деньги: отказ сразу и потраченные монеты', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await needsSale(page)
  const id = await pay(page, 'pay')
  await button(page, 'Остаться в кошельке').click()
  await decide(page, id, 'refuse')
  await page.route('**/api/coins', async (r) => {
    await new Promise((done) => setTimeout(done, 1_000))
    await r.continue()
  })
  await askBack(page)
  const refused = dialog(page, 'Вернуть деньги не получилось')
  await expect(refused).toBeVisible()
  await refused.getByRole('button', { name: 'Закрыть' }).click()
  // Уведомление о том же отказе ещё обрабатывается: закрытое окно снова не открывается.
  await page.waitForTimeout(1_500)
  await expect(refused).toBeHidden()
  await page.unroute('**/api/coins')
  const { items } = await (await page.request.get('/api/shop')).json()
  const item = items.find((i: { price: number | null; owned: boolean }) => i.price === 4_000 && !i.owned)
  const bought = await page.request.post(`/api/shop/${item.kind}/${item.id}/purchase`, {
    data: { price: item.price },
    headers: { origin: new URL(page.url()).origin },
  })
  expect(bought.status()).toBe(200)
  await button(page, /^Вернуть деньги до /).click()
  const spent = dialog(page, 'Эту покупку вернуть нельзя')
  await expect(spent).toContainText(sum('меньше 8 000 монет, значит часть набора потрачена'))
  await spent.getByRole('button', { name: 'Закрыть' }).click()
  // Срок вышел, пока страница открыта.
  await page.route('**/api/coins', async (r) => {
    const res = await r.fetch()
    const json = await res.json()
    for (const p of json.purchases) Object.assign(p, { refundUntil: null, refundable: false })
    await r.fulfill({ json })
  })
  await button(page, /^Вернуть деньги до /).click()
  await expect(dialog(page, 'Срок возврата прошёл')).toContainText('в течение 14 дней после покупки')
  await expect(button(page, /^Вернуть деньги до /)).toHaveCount(0)
})

test('перед удалением аккаунта предлагаем вернуть деньги', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await needsSale(page)
  const remove = async () => {
    await page.goto('/profile/settings')
    await button(page, 'Удалить').click()
    return dialog(page, 'Удалить аккаунт')
  }
  await expect((await remove()).locator('.debt')).toHaveCount(0)
  const first = await pay(page, 'pay')
  let ask = await remove()
  await expect(ask).toContainText('За монеты можно вернуть 1,99 $')
  await expect(ask).toContainText(sum('8 000 монет куплены сегодня и не потрачены'))
  await ask.getByRole('button', { name: 'Вернуть деньги' }).click()
  await button(page, 'Оставить монеты').click()
  await expect(ask).toBeVisible()
  const second = await pay(page, 'pay')
  ask = await remove()
  await expect(ask).toContainText('За монеты можно вернуть до 3,98 $')
  await ask.getByRole('link', { name: 'К покупкам' }).click()
  await expect(page).toHaveURL(/\/wallet/)
  await expect(button(page, 'Покупки')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, /^Вернуть деньги до /)).toHaveCount(2)
  for (const id of [first, second]) {
    await decide(page, id, 'wait')
    await askBack(page)
    await button(page, 'Закрыть').click()
    await expect(row(page, 'ждём ответ сервиса')).toHaveCount(id === first ? 1 : 2)
  }
  ask = await remove()
  await expect(ask).toContainText('Возврат 3,98 $ завершится и после удаления')
  await expect(ask.locator('.debt button, .debt a')).toHaveCount(0)
})

test('сумма не совпала: монет нет, деньги возвращаем, повторить не предлагаем', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await needsSale(page)
  const start = await balanceOf(page)
  await pay(page, 'half')
  const wrong = dialog(page, 'Монеты не зачислены')
  await expect(wrong).toContainText('Деньги вернём тем же способом')
  await expect(wrong.getByRole('button')).toHaveText(['Понятно'])
  await wrong.getByRole('button').click()
  await expect(row(page, 'Монеты не зачислены')).toContainText('1,00 $ вернули')
  await expect(button(page, /^Вернуть деньги до /)).toHaveCount(0)
  expect(await balanceOf(page)).toBe(start)
})

test('примерная цена в деньгах видна, только пока монеты продаются', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  const { available } = await (await page.request.get('/api/coins')).json()
  await page.goto('/shop')
  await expect(card(page, 'Орех')).toContainText(sum('7 000'))
  await card(page, 'Орех').click()
  const note = page
    .getByText('Цена в деньгах примерная, по набору 8 000 монет за 1,99 $.')
    .filter({ visible: true })
  if (!available) {
    await expect(page.getByText('≈')).toHaveCount(0)
    await expect(fact(page).getByRole('link', { name: 'Где взять монеты' })).toBeVisible()
    return
  }
  await expect(card(page, 'Орех')).toContainText('≈ 1,74 $')
  await expect(card(page, 'Кобальт')).toHaveText(/Бесплатно$/)
  await expect(fact(page)).toContainText('≈ 1,74 $')
  await expect(fact(page).getByText('Цена в деньгах примерная')).toHaveCount(1)
  await expect(fact(page).getByRole('link', { name: 'Купить монеты' })).toBeVisible()
  await addCoins(page, 9_000)
  await card(page, 'Орех').click()
  await button(page, 'Купить за').click()
  await expect(dialog(page, 'Подтвердить покупку')).toContainText('≈ 1,74 $ по набору 8 000 монет за 1,99 $')
  await page.goto('/shop/sets')
  await expect(page.locator('.sets li').first()).toContainText('≈ 62,19 $')
  await expect(note).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.locator('.sets a').first().click()
  await expect(page.locator('.sit4')).toContainText('≈ 62,19 $')
  await expect(note).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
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
