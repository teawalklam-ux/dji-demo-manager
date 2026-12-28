import { readFileSync } from 'node:fs'
import * as XLSX from 'xlsx'
import { expect, test } from '@playwright/test'

test('inventory through app navigation', async ({ page }) => {
  test.setTimeout(45000)
  const profile = { id: 'demo', display_name: '测试管理员', role: 'super_admin', status: 'active' }
  const rows = Array.from({ length: 105 }, (_, i) => ({
    id: String(i), name: '测试样机 · 超长产品名称无人机专业版 ' + i,
    barcode: 'DJI-' + String(105-i).padStart(3,'0'), model: 'M30', status: 'in_stock',
    display_status: 'in_stock', category: {name:'无人机'}, location: '一号柜'
  }))
  await page.addInitScript(() => sessionStorage.setItem('dji-local-demo-session','1'))
  let fail = false
  let empty = false
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.port === '4178') return route.continue()
    if (url.port !== '5176') return route.abort()
    const params = url.searchParams
    const size = Number(params.get('page_size'))
    const start = (Number(params.get('page'))-1)*size
    if (url.pathname === '/items' && fail) return route.abort()
    const matches = empty ? [] : rows.filter(r=>r.barcode.includes(params.get('search') || ''))
    if (params.get('sort') === 'barcode') matches.sort((a,b)=>a.barcode.localeCompare(b.barcode))
    const json = url.pathname === '/auth/session' ? {user:profile,profile}
      : url.pathname === '/items' ? {data:matches.slice(start,start+size),count:matches.length}
      : url.pathname.includes('unread') ? 0 : []
    await route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}})
  })
  for (const width of [360,390,1280]) {
    await page.setViewportSize({width,height:820})
    await page.goto('items')
    await expect(page.getByText('DJI-105').filter({visible:true}).first()).toBeVisible()
    await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))))
    await page.screenshot({path:'outputs/after-'+width+'.png'})
    if (width === 360) {
      await page.getByLabel('样机排序').selectOption('barcode:asc')
      await expect(page.getByText('DJI-001').filter({visible:true})).toBeVisible()
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await page.getByRole('button',{name:'下一页'}).click()
  await expect(page.getByText('DJI-055').first()).toBeVisible()
  await page.getByRole('button',{name:/条码，/}).press('Enter')
  await expect(page.getByText('DJI-001').first()).toBeVisible()
  await page.getByRole('button',{name:'下一页'}).click()
  await expect(page.getByText('DJI-051').first()).toBeVisible()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button',{name:'导出'}).click()
  const book = XLSX.read(readFileSync(await (await downloaded).path()))
  const data = XLSX.utils.sheet_to_json<{条码:string}>(book.Sheets[book.SheetNames[0]])
  expect(data.map(r=>r.条码)).toEqual(rows.map(r=>r.barcode).reverse())
  const search = page.getByLabel('搜索样机')
  await page.setViewportSize({width:360,height:820})
  await search.fill('missing')
  await expect(page.getByText('没有符合条件的样机')).toBeVisible()
  await page.screenshot({path:'outputs/empty.png'})
  fail = true
  await search.fill('DJI-103')
  await expect(page.getByText('样机加载失败')).toBeVisible()
  await page.screenshot({path:'outputs/retry.png'})
  fail = false
  await page.getByRole('button',{name:'重试',exact:true}).press('Enter')
  await expect(page.getByText('DJI-103').filter({visible:true})).toBeVisible()
  empty = true
  await search.clear()
  await expect(page.getByText('暂无样机数据')).toBeVisible()
  await page.screenshot({path:'outputs/empty-database.png'})
})
