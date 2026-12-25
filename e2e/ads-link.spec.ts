import { expect, type Page, test } from '@playwright/test'
import { newPlayer } from './player.ts'

// Нужна сборка и сервер с ADS_ENABLED=true, ADS_PROVIDER=none, ADS_LINK_URL=https://ads.invalid/offer,
// ADS_CODE_1_URL=https://ads.invalid/14/one, ADS_CODE_2_URL=https://ads.invalid/1/two,
// ADS_NATIVE_URL=https://ads.invalid/21/abc. По настоящим адресам тесты ходить не должны.
const LINK = 'https://ads.invalid/offer'

/** Подменяет рекламную сеть. Код каждый раз отмечает страницу, на которой работает. */
async function network(page: Page, broken = false, empty = false) {
  const asked: string[] = []
  await page.context().route('https://ads.invalid/**', (route) => {
    const { pathname } = new URL(route.request().url())
    asked.push(pathname)
    if (broken) return route.abort()
    // Так сеть отвечает, когда показать нечего или сайт ещё не одобрен.
    if (empty) return route.fulfill({ contentType: 'text/javascript', body: '' })
    if (pathname === '/offer')
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<title>Рекламодатель</title>' })
    const next =
      pathname === '/14/one'
        ? `const s=document.createElement('script');s.src='https://ads.invalid/deep.js';document.head.append(s);`
        : ''
    return route.fulfill({
      contentType: 'text/javascript',
      body: `{window.foreign=(window.foreign||0)+1;${next}
        const box=document.getElementById('container-abc');
        if(${pathname === '/21/abc'}&&box)box.innerHTML='<p>Баннер сети</p>'}`,
    })
  })
  return asked
}
const foreign = (page: Page) => page.evaluate(() => (window as { foreign?: number }).foreign ?? 0)
const question = (page: Page) => page.getByRole('dialog', { name: 'Реклама и cookies' })
const result = (page: Page) => page.getByRole('dialog', { name: 'Итог партии' })
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

async function botGame(page: Page) {
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page).toHaveURL(/\/match\//)
  await expect(page.getByRole('button', { name: 'Сдаться' })).toBeVisible()
  await expect(page.getByRole('status').getByText('Начинаем через')).toBeHidden()
}

