import { expect, type Page, test } from '@playwright/test'
import { achievements, CHESTS, leaderboard, NARDY } from '../apps/web/src/lib/samples.ts'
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

test('нажатое сразу после открытия страницы не сбрасывается', async ({ browser }) => {
  test.setTimeout(180_000)
  const { page } = await newPlayer(browser)
  let wait = 0
  await page.route(/\/api\/me$/, async (route) => {
    await new Promise((done) => setTimeout(done, wait))
    await route.continue().catch(() => {})
  })
  // Клик ждёт, пока кнопка оживёт, и нажимает в тот же миг.
  for (wait of [250, 400, 900]) {
    await test.step(`ответ через ${wait} мс`, async () => {
      await page.goto('/profile/settings', { waitUntil: 'commit' })
      await page.getByRole('button', { name: 'Удалить', exact: true }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(900)
      await expect(page.getByRole('dialog')).toBeVisible()
      for (const [path, name] of [
        ['/wallet', 'Награды'],
        ['/profile/history', 'Победы'],
      ] as const) {
        await page.goto(path, { waitUntil: 'commit' })
        const filter = page.getByRole('button', { name, exact: true })
        await filter.click()
        await page.waitForTimeout(900)
        await expect(filter).toHaveAttribute('aria-pressed', 'true')
      }
    })
  }
})

/** Экраны, вид которых зависит от игрока: при прошлом заходе он был таким же. */
const LONG = ['w_close', 'w_edge', 'w_pips', 'w_days', 'w_dry']
const VARIANTS: [name: string, path: string, api: RegExp, answer: (real: unknown) => unknown][] = [
  ['уровни, ждёт сундук', '/profile/levels', /\/api\/chests$/, () => CHESTS],
  ['лобби, ждёт сундук', '/lobby', /\/api\/chests$/, () => CHESTS],
  [
    'лобби, нет кода восстановления',
    '/lobby',
    /\/api\/me$/,
    (real) => ({ ...(real as object), recovery: 'none' }),
  ],
  [
    'задания, опыта много',
    '/quests',
    /\/api\/progress$/,
    (real) => ({ ...(real as object), level: 88, xp: 23_456, xpNext: 27_300 }),
  ],
  ['таблица, места ещё нет', '/leaders', /\/api\/leaderboard/, () => leaderboard(20, 2)],
  ['таблица, место есть', '/leaders', /\/api\/leaderboard/, () => leaderboard(20, 5)],
  ['партия в нарды', '/profile/history/abc', /\/api\/matches\/abc$/, () => ({ ...NARDY, id: 'abc' })],
  [
    'короткая партия в нарды с ботом',
    '/profile/history/bot',
    /\/api\/matches\/bot$/,
    () => ({
      ...NARDY,
      ...{ id: 'bot', mode: 'bot', stake: 0, delta: 0, ratingBefore: null, ratingAfter: null },
      moves: NARDY.moves.slice(0, 6),
    }),
  ],
  ['достижения, ничего не начато', '/quests/achievements', /\/api\/achievements$/, () => achievements(0)],
  ['достижения, три почти готовы', '/quests/achievements', /\/api\/achievements$/, () => achievements(3)],
  [
    'задания с длинным текстом',
    '/quests/week',
    /\/api\/progress$/,
    (real) => {
      const progress = real as { weekly: { items: { questId: string }[] } }
      const items = progress.weekly.items.map((q, i) => ({ ...q, questId: LONG[i] }))
      return { ...progress, weekly: { ...progress.weekly, items } }
    },
  ],
]
for (const width of [1280, 390, 320])
  test(`ширина ${width}: скелетон помнит вид экрана с прошлого захода`, async ({ browser }) => {
    test.setTimeout(180_000)
    const { page } = await newPlayer(browser, { width, height: 800 })
    let gate: Promise<unknown> = Promise.resolve()
    for (const [name, path, api, answer] of VARIANTS) {
      await test.step(name, async () => {
        await page.route(/\/api\//, async (route) => {
          await gate
          if (!api.test(route.request().url())) return route.continue().catch(() => {})
          const real = await route
            .fetch()
            .then((r) => r.json())
            .catch(() => null)
          await route.fulfill({ json: answer(real) }).catch(() => {})
        })
        const answered = page.waitForResponse(api)
        await page.goto(path)
        await (await answered).finished()
        await expect(page.locator('main h1, main h2').first()).toBeVisible()
        await expect(page.locator('.gh')).toHaveCount(0)
        let release = () => {}
        gate = new Promise<void>((done) => {
          release = done
        })
        await page.goto(path, { waitUntil: 'commit' })
        await expect(page.locator('main .gh').first()).toBeAttached()
        await page.evaluate(() => document.fonts.ready)
        const before = await blocks(page)
        release()
        await expect(page.locator('.gh')).toHaveCount(0)
        const after = await blocks(page)
        expect(after.length, `${name}: блоков`).toBe(before.length)
        after.forEach((b, i) => {
          expect(Math.abs(b.top - (before[i]?.top ?? 0)), `${name}: блок ${i} сдвинулся`).toBeLessThan(5)
        })
        await page.unrouteAll({ behavior: 'ignoreErrors' })
      })
    }
  })
