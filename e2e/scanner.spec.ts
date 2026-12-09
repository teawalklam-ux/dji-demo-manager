import { expect, test } from '@playwright/test'

type ScannerTestState = { attempts: number; requestedWidth: number }
const scannerState = () => (window as Window & { __scannerTest?: ScannerTestState }).__scannerTest

for (const mode of ['barcode', 'mixed']) {
  test(mode + ': opens camera, decodes synthetic EAN-13 and fills result', async ({ page }) => {
    await page.goto('e2e/scanner.html?mode=' + mode)
    await page.getByRole('button', { name: 'Open scanner' }).click()
    await expect.poll(() => page.evaluate(scannerState)).toMatchObject({ attempts: 1, requestedWidth: 1920 })
    await expect(page.getByTestId('barcode')).toHaveText('5901234123457')
  })
  test(mode + ': permissions error can be retried after restoring the viewport', async ({ page }) => {
    await page.goto('e2e/scanner.html?deny=1&mode=' + mode)
    await page.getByRole('button', { name: 'Open scanner' }).click()
    await expect(page.getByText('摄像头权限被拒绝', { exact: false })).toBeVisible()
    await expect(page.locator('#html5-qr-reader')).toHaveCount(0)
    await page.getByRole('button', { name: '重新尝试扫描' }).click()
    await expect.poll(() => page.evaluate(scannerState)).toMatchObject({ attempts: 2, requestedWidth: 1920 })
    await expect(page.getByTestId('barcode')).toHaveText('5901234123457')
  })
}
