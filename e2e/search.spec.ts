import { expect, type Page, test } from '@playwright/test'
import { newPlayer } from './player.ts'

const door = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const own = (page: Page) => page.getByLabel('Своя ставка', { exact: true }).last()
const seek = (page: Page) => page.getByRole('button', { name: 'Найти соперника' })
/** Ставки ни с чем не совпадают: проверки идут одновременно на одном сервере. */
async function search(page: Page, game: string, stake: number) {
  await door(page, game).check()
  await page.locator('.st', { hasText: 'Своя' }).click()
  await own(page).fill(String(stake))
  await seek(page).click()
  await expect(page.getByRole('heading', { name: 'Ищем соперника' })).toBeVisible()
}

test('ждут с разными ставками в разных играх: один соглашается, партия идёт на его согласии', async ({
  browser,
}) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser, { width: 375, height: 667 })])
  await search(a.page, 'Домино', 733)
  await search(b.page, 'Нарды', 611)
  const go = b.page.getByRole('button', { name: /^Сыграть: Домино, ставка 733/ })
  await expect(go).toBeInViewport()
  await expect(a.page.getByRole('button', { name: /^Сыграть: Нарды, ставка 611/ })).toBeVisible()
  await expect(b.page.getByText('Поиск на 611 продолжается.')).toBeVisible()
  await go.click()
  for (const { page } of [a, b]) {
    await expect(page).toHaveURL(/\/match\//)
    await expect(page.getByText('Домино · ставка 733')).toBeVisible()
    const me = await (await page.request.get('/api/me')).json()
    expect(me.balance).toBe(1000 - 733)
  }
})

test('своя ставка: разряды, границы, ошибка после паузы, память и ссылка без самозапуска', async ({
  browser,
}) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await page.locator('.st', { hasText: 'Своя' }).click()
  const field = own(page)
  await expect(field).toBeFocused()
  await expect(seek(page)).toBeDisabled()
  // Дробь и буквы не превращаются в другую сумму.
  for (const wrong of ['99.5', '99,5', '1e3', '-60']) {
    await field.fill(wrong)
    await expect(field).toHaveValue(wrong)
    await expect(page.getByText('Введите целое число монет, без точек и букв.')).toBeVisible()
    await expect(seek(page)).toBeDisabled()
  }
  await field.fill('')
  await field.pressSequentially('999')
  await expect(field).toHaveValue('999')
  await expect(page.locator('.bk')).toContainText('1 998')
  await expect(seek(page)).toBeEnabled()
  // Правка в середине числа не уводит курсор в конец.
  await field.fill('1000')
  await field.evaluate((e: HTMLInputElement) => e.setSelectionRange(1, 1))
  await field.press('Backspace')
  await field.pressSequentially('45')
  await expect(field).toHaveValue('45')
  await expect(page.getByText('Самая маленькая ставка 50 монет.')).toBeVisible()
  await field.fill('3000')
  await expect(page.getByText('На счёте 1 000 монет. Введите сумму не больше этой')).toBeVisible()
  await expect(seek(page)).toBeDisabled()
  await field.fill('100000')
  await expect(page.getByText('Самая большая ставка 20 000 монет.')).toBeVisible()

  await field.fill('777')
  await seek(page).click()
  await expect(page.getByText(/Домино · своя ставка 777/)).toBeVisible()
  // Обновление страницы продолжает поиск, а та же ссылка сама его не начинает.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Ищем соперника' })).toBeVisible()
  await page.getByRole('link', { name: 'Отменить поиск' }).click()
  await expect(own(page)).toHaveValue('777')
  await page.goto('/search?game=nardy&stake=900')
  await expect(page).toHaveURL(/\/lobby/)
  await expect(own(page)).toHaveValue('900')
  await expect(door(page, 'Нарды')).toBeChecked()
  await page.goto('/search?game=nardy&stake=12.5')
  await expect(page).toHaveURL(/\/lobby$/)
})

test('двери: стрелки меняют игру, ставка остаётся', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.locator('.st', { hasText: '500' }).click()
  await door(page, 'Домино').focus()
  await page.keyboard.press('ArrowRight')
  await expect(door(page, 'Нарды')).toBeChecked()
  await expect(page.getByRole('radio', { name: '500 монет' })).toBeChecked()
  await expect(page).toHaveURL(/\/lobby$/)
})