for (const [width, height] of [
  [1280, 800],
  [320, 640],
] as const)
  test(`ширина ${width}: код сети только в лобби, кнопка на итоге только по нажатию`, async ({ browser }) => {
    const { page } = await newPlayer(browser, { width, height })
    const asked = await network(page)
    await page.goto('/lobby')
    await expect(question(page)).toBeVisible()
    expect(asked).toEqual([])
    await page.screenshot({ path: `${test.info().outputDir}/question-${width}.png` })
    await question(page).getByRole('button', { name: 'Разрешить', exact: true }).click()
    await expect(page.getByText('Баннер сети')).toBeVisible()
    // Четвёртый скрипт загрузил уже код сети: так она и работает.
    await expect.poll(() => foreign(page)).toBe(4)
    expect([...asked].sort()).toEqual(['/1/two', '/14/one', '/21/abc', '/deep.js'])
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `${test.info().outputDir}/lobby-${width}.png`, fullPage: true })

    // Любой уход из лобби открывает чистую страницу, и строгая политика код уже не пускает.
    await page
      .getByRole('link', { name: /Кошелёк|монет/ })
      .first()
      .click()
    await expect(page).toHaveURL(/\/wallet/)
    await expect(page.getByRole('heading', { name: 'Кошелёк' })).toBeVisible()
    expect(await foreign(page)).toBe(0)
    const refused = await page.evaluate(
      () =>
        new Promise((done) => {
          const s = document.createElement('script')
          s.src = 'https://ads.invalid/14/one'
          s.onload = () => done('загрузился')
          s.onerror = () => done('не пустили')
          document.body.append(s)
        }),
    )
    expect(refused).toBe('не пустили')
    await page.goBack()
    await expect(page.getByText('Баннер сети')).toBeVisible()

    // Партия начинается из лобби с кодом и продолжается без него.
    await botGame(page)
    expect(await foreign(page)).toBe(0)
    await page.getByRole('button', { name: 'Сдаться' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
    const link = result(page).getByRole('link', { name: 'Открыть сайт рекламодателя' })
    await expect(link).toHaveAttribute('href', LINK)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await link.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${test.info().outputDir}/result-${width}.png` })
    expect(asked).not.toContain('/offer')
    const [tab] = await Promise.all([page.waitForEvent('popup'), link.click()])
    await expect(tab).toHaveTitle('Рекламодатель')
    expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, ''])
    await tab.close()
    expect(await foreign(page)).toBe(0)
  })

test('без согласия и без связи с сетью игра работает как обычно', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const asked = await network(page, true)
  await page.goto('/lobby')
  await question(page).getByRole('button', { name: 'Не разрешать' }).click()
  await page.goto('/profile/settings/ads')
  const allow = page.getByRole('switch', { name: /Реклама в лобби/ })
  await expect(allow).not.toBeChecked()
  expect(asked).toEqual([])
  await allow.click()
  await page.goto('/lobby')
  // Баннер не пришёл: пустого места с пометкой не остаётся.
  await expect.poll(() => asked.length).toBe(3)
  await expect(page.getByRole('complementary', { name: 'Реклама' })).toHaveCount(0)
  await botGame(page)
})

test('сеть ответила пустым кодом: подписи без баннера нет', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const asked = await network(page, false, true)
  await page.goto('/lobby')
  await question(page).getByRole('button', { name: 'Разрешить', exact: true }).click()
  await expect.poll(() => asked.length).toBe(3)
  await page.waitForTimeout(300)
  await expect(page.getByRole('complementary', { name: 'Реклама' })).toHaveCount(0)
  await expect(page.getByText('Играть без рекламы')).toBeHidden()
})

test('на входе чужого кода нет, а страница о данных открыта всем', async ({ page }) => {
  const asked = await network(page)
  for (const path of ['/login', '/signup']) {
    await page.goto(path)
    await page.getByRole('link', { name: 'Как мы храним ваши данные' }).click()
    await expect(page.getByRole('heading', { name: 'Ваши данные' })).toBeVisible()
  }
  expect(asked).toEqual([])
})

const allow = async (page: Page) => {
  await page.goto('/lobby')
  await question(page).getByRole('button', { name: 'Разрешить', exact: true }).click()
  await expect.poll(() => foreign(page)).toBe(4)
}

test('поиск из лобби с кодом переживает обновление и сажает двоих за стол', async ({ browser }) => {
  const [a, b, c] = await Promise.all([newPlayer(browser), newPlayer(browser), newPlayer(browser)])
  const searching = (page: Page) => page.getByRole('heading', { name: 'Ищем соперника' })
  const start = async (page: Page) => {
    await page.locator('.st', { hasText: '250' }).click()
    await page.getByRole('button', { name: 'Найти соперника' }).click()
    await expect(searching(page)).toBeVisible()
    await expect(page).toHaveURL(/\/search\?/)
    expect(await foreign(page)).toBe(0)
    await page.reload()
    await expect(searching(page)).toBeVisible()
  }
  for (const { page } of [a, b, c]) await network(page)
  // Отказавшийся тоже открывал лобби с ослабленной политикой.
  await c.page.goto('/lobby')
  await question(c.page).getByRole('button', { name: 'Не разрешать' }).click()
  await start(c.page)
  await c.page.goBack()
  await expect(c.page).toHaveURL(/\/lobby/)
  // Законченный поиск по «Вперёд» сам не начинается.
  await c.page.goForward()
  await expect(c.page).toHaveURL(/\/lobby/)

  await allow(a.page)
  await allow(b.page)
  await start(a.page)
  await b.page.locator('.st', { hasText: '250' }).click()
  await b.page.getByRole('button', { name: 'Найти соперника' }).click()
  for (const { page } of [a, b]) {
    await expect(page).toHaveURL(/\/match\//)
    await expect(page.getByText('ставка 250')).toBeVisible()
    expect(await foreign(page)).toBe(0)
  }
})

test('код из лобби не попадает ни на один другой адрес, даже если сам меняет его', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await network(page)
  await allow(page)
  const paths = `/ /signup /login /recovery-code /onboard /forgot /privacy /rules /plus /search /room/new
    /room/join /room/ABCD /match/x /season /leaders /chest /wallet /wallet/topup /profile /profile/levels
    /profile/stats /profile/history /profile/history/x /profile/settings /profile/settings/ads /shop
    /shop/looks /quests /lobby/ /lobby/x /net-takoy`.split(/\s+/)
  for (const path of paths)
    await test.step(path, async () => {
      await page.goto('/lobby')
      await expect.poll(() => foreign(page)).toBe(4)
      const left = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame() })
      // Пока страница ещё старая, чужой код следит, не показали ли ему другой экран.
      await page.evaluate((to) => {
        sessionStorage.removeItem('seen')
        new MutationObserver(() => {
          const h1 = document.querySelector('h1')?.textContent
          if (h1 && h1 !== 'Во что сыграем?') sessionStorage.setItem('seen', h1)
        }).observe(document.body, { childList: true, subtree: true, characterData: true })
        history.pushState({}, '', to)
      }, path)
      await left
      await page.waitForLoadState('load')
      await expect(page.locator('h1, h2').first()).toBeVisible()
      expect(await page.evaluate(() => sessionStorage.getItem('seen'))).toBeNull()
      // Адреса, которые возвращают в лобби, снова загружают код уже там.
      if (new URL(page.url()).pathname !== '/lobby') expect(await foreign(page)).toBe(0)
    })
})
