import { expect, test } from '@playwright/test'
import { addCoins, newPlayer } from './player.ts'

const SIZES = [
  [320, 568],
  [390, 664],
  [667, 331],
  [844, 390],
] as const

test('на боку итог партии открывается с результата', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 667, height: 331 })
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page.locator('.bone')).toHaveCount(7)
  await expect(page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await page.getByRole('button', { name: 'Сдаться' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  const title = page.getByRole('dialog', { name: 'Итог партии' }).getByRole('heading').first()
  await expect(title).toBeInViewport({ ratio: 1 })
})

test('мелкое место для кости ловит палец рядом, длинный ник не заходит на часы', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const played: string[] = []
  // Подменяем стол: короткая цепочка 5–5 5–3 3–6 и рука, где 6–5 подходит к обоим концам.
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((frame) => {
      const [, id, body] = /^42(\d+)(\["match:play".*)$/s.exec(String(frame)) ?? []
      if (!id || !body) return server.send(frame)
      played.push(JSON.parse(body)[1].end)
      ws.send(`43${id}[{"ok":false,"code":"RATE_LIMITED"}]`)
    })
    server.onMessage((frame) => {
      const text = String(frame)
      if (!/^42\["match:(state|found)"/.test(text)) return ws.send(frame)
      const [name, data] = JSON.parse(text.slice(2))
      if (name === 'match:found') data.opponent.nickname = 'W'.repeat(16)
      else {
        const chain = ['5-5', '5-3', '6-3'].map((tile, i) => ({
          tile,
          left: [5, 5, 3][i],
          right: [5, 3, 6][i],
        }))
        const legal = ['left', 'right'].map((end) => ({ type: 'play', tile: '6-5', end }))
        const hand = ['6-5', '1-0', '1-1', '2-0', '2-1', '2-2', '3-0']
        Object.assign(data, {
          chain,
          hand,
          legal,
          opening: '5-5',
          turn: data.you,
          ends: { left: 5, right: 6 },
        })
        data.clock.turnEndsAt = data.clock.serverNow + 120_000
      }
      ws.send(`42${JSON.stringify([name, data])}`)
    })
  })
  await page.reload()
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  const bone = page.locator('[data-bone="6-5"]')
  await expect(bone).toBeEnabled()
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    const [name, clock] = [page.locator('.pl .rv').first(), page.locator('.pl .tm').first()]
    const [a, b] = [await name.boundingBox(), await clock.boundingBox()]
    expect((a?.x ?? 0) + (a?.width ?? 0)).toBeLessThanOrEqual(b?.x ?? 0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    for (const end of ['left', 'right']) {
      // Новый снимок с сервера снимает выбор в любой миг, поэтому выбираем и нажимаем заново, пока ход не уйдёт.
      const before = played.length
      await expect(async () => {
        if (played.length > before) return
        if (!(await page.locator('.bone.sel').count())) await bone.click({ timeout: 1_000 })
        const spot = await page.locator(`svg:visible [data-end="${end}"]`).boundingBox({ timeout: 1_000 })
        if (!spot) throw new Error('Место не видно')
        // На 20 px в сторону от середины: сам прямоугольник бывает уже.
        const wide = spot.width > spot.height
        await page.mouse.click(
          spot.x + spot.width / 2 + (wide ? 0 : 20) * (end === 'left' ? -1 : 1),
          spot.y + spot.height / 2 + (wide ? 20 : 0),
        )
        await expect.poll(() => played.length, { timeout: 1_000 }).toBeGreaterThan(before)
      }).toPass({ timeout: 15_000 })
      expect(played.at(-1)).toBe(end)
      await expect(bone).toBeEnabled()
    }
  }
  expect(played).toEqual(SIZES.flatMap(() => ['left', 'right']))
})

test('вкладки листаются вбок и не сдвигаются по вертикали', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 320, height: 568 })
  for (const path of ['/profile/history', '/profile/settings', '/rules']) {
    await page.goto(path)
    const tabs = page.locator('.sub').first()
    await expect(tabs).toBeVisible()
    expect(await tabs.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0)
  }
  // Три вкладки на 320 помещаются целиком. Листаться они начинают, когда места ещё меньше.
  await page.setViewportSize({ width: 260, height: 568 })
  await page.goto('/profile/history')
  const tabs = page.locator('.sub').first()
  expect(await tabs.evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0)
  const box = await tabs.boundingBox()
  if (!box) throw new Error('нет вкладок')
  await page.mouse.move(box.x + 100, box.y + 20)
  await page.mouse.wheel(60, 0)
  await expect.poll(() => tabs.evaluate((e) => e.scrollLeft)).toBeGreaterThan(0)
})

