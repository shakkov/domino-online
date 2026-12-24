import { expect, test } from '@playwright/test'
import { balanceOf, newPlayer, playOut } from './player.ts'

test('двое находят друг друга, играют до конца, банк и рейтинг сходятся', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser, { width: 390, height: 844 })])
  expect(await balanceOf(a.page)).toBe(1000)

  await a.page.goto('/wallet/topup')
  await a.page.getByRole('button', { name: 'Добавить 1 000 монет' }).click()
  await expect(a.page.getByText('Теперь на счёте 2 000')).toBeVisible()
  await a.page.getByRole('link', { name: 'Играть' }).last().click()

  for (const { page } of [a, b]) {
    await page.goto('/lobby')
    await page.locator('.st', { hasText: '100' }).first().click()
    await page.getByRole('button', { name: 'Найти соперника' }).click()
  }
  for (const { page } of [a, b])
    await expect(page.getByRole('heading', { name: 'Соперник найден' })).toBeVisible()
  await expect(a.page.getByText(b.nickname)).toBeVisible()
  for (const { page } of [a, b]) await expect(page.locator('.bone')).toHaveCount(7)

  await a.page.getByLabel('Сообщение').fill('Привет!')
  await a.page.getByLabel('Сообщение').press('Enter')
  await b.page.getByRole('button', { name: /^Чат/ }).click()
  await expect(b.page.getByRole('dialog', { name: 'Чат' }).getByText('Привет!')).toBeVisible()
  await b.page.keyboard.press('Escape')

  await playOut(a.page, b.page)
  const [mine, theirs] = [await balanceAfter(a.page), await balanceAfter(b.page)]
  expect(mine + theirs).toBe(3000)
  expect([2000, 1900, 2100]).toContain(mine)

  // Проверка раздачи считается в браузере и видит оба числа.
  await a.page
    .getByRole('link', { name: /соперник|P_/ })
    .first()
    .waitFor()
  await a.page.locator('.li a').first().click()
  await a.page.getByRole('link', { name: 'Проверить раздачу' }).click()
  await expect(a.page.getByRole('heading', { name: 'Раздача честная' })).toBeVisible()

  async function balanceAfter(page: typeof a.page) {
    await page.getByRole('dialog').getByRole('link', { name: 'В лобби' }).click()
    await expect(page.getByRole('heading', { name: 'Последние партии' })).toBeVisible()
    return balanceOf(page)
  }
})

test('комната по ссылке, сдача и реванш', async ({ browser }) => {
  const [host, friend] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  await host.page.getByRole('link', { name: /Комната для друга/ }).click()
  await host.page.getByRole('button', { name: 'Открыть комнату' }).click()
  await expect(host.page.getByRole('heading', { name: 'Ждём друга' })).toBeVisible()
  await friend.page.goto(new URL(host.page.url()).pathname)
  await friend.page.getByRole('button', { name: 'Сесть за стол' }).click()
  for (const { page } of [host, friend]) await expect(page.locator('.bone')).toHaveCount(7)

  await expect(host.page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await host.page.getByRole('button', { name: 'Сдаться' }).click()
  await host.page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  await expect(friend.page.getByText('Соперник сдался')).toBeVisible()
  await expect(friend.page.getByText('+100')).toBeVisible()

  await host.page.getByRole('button', { name: 'Реванш, ставка 100' }).click()
  await expect(host.page.getByRole('button', { name: /Ждём ответ/ })).toBeVisible()
  await friend.page.getByRole('button', { name: 'Играть реванш' }).click()
  const found = ({ page }: typeof host) =>
    expect(page.getByRole('heading', { name: 'Соперник найден' })).toBeVisible()
  await Promise.all([found(host), found(friend)])
  for (const { page } of [host, friend]) await expect(page.locator('.bone')).toHaveCount(7)
})

test('обрыв связи: соперник видит отсчёт, игрок возвращается за стол', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  for (const { page } of [a, b]) await page.getByRole('button', { name: 'Найти соперника' }).click()
  for (const { page } of [a, b]) await expect(page.locator('.bone')).toHaveCount(7)
  await a.page.close()
  await expect(b.page.getByText('Нет связи')).toBeVisible()
  const back = await a.page.context().newPage()
  await back.goto('/lobby')
  await expect(back.getByText(/ещё идёт/)).toBeVisible()
  await back.getByRole('link', { name: 'Вернуться за стол' }).click()
  await expect(back.locator('.bone').first()).toBeVisible()
  await expect(b.page.getByText('Нет связи')).toBeHidden()
})

