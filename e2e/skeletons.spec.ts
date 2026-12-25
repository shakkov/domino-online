import { expect, type Page, test } from '@playwright/test'
import { newPlayer } from './player.ts'

/** Держит ответы сервера, пока не отпустим: так видно, что стоит на экране до данных. */
async function slow(page: Page) {
  let open = () => {}
  let gate = Promise.resolve()
  await page.route(/\/api\//, async (route) => {
    await gate
    await route.continue().catch(() => {})
  })
  return {
    hold: () => {
      gate = new Promise((done) => {
        open = done
      })
    },
    release: () => open(),
  }
}

/** Где стоят блоки страницы. Скелетон сам места не занимает, поэтому смотрим внутрь него. */
const blocks = (page: Page) =>
  page.evaluate(() => {
    const flat = (el: Element): Element[] =>
      [...el.children].flatMap((c) => (c.classList.contains('gh') ? flat(c) : [c]))
    const main = document.querySelector('main')
    return (main ? flat(main) : []).map((el) => {
      const { top, height } = el.getBoundingClientRect()
      return { top: Math.round(top + window.scrollY), height: Math.round(height) }
    })
  })

// Экраны, где состав блоков от данных не зависит. Второе число: сколько первых блоков сравниваем.
const SAME = [
  ['/wallet', 'Кошелёк', 4],
  ['/profile/levels', 'Уровни', 4],
  ['/profile/settings', 'Настройки', 3],
  ['/quests', 'Задания', 4],
  ['/quests/week', 'Задания', 4],
  ['/season', 'Зимний двор', 2],
  ['/shop/sets', 'Магазин', 4],
  ['/shop/sets/fire', 'Жар-птица', 3],
  ['/plus', 'Дубль+', 2],
] as const
const OWN = [
  ['/shop', 'Магазин'],
  ['/shop/looks', 'Мои наборы'],
  ['/profile/history', 'Партии'],
  ['/profile/stats', 'Подробная статистика'],
  ['/profile/settings/ads', 'Реклама'],
  ['/quests/achievements', 'Задания'],
  ['/leaders', 'Таблица сезона'],
] as const

for (const [name, width, height] of [
  ['компьютер', 1280, 800],
  ['телефон', 390, 844],
] as const) {
  test(`${name}: до данных экран уже свой, в скелетонах, и потом ничего не сдвигается`, async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const { page } = await newPlayer(browser)
    await page.setViewportSize({ width, height })
    // Первый заход запоминает, показывают ли цены в деньгах.
    await page.goto('/shop')
    await expect.poll(() => page.evaluate(() => localStorage.getItem('domino-prices'))).not.toBeNull()
    const net = await slow(page)
    for (const [path, title, count] of [...SAME, ...OWN.map((o) => [...o, 0] as const)]) {
      await test.step(path, async () => {
        net.hold()
        await page.goto(path, { waitUntil: 'commit' })
        await expect(page.locator('main .gh').first()).toBeAttached()
        // Заголовок может и сам прийти с сервера, как название сезона: тогда он ещё под плашкой.
        await expect(page.locator('h1').first()).toHaveText(title)
        await expect(page.getByText('Во что сыграем?')).toHaveCount(0)
        await page.evaluate(() => document.fonts.ready)
        const before = await blocks(page)
        net.release()
        await expect(page.locator('.gh')).toHaveCount(0)
        const after = await blocks(page)
        for (let i = 0; i < count; i++) {
          const [was, now] = [before[i], after[i]]
          expect(was && now, `блок ${i}`).toBeTruthy()
          expect(Math.abs((was?.top ?? 0) - (now?.top ?? 0)), `${path}: блок ${i} сдвинулся`).toBeLessThan(5)
        }
      })
    }
  })
}