test('нижнее меню на телефоне уступает место клавиатуре и возвращается', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 664 })
  const state = await page.context().storageState()
  const context = await browser.newContext({
    storageState: state,
    viewport: { width: 390, height: 664 },
    hasTouch: true,
    isMobile: true,
  })
  const phone = await context.newPage()
  await phone.goto('/lobby')
  const tabs = phone.locator('nav.tabs')
  await expect(tabs).toBeVisible()
  await phone.locator('.st', { hasText: 'Своя' }).tap()
  await expect(phone.locator('.oi input')).toBeFocused()
  await expect(tabs).toBeHidden()
  await phone.locator('.oi input').fill('137')
  await phone.locator('.oi input').blur()
  await expect(tabs).toBeVisible()
  await phone.getByRole('button', { name: 'Найти соперника' }).tap()
  await expect(phone.getByRole('heading', { name: 'Ищем соперника' })).toBeVisible()
  await context.close()
})

test('фон стола и наборы монет на маленьких экранах: ничего не срезано и числа в одну строку', async ({
  browser,
}) => {
  const { page } = await newPlayer(browser)
  await addCoins(page, 4_000)
  await page.goto('/wallet')
  const numbers = page.locator('.cpk span b')
  await expect(numbers).toHaveCount(5)
  for (const width of [320, 340, 360, 390, 768]) {
    await page.setViewportSize({ width, height: 640 })
    const lines = await numbers.evaluateAll((all) =>
      all.map((b) => {
        const text = document.createRange()
        text.selectNodeContents(b)
        const own = text.getBoundingClientRect()
        const button = b.closest('li')?.querySelector('button')?.getBoundingClientRect()
        const beside = button && own.top < button.bottom && own.bottom > button.top
        return { lines: text.getClientRects().length, over: beside ? own.right > button.left : false }
      }),
    )
    expect(lines, `ширина ${width}`).toEqual(Array(5).fill({ lines: 1, over: false }))
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }

  await page.goto('/lobby')
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await page.getByRole('button', { name: 'Фон стола' }).click()
  const panel = page.getByRole('dialog', { name: 'Фон стола' })
  const cards = panel.locator('.fc')
  await expect(cards).toHaveCount(6)
  // С выбранным фоном под карточками больше строк: на «Асфальт» монет хватает, на «Орех» нет.
  for (const felt of ['Асфальт', 'Орех']) {
    await page.setViewportSize({ width: 390, height: 844 })
    await cards.filter({ hasText: felt }).click()
    await expect(panel.getByText(/^(Купить «Асфальт» за|Не хватает)/)).toBeVisible()
    for (const [width, height] of [...SIZES, [568, 320], [800, 360], [932, 430]] as const) {
      await page.setViewportSize({ width, height })
      const cut = await cards.evaluateAll((all) =>
        all
          .filter((card) => {
            const bottom = (el: Element | null) => el?.getBoundingClientRect().bottom ?? 0
            const art = bottom(card.querySelector('.ft svg')) > bottom(card.querySelector('.ft')) + 0.5
            // Под текстом у карточки поле не меньше 8 точек.
            const text = [...card.querySelectorAll('.fn, .fn *')].some(
              (el) => bottom(el) > bottom(card) - 7.5,
            )
            return art || text
          })
          .map((card) => card.textContent),
      )
      expect(cut, `экран ${width}×${height}`).toEqual([])
      if (width < height) continue
      // На боку: один ряд, всё без прокрутки по вертикали, а над панелью виден стол с примеряемым фоном.
      const tops = await cards.evaluateAll((all) => all.map((card) => card.getBoundingClientRect().top))
      expect(new Set(tops).size, `экран ${width}×${height}`).toBe(1)
      expect(await panel.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
      const [table, sheet] = [await page.locator('.tbl').boundingBox(), await panel.boundingBox()]
      expect((sheet?.y ?? 0) - (table?.y ?? 0), `стол на ${width}×${height}, ${felt}`).toBeGreaterThan(10)
    }
  }
})
