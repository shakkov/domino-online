import { expect, test } from '@playwright/test'
import { newPlayer } from './player.ts'

// Нужна сборка и сервер с адресами из ads-link.spec.ts, но без ADS_ENABLED: реклама настроена и выключена.
for (const [width, height] of [
  [1280, 800],
  [320, 640],
] as const)
  test(`ширина ${width}: реклама выключена, кнопки на месте`, async ({ browser }) => {
    const { page } = await newPlayer(browser, { width, height })
    const foreign: string[] = []
    const errors: string[] = []
    page.context().on('request', (r) => {
      if (r.url().startsWith('http') && new URL(r.url()).host !== new URL(page.url()).host)
        foreign.push(r.url())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    // Согласие, данное до выключения, ничего не загружает.
    await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('domino-settings') ?? '{"state":{},"version":0}')
      Object.assign(saved.state, { adCode: true, adConsent: 'personal' })
      localStorage.setItem('domino-settings', JSON.stringify(saved))
    })
    const answer = await page.goto('/lobby')
    expect(answer?.headers()['content-security-policy']).not.toContain('strict-dynamic')
    await expect(page.getByRole('heading', { name: 'Во что сыграем?' })).toBeVisible()
    await page.getByRole('button', { name: /Партия с ботом/ }).click()
    await expect(page).toHaveURL(/\/match\//)
    await expect(page.getByRole('status').getByText('Начинаем через')).toBeHidden()
    await page.getByRole('button', { name: 'Сдаться' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Сдаться' }).click()

    const result = page.getByRole('dialog', { name: 'Итог партии' })
    const button = result.getByRole('button', { name: 'Открыть сайт рекламодателя' })
    await expect(button).toBeDisabled()
    await expect(button).toHaveAccessibleDescription(/Скоро/)
    await result.getByText('Скоро.').scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${test.info().outputDir}/result-${width}.png` })
    await button.click({ force: true })
    await expect(result).toBeVisible()
    await result.getByRole('link', { name: 'В лобби' }).click()
    await expect(page).toHaveURL(/\/lobby/)
    await expect(page.getByRole('dialog', { name: 'Реклама и cookies' })).toHaveCount(0)

    await page.goto('/profile/settings')
    await page.getByRole('link', { name: 'Настроить' }).click()
    await expect(page.getByText('Сейчас реклама выключена')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      0,
    )
    await page.screenshot({ path: `${test.info().outputDir}/settings-${width}.png`, fullPage: true })
    expect(page.context().pages()).toHaveLength(1)
    expect([foreign, errors]).toEqual([[], []])
  })
