import { expect, test } from '@playwright/test'
import { newPlayer } from './player.ts'

test('ждут в разных играх: каждый видит, где соперник, и переходит к нему', async ({ browser }) => {
  const [a, b] = await Promise.all([newPlayer(browser), newPlayer(browser, { width: 375, height: 667 })])
  // Ставка, которую не берут другие проверки: они идут одновременно на том же сервере.
  await a.page.goto('/search?game=domino&stake=1000')
  await b.page.goto('/search?game=nardy&stake=1000')
  await expect(a.page.getByRole('link', { name: /^Нарды, ставка 1/ })).toBeVisible()
  const go = b.page.getByRole('link', { name: /^Домино, ставка 1/ })
  await expect(go).toBeInViewport()
  if (process.env.SHOT) {
    await a.page.screenshot({ path: `${process.env.SHOT}-d.png` })
    await b.page.screenshot({ path: `${process.env.SHOT}-m.png` })
    await b.page.waitForTimeout(31_000)
    await b.page.screenshot({ path: `${process.env.SHOT}-slow.png`, fullPage: true })
  }
  await go.click()
  for (const { page } of [a, b]) await expect(page).toHaveURL(/\/match\//)
})
