import { expect, test } from '@playwright/test'
import { newPlayer, PASSWORD } from './player.ts'

test('забытый пароль: вход по нику, код восстановления, новый код в настройках', async ({ browser }) => {
  const { page, nickname, code } = await newPlayer(browser)
  await page.goto('/profile/settings')
  await page.getByRole('button', { name: 'Выйти' }).click()
  // В настройках тоже есть поле «Ник»: ждём сам экран входа.
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible()
  await page.getByLabel('Ник', { exact: true }).fill(nickname)
  await page.getByLabel('Пароль', { exact: true }).fill('not-the-password')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByText('Ник или пароль не подошли')).toBeVisible()

  await page.getByRole('link', { name: 'Забыли пароль?' }).click()
  await expect(page.getByLabel('Ник', { exact: true })).toHaveValue(nickname)
  await page.getByLabel('Код восстановления').fill(code.toLowerCase())
  await page.getByLabel('Новый пароль', { exact: true }).fill('seven-red-lamps')
  await page.getByRole('button', { name: 'Сменить пароль и войти' }).click()
  await expect(page.getByRole('heading', { name: 'Новый код восстановления' })).toBeVisible()
  await expect(page.locator('.rc')).not.toHaveAttribute('aria-label', `Код восстановления ${code}`)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Продолжить' }).click()

  await expect(page.getByRole('button', { name: 'Найти соперника' })).toBeVisible()
  await expect(page.getByText('Создайте код восстановления.')).toBeHidden()
  await page.goto('/profile/settings')
  await page.getByRole('button', { name: 'Сменить', exact: true }).click()
  await page.getByLabel('Старый пароль').fill('seven-red-lamps')
  await page.getByLabel('Новый пароль', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Сменить' }).last().click()
  await expect(page.getByText('Пароль сохранён')).toBeVisible()
  await expect(page.locator('.rc')).toBeVisible()
  await page.getByRole('button', { name: 'Код сохранён' }).click()
  await page.getByRole('button', { name: 'Создать новый' }).click()
  await page.getByLabel('Пароль для подтверждения').fill(PASSWORD)
  await page.getByRole('button', { name: 'Создать код' }).click()
  await expect(page.locator('.rc')).toBeVisible()
  // Код ещё не подтверждён: в лобби об этом напоминаем.
  await page.goto('/lobby')
  await expect(page.getByText('Создайте код восстановления.')).toBeVisible()
})

test('«Назад» не показывает код и не возвращает к выбору аватара', async ({ browser }) => {
  const { page, nickname } = await newPlayer(browser)
  await page.goBack().catch(() => null)
  await expect(page.getByRole('heading', { name: 'Выберите аватар' })).toBeHidden()
  await page.goto('/profile/settings')
  await page.getByRole('button', { name: 'Сменить', exact: true }).click()
  await page.getByLabel('Новый пароль', { exact: true }).fill('football2024')
  await page.getByLabel('Старый пароль').fill(PASSWORD)
  await page.getByRole('button', { name: 'Сменить' }).last().click()
  await expect(page.getByText('Слишком простой пароль')).toBeVisible()
  await page.getByRole('button', { name: 'Отмена' }).click()
  await page.getByRole('button', { name: 'Выйти' }).click()
  await expect(page.getByRole('heading', { name: 'Вход' })).toBeVisible()

  // Регистрация, уход с экрана кода по логотипу, выход и «Назад».
  await page.goto('/signup')
  await page.getByLabel('Ник', { exact: true }).fill(`${nickname}_2`.slice(-16))
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD)
  await page.getByRole('checkbox').check()
  await expect(page.getByText('Свободен.')).toBeVisible()
  await page.getByRole('button', { name: 'Создать аккаунт' }).click()
  await expect(page.locator('.rc')).toBeVisible()
  await page.getByRole('link', { name: 'Дубль' }).first().click()
  await expect(page.locator('.rc')).toBeHidden()
  for (let i = 0; i < 3; i++) {
    await page.goBack().catch(() => null)
    await page.waitForTimeout(300)
    await expect(page.locator('.rc')).toBeHidden()
  }
})

test('дверь на главной ведёт к регистрации и запоминает игру', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Нарды' }).first().click()
  await expect(page.getByRole('heading', { name: 'Регистрация' })).toBeVisible()
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('domino-settings') ?? '{}').state.game,
  )
  expect(saved).toBe('nardy')
})