test('книга из партии в домино открывает правила домино', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page.locator('.bone')).toHaveCount(7)
  const opened = page.context().waitForEvent('page')
  await page.getByRole('link', { name: /^Правила/ }).click()
  const rules = await opened
  const tab = (name: string) => rules.getByRole('link', { name, exact: true })
  const only = async (active: string, other: string) => {
    await expect(tab(active)).toHaveAttribute('aria-current', 'page')
    await expect(tab(other)).not.toHaveAttribute('aria-current', 'page')
  }
  await expect(rules.getByRole('heading', { name: 'Базар' })).toBeVisible()
  await only('Домино', 'Длинные нарды')
  await rules.goto('/rules?game=domino')
  await expect(rules.getByRole('heading', { name: 'Базар' })).toBeVisible()
  await only('Домино', 'Длинные нарды')
  await tab('Длинные нарды').click()
  await expect(rules.getByRole('heading', { name: 'Глухой забор' })).toBeVisible()
  await only('Длинные нарды', 'Домино')
})

test('партия с ботом до конца', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page.locator('.bone')).toHaveCount(7)
  await playOut(page)
  await expect(page.getByText('Без ставки и рейтинга')).toBeVisible()
  await page.getByRole('link', { name: 'Проверить раздачу' }).click()
  await expect(page.getByRole('heading', { name: 'Раздача честная' })).toBeVisible()
  await expect(page.getByText('У бота числа нет.')).toBeVisible()
})

test('поиск заканчивает брошенную тренировку, а партию со ставкой не трогает', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  const find = async (page: typeof a.page) => {
    await page.goto('/lobby')
    await page.locator('.st', { hasText: '500' }).first().click()
    await page.getByRole('button', { name: 'Найти соперника' }).click()
  }
  await a.page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(a.page.locator('.bone')).toHaveCount(7)
  await find(a.page)
  await expect(a.page.getByRole('heading', { name: 'Ищем соперника' })).toBeVisible()
  await a.page.waitForTimeout(1000)
  await expect(a.page.getByRole('heading', { name: 'Ищем соперника' })).toBeVisible()
  await find(b.page)
  await Promise.all([a, b].map(({ page }) => expect(page.locator('.bone')).toHaveCount(7)))

  await find(a.page)
  await expect(a.page.getByText('У вас уже идёт партия. Сначала закончите её.')).toBeVisible()
  await a.page.getByRole('link', { name: 'Вернуться за стол' }).click()
  await expect(a.page.locator('.bone')).toHaveCount(7)
})

test('выход в одной вкладке закрывает остальные', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const second = await page.context().newPage()
  await second.goto('/profile/settings')
  await expect(second.getByRole('heading', { name: 'Настройки' })).toBeVisible()
  await page.goto('/profile/settings')
  await page.getByRole('button', { name: 'Выйти' }).click()
  await expect(second).toHaveURL(/\/login/)
  await second.goBack()
  await expect(second).toHaveURL(/\/login/)
})

test('открытую комнату видно в лобби, без хозяина за стол не сесть', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  await a.page.goto('/room/new')
  await a.page.getByRole('button', { name: 'Открыть комнату' }).click()
  await expect(a.page.getByRole('heading', { name: 'Ждём друга' })).toBeVisible()
  const room = a.page.url()
  await a.page.goto('/lobby')
  await expect(a.page.getByText(/Ваша комната [A-Z0-9]{6} открыта/)).toBeVisible()
  await a.page.goto('about:blank')

  await b.page.goto(room)
  await b.page.getByRole('button', { name: 'Сесть за стол' }).click()
  await expect(b.page.getByText('Хозяин стола отошёл')).toBeVisible()
  await a.page.goto('/lobby')
  await a.page.getByRole('link', { name: 'Вернуться в комнату' }).click()
  await b.page.getByRole('button', { name: 'Сесть за стол' }).click()
  for (const { page } of [a, b]) await expect(page.locator('.bone')).toHaveCount(7)
})
