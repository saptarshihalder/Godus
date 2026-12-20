import { test, expect } from '@playwright/test'
test('create, move, fly, change gravity and reload a saved world', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => {
    console.log(e.message)
    errors.push(e.message)
  })
  await page.goto('/')
  await page.getByLabel('Next world').click()
  await expect(page.locator('h1')).toHaveText('Ember Reach')
  await page.locator('#prompt').fill('An ice valley at dusk')
  await page.locator('#send').click()
  await expect(page.locator('#viewport canvas')).toBeVisible()
  await expect(page.locator('#status')).toContainText('WebGPU')
  await page.locator('#flight').click()
  await expect(page.locator('#flight')).toHaveText('Walk')
  await page.keyboard.down('w')
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      ),
  )
  await page.keyboard.up('w')
  await page.locator('#prompt').fill('Reverse gravity and make it rain')
  await page.locator('#send').click()
  await expect(page.locator('#prompt')).toHaveValue('')
  await page.locator('#exit').click()
  await expect(page.locator('#notice')).toContainText('Saved')
  await page.reload()
  await page.locator('#library').click()
  await expect(page.locator('.resume')).toContainText('1 edit')
  const world = await page.evaluate(
    async () =>
      new Promise<any>((ok) => {
        const db = indexedDB.open('godus')
        db.onsuccess = () => {
          const r = db.result.transaction('worlds').objectStore('worlds').getAll()
          r.onsuccess = () => ok(r.result[0])
        }
      }),
  )
  expect(world.pose.z).toBeLessThan(8)
  expect(world.events[0].op).toEqual({ gravity: 'reverse', weather: 'rain' })
  await page.locator('.resume').click()
  await expect(page.locator('#flight')).toHaveText('Walk')
  await page.locator('#exit').click()
  expect(errors).toEqual([])
})
test('touch layout and gallery', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByLabel('Moonveil').click()
  await expect(page.locator('h1')).toHaveText('Moonveil')
  await page.locator('#shuffle').click()
  await expect(page.locator('#prompt')).not.toHaveValue('')
  await page.locator('#help').click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
