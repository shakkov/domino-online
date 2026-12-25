import { expect, test } from '@playwright/test'
import { levelUp, newPlayer } from './player.ts'

test('задания дня и недели: одно можно заменить, вторая замена недоступна', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await page.getByRole('link', { name: 'Задания на сегодня' }).click()
  await expect(page).toHaveURL(/\/quests$/)
  const quests = page.locator('.ql li')
  await expect(quests).toHaveCount(3)
  const [first, second] = [quests.nth(0).locator('.qm b'), quests.nth(1).locator('.qm b')]
  const before = [await first.textContent(), await second.textContent()]
  await quests.nth(0).getByRole('button').click()
  await expect(page.getByText('Задание заменено')).toBeVisible()
  await expect(first).not.toHaveText(before[0] ?? '')
  await expect(second).toHaveText(before[1] ?? '')
  await expect(quests.getByRole('button')).toHaveCount(0)
  await expect(page.getByText('Замена на сегодня использована.')).toBeVisible()

  await page.getByRole('link', { name: 'Неделя' }).click()
  await expect(quests).toHaveCount(5)
  await expect(quests.getByRole('button')).toHaveCount(5)
  await page.reload()
  await expect(quests).toHaveCount(5)
})

test('замена начатого задания спрашивает, а замена из второй вкладки не ломает первую', async ({
  browser,
}) => {
  const { page } = await newPlayer(browser)
  // Начатое задание: настоящего прогресса пришлось бы ждать целую партию.
  await page.route('**/api/progress', async (r) => {
    const response = await r.fetch()
    const progress = await response.json()
    Object.assign(progress.daily.items[1], { questId: 'play', progress: 1, target: 2 })
    await r.fulfill({ response, json: progress })
  })
  await page.goto('/quests')
  const second = page.locator('.ql li').nth(1)
  await expect(second).toContainText('1 из 2')
  await second.getByRole('button').click()
  const dialog = page.getByRole('dialog', { name: 'Заменить задание' })
  await expect(dialog).toContainText('готово 1 из 2')
  await dialog.getByRole('button', { name: 'Оставить' }).click()
  await expect(dialog).toBeHidden()
  await page.unroute('**/api/progress')
  await second.getByRole('button').click()
  // Пока игрок думал, замену потратила другая вкладка.
  const used = await page.request.post('/api/me/quests/replace', {
    data: { period: 'd', slot: 3 },
    headers: { origin: new URL(page.url()).origin },
  })
  expect(used.status()).toBe(200)
  await dialog.getByRole('button', { name: 'Заменить' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Замена на сегодня использована.')).toBeVisible()
})

test('достижения: группы, ступени и скрытые', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 390, height: 844 })
  await page.goto('/quests/achievements')
  // Сначала две группы, остальные и скрытые по кнопке.
  await expect(page.locator('.gh')).toHaveCount(0)
  await expect(page.locator('.ac')).toHaveCount(20)
  await expect(page.getByText('???')).toHaveCount(0)
  await page.getByRole('button', { name: 'Показать ещё' }).click()
  await expect(page.locator('.ac')).toHaveCount(41)
  await expect(page.getByText('???')).toHaveCount(12)
  await page.getByRole('button', { name: 'Нарды', exact: true }).click()
  await expect(page.locator('.ac')).toHaveCount(9)
  await expect(page.getByText('???')).toHaveCount(0)
  await page.getByRole('button', { name: /Нардист/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Ступени достижения' })
  await expect(dialog.locator('.stl li')).toHaveCount(8)
  await expect(dialog.locator('.now')).toContainText('ещё 1')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('уровни: десять званий, в каждом двадцать уровней с наградами', async ({ browser }) => {
  const { page } = await newPlayer(browser, { width: 320, height: 568 })
  await page.goto('/profile')
  await page.locator('.lvc').click()
  await expect(page).toHaveURL(/\/profile\/levels$/)
  await expect(page.getByRole('heading', { name: '1-й уровень, новичок' })).toBeVisible()
  await expect(page.locator('.lvs li')).toHaveCount(20)
  await expect(page.locator('.lvs .next .lnn')).toHaveText('2')
  await page.getByRole('button', { name: /Легенда/ }).click()
  await expect(page.getByRole('heading', { name: 'Легенда, уровни 181–200' })).toBeVisible()
  await expect(page.locator('.lvs li').last()).toContainText('500')
})

test('новый уровень: окно с наградами приходит после партии, уведомления ждут его', async ({ browser }) => {
  const { page } = await newPlayer(browser)
  const level = levelUp(page)
  await page.removeLocatorHandler(level)
  // Партия с ботом даёт мало опыта, поэтому добавляем уровень в ответ сервера.
  await page.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer()
    server.onMessage((frame) => {
      const text = String(frame)
      if (!text.startsWith('42["progress:updated"')) return ws.send(frame)
      const [name, data] = JSON.parse(text.slice(2))
      Object.assign(data, {
        levelBefore: 14,
        levelAfter: 15,
        items: [{ kind: 'checkers', id: 'compass' }],
        achievements: [{ series: 'games', tier: 3, target: 50, coins: 50, xp: 80 }],
      })
      ws.send(`42${JSON.stringify([name, data])}`)
    })
  })
  await page.reload()
  await page.getByRole('button', { name: /Партия с ботом/ }).click()
  await expect(page.locator('.bone').first()).toBeVisible()
  await expect(page.getByRole('status').getByText('Начинаем через')).toBeHidden()
  await page.getByRole('button', { name: 'Сдаться' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()
  await expect(level).toContainText('15-й уровень')
  await expect(level).toContainText('Шашки «Компас»')
  const award = page.locator('.toast.ach')
  await expect(award).toBeHidden()
  await level.getByRole('button', { name: 'Дальше' }).click()
  await expect(award).toContainText('За столом, ступень 3')
  await expect(page.getByRole('dialog', { name: 'Итог партии' })).toBeVisible()
})
