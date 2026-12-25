import { expect, type Page, test } from '@playwright/test'
import { matchCoins, nardyStep, newPlayer, playWith } from './player.ts'

const pickNardy = (page: Page) => page.getByRole('radio', { name: 'Нарды' }).check()
const spot = (page: Page, kind: string) => page.locator(`.nb svg:visible [data-kind="${kind}"]`)
const button = (page: Page, name: string) => page.getByRole('button', { name })

/** Ждёт свой ход и бросает кости. Возвращает false, если ход достался сопернику. */
async function rollIfMine(page: Page) {
  const roll = button(page, 'Бросить кости')
  const theirs = page.getByRole('status').getByText(/^Ходит /)
  await expect(roll.or(theirs).first()).toBeVisible()
  if (!(await roll.isVisible())) return false
  await roll.click()
  return true
}

test('двое играют в нарды до конца, банк сходится, броски проверяются', async ({ browser }) => {
  // Больше ста ходов: на загруженной машине четырёх минут мало.
  test.setTimeout(480_000)
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser, { width: 390, height: 844 })])
  for (const { page } of [a, b]) {
    await pickNardy(page)
    await page.locator('.st', { hasText: '100' }).first().click()
    await button(page, 'Найти соперника').click()
  }
  for (const { page } of [a, b]) {
    await expect(page.getByRole('heading', { name: 'Соперник найден' })).toBeVisible()
    await expect(page.getByText('Длинные нарды')).toBeVisible()
  }
  for (const { page } of [a, b]) await expect(page.locator('.nb')).toBeVisible()

  await playWith(nardyStep, 6000, [a.page, b.page])
  const won = []
  for (const { page } of [a, b]) {
    await page.getByRole('dialog').getByRole('link', { name: 'В лобби' }).click()
    await expect(page.getByRole('heading', { name: 'Последние партии' })).toBeVisible()
    won.push(await matchCoins(page))
  }
  expect(won.toSorted((x, y) => x - y)).toEqual([-100, 100])

  await a.page.locator('.li a').first().click()
  await a.page.getByRole('link', { name: 'Проверить броски' }).click()
  await expect(a.page.getByRole('heading', { name: 'Броски честные' })).toBeVisible()

  // Рейтинг домино эта партия не тронула.
  await a.page.goto('/profile')
  await expect(a.page.getByText('1 500')).toBeHidden()
  await a.page.getByRole('radio', { name: 'Домино' }).check()
  await expect(a.page.getByText('1 500')).toBeVisible()
})

test('ход: перетащить, отменить, пойти с клавиатуры, перезагрузить страницу', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await pickNardy(page)
  await button(page, 'Партия с ботом').click()
  await expect(page.locator('.nb')).toBeVisible()
  while (!(await rollIfMine(page))) await expect(button(page, 'Бросить кости')).toBeVisible()
  await expect(spot(page, 'checker').first()).toBeVisible()

  // Мышью: первая шашка едет на подсвеченный пункт.
  const from = await spot(page, 'checker').first().boundingBox()
  if (!from) throw new Error('Шашка не видна')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x - 20, from.y + 60, { steps: 4 })
  const to = await spot(page, 'target').first().boundingBox()
  if (!to) throw new Error('Пункт не подсвечен')
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 })
  await page.mouse.up()
  const undo = button(page, 'Отменить')
  await expect(undo).toBeEnabled()

  // Незаконченный ход живёт только в браузере: после перезагрузки его нет, а бросок тот же.
  await page.reload()
  await expect(page.locator('.nb')).toBeVisible()
  const roll = button(page, 'Бросить кости')
  await expect(roll.or(spot(page, 'checker').first()).first()).toBeVisible()
  if (await roll.isVisible()) await roll.click()
  await expect(undo).toBeDisabled()

  // С клавиатуры: выбрать шашку, поставить, отменить.
  await spot(page, 'checker').first().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Куда поставить шашку?')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Куда поставить шашку?')).toBeHidden()
  await page.keyboard.press('Enter')
  await spot(page, 'target').first().focus()
  await page.keyboard.press('Enter')
  await expect(undo).toBeEnabled()
  await undo.click()
  while (await undo.isEnabled()) await undo.click()

  for (let i = 0; i < 20 && !(await page.getByText(/^Ходит|^Ваш ход/).count()); i++) await nardyStep(page)
  await expect(page.getByText('Вы:').first()).toBeVisible()
})

test('комната для нард: игра видна до входа, реванш в ту же игру', async ({ browser }) => {
  const [host, friend] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  await host.page.getByRole('link', { name: /Комната для друга/ }).click()
  await host.page.getByRole('dialog').locator('.seg label', { hasText: 'Нарды' }).click()
  await button(host.page, 'Открыть комнату').click()
  await expect(host.page.getByRole('heading', { name: 'Ждём друга' })).toBeVisible()
  await friend.page.goto(new URL(host.page.url()).pathname)
  await expect(friend.page.getByText('Длинные нарды')).toBeVisible()
  await button(friend.page, 'Сесть за стол').click()
  for (const { page } of [host, friend]) await expect(page.locator('.nb')).toBeVisible()
  await expect(host.page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await button(host.page, 'Сдаться').click()
  await host.page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  await expect(friend.page.getByText('Соперник сдался')).toBeVisible()
  await button(host.page, 'Реванш, ставка 100').click()
  await button(friend.page, 'Играть реванш').click()
  for (const { page } of [host, friend]) await expect(page.locator('.nb')).toBeVisible()
  // Кто не бросил, тому кубики выпадут сами, а ход не пропадёт.
  await expect(friend.page.getByRole('dialog')).toBeHidden()
})

test('нарды с ботом до конца', async ({ browser }) => {
  // Больше ста ходов: на загруженной машине четырёх минут мало.
  test.setTimeout(480_000)
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await pickNardy(page)
  await button(page, 'Партия с ботом').click()
  await expect(page.locator('.nb')).toBeVisible()
  await playWith(nardyStep, 12000, [page])
  await expect(page.getByText('Без ставки и рейтинга')).toBeVisible()
  await page.getByRole('link', { name: 'Проверить броски' }).click()
  await expect(page.getByRole('heading', { name: 'Броски честные' })).toBeVisible()
})

test('«Готово» видно на маленьких экранах, отказ сервера виден, а ход не теряется', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  let refuse = true
  // Первый ход «сервер» отклоняет: 42<номер>["match:move",…] получает ответ 43<номер>[…].
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((frame) => {
      const id = /^42(\d+)\["match:move"/.exec(String(frame))?.[1]
      if (id && refuse) ws.send(`43${id}[{"ok":false,"code":"RATE_LIMITED"}]`)
      else server.send(frame)
    })
  })
  await page.reload()
  await pickNardy(page)
  await button(page, 'Партия с ботом').click()
  await expect(page.locator('.nb')).toBeVisible()
  while (!(await rollIfMine(page))) await expect(button(page, 'Бросить кости')).toBeVisible()
  const done = button(page, 'Готово')
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [667, 331],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect(done).toBeInViewport({ ratio: 1 })
  }
  while (!(await done.isEnabled())) await nardyStep(page)
  await done.click()
  await expect(page.getByText('Слишком много нажатий подряд')).toBeVisible()
  await expect(done).toBeEnabled()
  refuse = false
  await done.click()
  await expect(done).toBeHidden()
})