test('комната на свою сумму', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.goto('/room/new')
  const dialog = page.getByRole('dialog', { name: 'Комната для друга' })
  await dialog.locator('.st', { hasText: 'Своя' }).click()
  await expect(dialog.locator('.oi input')).toBeFocused()
  await dialog.locator('.oi input').fill('1000')
  await dialog.locator('.oi input').fill('333')
  await dialog.getByRole('button', { name: 'Открыть комнату' }).click()
  await expect(page.getByText(/ставка 333/)).toBeVisible()
})

const searching = (page: Page) => page.getByRole('heading', { name: 'Ищем соперника' })
/** Куда бы ни привела история, поиск без кнопки не начинается: сервер о нём не узнаёт. */
function countJoins(page: Page) {
  const joins = { count: 0 }
  page.on('websocket', (ws) =>
    ws.on('framesent', (f) => {
      if (String(f.payload).includes('"queue:join"')) joins.count++
    }),
  )
  return joins
}

test('«Назад» и «Вперёд» после отмены поиска его не возобновляют', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const joins = countJoins(page)
  await page.reload()
  await search(page, 'Домино', 137)
  // Обновление страницы продолжает поиск.
  await page.reload()
  await expect(searching(page)).toBeVisible()
  await expect.poll(() => joins.count).toBe(2)
  await page.getByRole('link', { name: 'Отменить поиск' }).click()
  await expect(page).toHaveURL(/\/lobby/)
  await page.goBack()
  await expect(page).toHaveURL(/\/lobby/)
  await page.goForward()
  await expect(page).toHaveURL(/\/lobby/)

  // Ушёл прямо из поиска кнопкой браузера и вернулся вперёд.
  await search(page, 'Домино', 139)
  await expect.poll(() => joins.count).toBe(3)
  await page.goBack()
  await expect(page).toHaveURL(/\/lobby/)
  await page.goForward()
  await expect(page).toHaveURL(/\/lobby\?stake=139/)

  // Ушёл из поиска на другую страницу по адресу и вернулся назад.
  await search(page, 'Домино', 141)
  await expect.poll(() => joins.count).toBe(4)
  await page.goto('/rules')
  await page.goBack()
  await expect(page).toHaveURL(/\/lobby\?stake=141/)
  await expect(seek(page)).toBeEnabled()
  await page.waitForTimeout(1_000)
  expect(joins.count).toBe(4)
})

test('«Назад» после партии не ищет соперника снова', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser)])
  const joins = countJoins(a.page)
  await a.page.reload()
  await Promise.all([search(a.page, 'Домино', 211), search(b.page, 'Домино', 211)])
  for (const { page } of [a, b]) await expect(page).toHaveURL(/\/match\//)
  await b.page.getByRole('button', { name: 'Сдаться' }).first().click()
  await b.page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  const result = a.page.getByRole('dialog', { name: 'Итог партии' })
  await expect(result).toBeVisible()
  await result.getByRole('link', { name: 'В лобби' }).click()
  await expect(a.page).toHaveURL(/\/lobby/)
  await a.page.goBack()
  await expect(a.page).not.toHaveURL(/\/lobby/)
  await a.page.goBack()
  await expect(a.page).toHaveURL(/\/lobby/)
  await a.page.waitForTimeout(1_000)
  expect(joins.count).toBe(1)
})

test('выбранная ставка не сбрасывается, когда позже приходит история партий', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/me/matches*', async (r) => {
    await held
    await r.continue()
  })
  await page.reload()
  const stake = (sum: string) => page.getByRole('radio', { name: `${sum} монет`, exact: true })
  await expect(stake('250')).toBeChecked()
  await stake('500').check({ force: true })
  release()
  await expect(page.getByRole('heading', { name: 'Здесь появятся ваши партии' })).toBeVisible()
  await expect(stake('500')).toBeChecked()
  await page.getByRole('button', { name: 'Найти соперника' }).click()
  await expect(page).toHaveURL(/stake=500/)
})