test('скелетон нельзя нажать и прочитать вслух', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const net = await slow(page)
  net.hold()
  await page.goto('/wallet', { waitUntil: 'commit' })
  await expect(page.locator('main .gh').first()).toBeAttached()
  await expect(page.getByRole('status').filter({ hasText: 'Загружаем' })).toBeAttached()
  await expect(page.getByRole('button', { name: /Купить|Забрать/ })).toHaveCount(0)
  net.release()
  await expect(page.getByRole('button', { name: /Забрать/ })).toBeVisible()
})

test('таблица сезона: по 20 строк, своё место видно сразу', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const leader = (place: number, mine = false) => ({
    place,
    nickname: `Игрок${place}`,
    avatarId: 0,
    frame: 'none',
    level: 3,
    rating: 1700 - place,
    league: 'gold',
    mine,
    plus: false,
  })
  await page.route(/\/api\/leaderboard/, (route) =>
    route.fulfill({
      json: {
        season: { id: 'winter1', number: 1 },
        leaders: [...Array.from({ length: 100 }, (_, i) => leader(i + 1)), leader(140, true)],
        me: { games: 9, rating: 1560, league: 'gold', place: 140 },
      },
    }),
  )
  await page.goto('/leaders')
  const rows = page.locator('.ldb li:not(.gap)')
  await expect(rows).toHaveCount(21)
  await expect(rows.last()).toContainText('Игрок140')
  await expect(page.locator('.ldb .gap')).toHaveCount(1)
  const more = page.getByRole('button', { name: 'Показать ещё' })
  await more.click()
  await expect(rows).toHaveCount(41)
  for (let i = 0; i < 3; i++) await more.click()
  await expect(rows).toHaveCount(101)
  await expect(more).toHaveCount(0)
})

/** Страница, на которой один адрес не отвечает, и счёт запросов к нему. */
async function broken(page: Page, api: string, how: '500' | 'обрыв') {
  const state = { asked: 0, down: true }
  await page.route(new RegExp(`${api}(\\?|$)`), async (route) => {
    state.asked++
    if (!state.down) return route.continue()
    if (how === 'обрыв') return route.abort()
    return route.fulfill({ status: 500, json: { code: 'INTERNAL' } })
  })
  return state
}

for (const how of ['500', 'обрыв'] as const) {
  test(`вспомогательный запрос не прошёл (${how}): экран открывается, запросы не идут по кругу`, async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const { page } = await newPlayer(browser)
    for (const [path, api, sign] of [
      ['/wallet', '/api/progress', 'Монеты бесплатно'],
      ['/profile/levels', '/api/chests', 'Звания'],
      ['/profile/levels', '/api/shop', 'Звания'],
      ['/shop', '/api/coins', 'За монеты'],
      ['/shop', '/api/chests', 'За монеты'],
      ['/lobby', '/api/chests', 'Последние партии'],
      ['/lobby', '/api/me/matches', 'Последние партии'],
    ] as const) {
      await test.step(`${path} без ${api}`, async () => {
        const state = await broken(page, api, how)
        await page.goto(path)
        // При обрыве сначала две повторные попытки, это около трёх секунд.
        await expect(page.locator('main .gh')).toHaveCount(0, { timeout: 10_000 })
        if (path !== '/lobby') await expect(page.getByRole('heading', { name: sign })).toBeVisible()
        await page.waitForTimeout(4_000)
        await expect(page.locator('main .gh')).toHaveCount(0)
        expect(state.asked, 'запросов').toBeLessThan(10)
        await page.unrouteAll({ behavior: 'ignoreErrors' })
      })
    }
  })
}

test('связь пропала совсем: экран говорит об этом, а потом открывается сам', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  await page.goto('/lobby')
  await expect(page.locator('.gh')).toHaveCount(0)
  await page.context().setOffline(true)
  await page.getByRole('link', { name: 'Кошелёк' }).first().click()
  await expect(page.getByText('Сервер не отвечает').first()).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('main .gh')).toHaveCount(0)
  await page.context().setOffline(false)
  await expect(page.getByText('Сервер не отвечает')).toHaveCount(0, { timeout: 10_000 })
  await expect(page.getByText('Подарок за регистрацию')).toBeVisible()
})
