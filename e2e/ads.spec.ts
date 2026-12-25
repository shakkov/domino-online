import { expect, type Page, test } from '@playwright/test'
import { newPlayer, type Player } from './player.ts'

// Нужен сервер с ADS_ENABLED=true, ADS_PROVIDER=test и ADS_ORIGIN на другом адресе, например http://127.0.0.1:3000.

const adOf = (page: Page) => page.getByRole('dialog', { name: 'Реклама', exact: true })
const demo = (page: Page) => adOf(page).frameLocator('iframe').getByText('Здесь будет объявление')
const closeAd = (page: Page) => adOf(page).getByRole('button', { name: 'Закрыть' })
const result = (page: Page) => page.getByRole('dialog', { name: 'Итог партии' })

async function resign(page: Page) {
  await expect(page).toHaveURL(/\/match\//)
  const sit = page.getByRole('button', { name: 'Сесть за стол' })
  await expect(sit.or(page.getByRole('button', { name: 'Сдаться' })).first()).toBeVisible()
  await expect(page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await page.getByRole('button', { name: 'Сдаться' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  await expect(result(page)).toBeVisible()
}
async function botGame(page: Page) {
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await resign(page)
}
const toLobby = (page: Page) => result(page).getByRole('link', { name: 'В лобби' }).click()
const answer = (page: Page, how: 'Разрешить' | 'Не разрешать') =>
  page
    .getByRole('dialog', { name: 'Реклама и cookies' })
    .getByRole('button', { name: how, exact: true })
    .click()

/** Игрок, у которого первые три партии уже позади. */
async function veteran(p: Player) {
  for (let i = 0; i < 3; i++) {
    await botGame(p.page)
    await toLobby(p.page)
    await expect(p.page).toHaveURL(/\/lobby$/)
    await expect(adOf(p.page)).toBeHidden()
  }
  return p
}

/** Партия в комнате, после которой обоим доступен реванш. */
async function roomGame(a: Player, b: Player) {
  await a.page.goto('/room/new')
  await a.page.getByRole('button', { name: 'Открыть комнату' }).click()
  await expect(a.page.getByRole('heading', { name: 'Ждём друга' })).toBeVisible()
  await b.page.goto(new URL(a.page.url()).pathname)
  await b.page.getByRole('button', { name: 'Сесть за стол' }).click()
  for (const { page } of [a, b]) await expect(page.locator('.bone')).toHaveCount(7)
  await expect(a.page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await a.page.getByRole('button', { name: 'Сдаться' }).click()
  await a.page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
}

test.beforeEach(async ({ request }) => {
  // На сервере без рекламы проверять нечего.
  const page = await request.get('/')
  test.skip(/frame-src 'none'/.test(page.headers()['content-security-policy'] ?? ''), 'реклама выключена')
})

test('первые три партии без рекламы, потом вопрос о cookies, показ и блок в лобби', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const cookies = page.getByRole('dialog', { name: 'Реклама и cookies' })
  const frames: string[] = []
  page.on('request', (r) => r.url().includes('/frame.html') && frames.push(r.url()))
  await expect(cookies).toBeHidden()
  await veteran({ page, nickname: '', code: '' })
  // До ответа ничего рекламного не загружаем.
  await expect(cookies).toBeVisible()
  expect(frames).toEqual([])
  await expect(page.getByRole('complementary', { name: 'Реклама' })).toHaveCount(0)
  await answer(page, 'Не разрешать')
  const banner = page.getByRole('complementary', { name: 'Реклама' })
  await expect(banner.frameLocator('iframe').getByText('Здесь будет объявление')).toBeVisible()
  expect((await banner.locator('.adbn').boundingBox())?.height).toBe(100)
  // Без согласия cookies сети не переживают закрытия кадра.
  await expect(banner.locator('iframe')).toHaveAttribute('credentialless')

  await botGame(page)
  // Сначала всегда итог, реклама только после кнопки.
  await expect(adOf(page)).toBeHidden()
  await page.waitForTimeout(500)
  await toLobby(page)
  await expect(demo(page)).toBeVisible()
  await expect(adOf(page).getByRole('timer')).toHaveText(/Закрыть можно через [45]/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(adOf(page)).toBeVisible()
  await expect(page).toHaveURL(/\/match\//)
  const box = await closeAd(page).boundingBox()
  expect(box?.height).toBeGreaterThanOrEqual(44)
  await closeAd(page).click()
  await expect(page).toHaveURL(/\/lobby$/)
  await expect(adOf(page)).toBeHidden()

  // В адресе кадра только сеть и адрес игры.
  expect(frames.length).toBeGreaterThan(0)
  for (const url of frames) {
    const query = new URL(url).searchParams
    expect([...query.keys()].sort()).toEqual(['format', 'game', 'net', 'personal'])
    expect(query.get('personal')).toBe('0')
  }

  await page.goto('/profile/settings')
  await page.getByRole('link', { name: 'Настроить' }).click()
  const choice = page.getByRole('switch', { name: /Подбирать рекламу под меня/ })
  await expect(choice).not.toBeChecked()
  await choice.check()
  await page.goto('/lobby')
  await expect(banner.locator('iframe')).toHaveAttribute('src', /personal=1/)
  await expect(banner.locator('iframe')).not.toHaveAttribute('credentialless')
})

test('поиск начинается только после рекламы, а новая партия её не ждёт', async ({ browser }) => {
  const { page } = await veteran(await newPlayer(browser))
  await answer(page, 'Разрешить')
  await botGame(page)
  await page.waitForTimeout(500)
  await result(page)
    .getByRole('button', { name: /бот|ещё/i })
    .first()
    .click()
  await expect(demo(page)).toBeVisible()
  const before = (await (await page.request.get('/api/me')).json()).activeMatchId
  expect(before).toBeNull()
  await closeAd(page).click()
  await expect(page.getByRole('heading', { name: 'Партия с ботом' })).toBeVisible()
  await expect(adOf(page)).toBeHidden()
})

test('кадр не загрузился: игра идёт дальше без рекламы', async ({ browser }) => {
  const p = await newPlayer(browser)
  await p.page.route('**/frame.html*', (route) => route.abort())
  await veteran(p)
  await answer(p.page, 'Разрешить')
  // Пустого блока в лобби не остаётся.
  await expect(p.page.getByRole('complementary', { name: 'Реклама' })).toHaveCount(0)
  await botGame(p.page)
  const from = Date.now()
  await toLobby(p.page)
  await expect(p.page).toHaveURL(/\/lobby$/)
  expect(Date.now() - from).toBeLessThan(5_000)
  await expect(adOf(p.page)).toBeHidden()
})

test('чужое сообщение рекламу не закрывает', async ({ browser }) => {
  const { page } = await veteran(await newPlayer(browser))
  await answer(page, 'Разрешить')
  await botGame(page)
  await page.waitForTimeout(500)
  await toLobby(page)
  await expect(demo(page)).toBeVisible()
  // Своя страница и чужой кадр с тем же текстом сообщения.
  await page.evaluate(async () => {
    window.postMessage({ type: 'done' }, '*')
    const frame = document.createElement('iframe')
    frame.srcdoc = '<script>parent.postMessage({ type: "done" }, "*")</script>'
    document.body.append(frame)
    await new Promise((r) => setTimeout(r, 500))
  })
  await expect(adOf(page)).toBeVisible()
  await expect(page).toHaveURL(/\/match\//)
})

test('реванш: ставки списываются, когда вернулись оба', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser).then(veteran), newPlayer(browser)])
  await answer(a.page, 'Разрешить')
  await roomGame(a, b)
  const balance = async (page: Page) => (await (await page.request.get('/api/me')).json()).balance
  await a.page.getByRole('button', { name: /^Реванш/ }).click()
  await b.page.getByRole('button', { name: 'Играть реванш' }).click()
  const before = await balance(b.page)
  // Новичок рекламу не видит и ждёт соперника.
  await expect(b.page.getByRole('heading', { name: 'Соперник скоро вернётся' })).toBeVisible()
  await expect(demo(a.page)).toBeVisible()
  await expect(adOf(a.page).getByText(/Начнётся через 0:\d\d или раньше/)).toBeVisible()
  expect(await balance(b.page)).toBe(before)
  await closeAd(a.page).click()
  for (const { page } of [a, b])
    await expect(page.getByRole('heading', { name: 'Соперник найден' })).toBeVisible()
  expect(await balance(b.page)).toBeLessThan(before)

  // Второй раз игрок с рекламой уходит, соперник узнаёт сразу.
  for (const { page } of [a, b]) await expect(page.locator('.bone')).toHaveCount(7)
  await expect(a.page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await b.page.getByRole('button', { name: 'Сдаться' }).click()
  await b.page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  await b.page.getByRole('button', { name: /^Реванш/ }).click()
  // Уходит, пока сервер ещё не ответил про рекламу: оборванный запрос не значит «я вернулся».
  await a.page.route('**/api/ads/next', () => new Promise(() => {}))
  const asked = a.page.waitForRequest('**/api/ads/next')
  await a.page.getByRole('button', { name: 'Играть реванш' }).click()
  await asked
  await a.page.goto('/lobby')
  await expect(b.page.getByRole('heading', { name: 'Соперник не вернулся' })).toBeVisible({ timeout: 45_000 })
  await expect(b.page.getByText(/Ставка не списана, на счёте/)).toBeVisible()
  await b.page.getByRole('button', { name: 'В лобби' }).click()
  await expect(b.page).toHaveURL(/\/lobby$/)
})

test('связь пропала на паузе перед реваншем и вернулась позже срока: ждать не остаётся', async ({
  browser,
}) => {
  const [a, b] = await Promise.all([newPlayer(browser).then(veteran), newPlayer(browser)])
  await answer(a.page, 'Разрешить')
  let cut = false
  const open = new Set<() => void>()
  await b.page.routeWebSocket(/socket\.io/, (ws) => {
    if (cut) return void ws.close()
    ws.connectToServer()
    open.add(() => void ws.close())
  })
  await roomGame(a, b)
  await a.page.getByRole('button', { name: /^Реванш/ }).click()
  await b.page.getByRole('button', { name: 'Играть реванш' }).click()
  await expect(b.page.getByRole('heading', { name: 'Соперник скоро вернётся' })).toBeVisible()
  cut = true
  for (const close of open) close()
  await a.page.goto('/lobby')
  await b.page.waitForTimeout(36_000)
  cut = false
  await expect(b.page.getByText(/Ставка не списана, на счёте/)).toBeVisible()
  await b.page.getByRole('button', { name: 'В лобби' }).click()
  await expect(b.page).toHaveURL(/\/lobby$/)
})

test('двойное нажатие на «Закрыть» не нажимает ничего под рекламой', async ({ browser }) => {
  const { page } = await veteran(await newPlayer(browser, { width: 390, height: 844 }))
  await answer(page, 'Разрешить')
  await botGame(page)
  await page.waitForTimeout(500)
  await toLobby(page)
  await expect(demo(page)).toBeVisible()
  await expect(closeAd(page)).toBeEnabled()
  await closeAd(page).dblclick()
  await expect(adOf(page)).toBeHidden()
  await page.waitForTimeout(700)
  await expect(page).toHaveURL(/\/lobby$/)
})

test('«Играть без рекламы» открывает подписку, а не прежний путь', async ({ browser }) => {
  const { page } = await veteran(await newPlayer(browser, { width: 390, height: 844 }))
  await answer(page, 'Разрешить')
  await botGame(page)
  await page.waitForTimeout(500)
  await toLobby(page)
  await expect(demo(page)).toBeVisible()
  await adOf(page).getByRole('link', { name: 'Играть без рекламы' }).click()
  await expect(adOf(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Дубль+', level: 1 })).toBeVisible()
  // Дольше, чем шёл отсчёт на рекламе.
  await page.waitForTimeout(6_000)
  await expect(page).toHaveURL(/\/plus$/)
})

test('ушёл с рекламы за подпиской перед реваншем: это отказ, ставка не списана', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser).then(veteran), newPlayer(browser)])
  await answer(a.page, 'Разрешить')
  await roomGame(a, b)
  const balance = async (page: Page) => (await (await page.request.get('/api/me')).json()).balance
  await a.page.getByRole('button', { name: /^Реванш/ }).click()
  const before = await Promise.all([a, b].map((p) => balance(p.page)))
  await b.page.getByRole('button', { name: 'Играть реванш' }).click()
  await expect(b.page.getByRole('heading', { name: 'Соперник скоро вернётся' })).toBeVisible()
  await expect(demo(a.page)).toBeVisible()
  await adOf(a.page).getByRole('link', { name: 'Играть без рекламы' }).click()
  await expect(b.page.getByRole('heading', { name: 'Соперник не вернулся' })).toBeVisible()
  await expect(a.page.getByRole('heading', { name: 'Дубль+', level: 1 })).toBeVisible()
  await expect(a.page.getByRole('dialog')).toHaveCount(0)
  await a.page.waitForTimeout(6_000)
  await expect(a.page).toHaveURL(/\/plus$/)
  expect(await Promise.all([a, b].map((p) => balance(p.page)))).toEqual(before)
})
