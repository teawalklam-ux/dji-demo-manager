import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { emptyCompany, type Catalog } from '../src/pages/documents/catalog'

async function login(page:Page,role:string,granted=false) {
  const user={id:'actor',role,status:'active',display_name:'测试人员'}
  const products=['演示设备','演示配件','演示服务'].map((name,i)=>({
    id:'demo'+i,name,section:'演示',code:'SKU-'+i,cents:10000+i,unit:'件',category:'设备',spec:'测试参数',note:'',source:'测试',
  }))
  const catalog:Catalog=process.env.DOCUMENT_TEST_DATA?JSON.parse(readFileSync(process.env.DOCUMENT_TEST_DATA,'utf8')):{
    date:'',products,companies:['甲公司','乙公司'].map(name=>({...emptyCompany,name})),dock:products.map(p=>({id:p.id,qty:1})),
  }
  await page.addInitScript(user=>localStorage.setItem('sb-db-auth-token',JSON.stringify({
    user,access_token:'replace-local',refresh_token:'replace-local',expires_at:Math.floor(Date.now()/1000)+3600
  })),user)
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.hostname==='127.0.0.1') return route.continue()
    if(url.hostname!=='db.example.invalid') return route.abort()
    const table=url.pathname.split('/').pop()
    const json=table==='user'||table==='profiles'?user:table==='document_access'&&granted?[{user_id:user.id}]
      :table==='document_catalog'?{catalog,revision:1}:table==='user_customers'?[{customer_name:'测试采购单位',customer_contact:'示例'}]:[]
    return route.fulfill({json})
  })
  await page.goto('documents',{waitUntil:'domcontentloaded'})
  return catalog
}

test('blocked without grant, delegated issuer has no import control',async({page})=>{
  test.setTimeout(65000)
  await login(page,'user')
  await expect(page).toHaveURL(/dji-demo-manager\/?$/)
  await expect(page.locator('a[href$="/documents"]')).toHaveCount(0)
  await login(page,'user',true)
  await expect(page.getByRole('heading',{name:'报价与单据'})).toBeVisible()
  await expect(page.getByText('更新资料库')).toHaveCount(0)
})

test('fixed library, compact parties, separate terms and preview drawer',async({page})=>{
  test.setTimeout(60000)
  await page.setViewportSize({width:1440,height:810})
  await login(page,'admin')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const editor=page.getByRole('region',{name:'单据编辑区'})
  const library=page.getByRole('complementary',{name:'资料库'})
  await page.getByLabel('制单日期').fill('2026-11-30')
  await expect(page.getByLabel('报价有效期')).toHaveValue('3m')
  await expect(page.getByText('至 2027-02-28')).toBeVisible()
  await button('报价条款').click()
  await expect(page.getByRole('textbox',{name:'第3条报价条款'})).toHaveValue('交付方式：非实物交付')
  await page.getByRole('textbox',{name:'第4条报价条款'}).fill('付款方式：按合同约定')
  await button('详细报价单').click()
  await expect(page.getByRole('textbox',{name:'第3条报价条款'})).toHaveValue('交付方式：顺丰快递')
  await button('公安报价单').click()
  await expect(page.getByRole('textbox',{name:'第4条报价条款'})).toHaveValue('付款方式：按合同约定')
  await button('收起出具信息').click()
  await expect(page.getByRole('img',{name:'联系人未填写'})).toBeVisible()
  await button('客户').click()
  await button('填入 测试采购单位').dragTo(page.locator('.document-summary .document-slot').first())
  await expect(page.getByRole('img',{name:'联系人已填写'})).toBeVisible()
  await expect(page.getByRole('img',{name:'电话未填写'})).toBeVisible()
  await page.getByLabel('报价有效期').selectOption('1m')
  await button('产品').click()
  await button('填入 大疆机场 4 组合').click()
  await page.getByRole('button',{name:/加入清单/}).click()
  const before=await library.boundingBox()
  const totalBox=await editor.getByText('清单合计').boundingBox()
  expect((await button('报价条款').boundingBox())!.y).toBeGreaterThan(totalBox!.y+totalBox!.height)
  const y=await editor.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop})
  expect(y).toBeGreaterThan(100)
  expect(await library.boundingBox()).toEqual(before)
  await expect(button('预览与导出')).toBeInViewport()
  await button('预览与导出').click()
  const drawer=page.getByRole('dialog')
  await expect(drawer).toHaveAttribute('data-slot','sheet-content')
  await expect(drawer.getByText('4. 付款方式：按合同约定')).toBeVisible()
  await expect(drawer.getByText('6. 报价有效期：1 个月（至 2026-12-30）')).toBeVisible()
  await drawer.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished))})
  await expect(drawer.getByRole('button',{name:'Close'})).toBeInViewport()
  expect((await drawer.boundingBox())!.x).toBeGreaterThan(0)
  expect(await drawer.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0)
  if(!process.env.DOCUMENT_TEST_DATA) await page.screenshot({path:'outputs/preview-quote.png'})
  await page.keyboard.press('Escape')
  await expect(drawer).not.toBeVisible()
  expect(await editor.evaluate(el=>el.scrollTop)).toBe(y)
  await button('报价条款').click()
  await editor.evaluate(el=>{el.scrollTop=0})
  if(!process.env.DOCUMENT_TEST_DATA) await page.screenshot({path:'outputs/compact-quote.png'})
})

test('fill, drag, lock, reorder and issue three formats',async({page})=>{
  test.setTimeout(100000)
  await page.setViewportSize({width:1440,height:1050})
  const catalog=await login(page,'admin')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('客户').click()
  await button('填入 测试采购单位').dragTo(page.locator('.document-slot').filter({hasText:'客户单位'}))
  await expect(page.locator('.document-slot').filter({hasText:'测试采购单位'})).toHaveCount(1)
  await button('公司').click()
  await button('填入 '+catalog.companies[1].name).click()
  await button('锁定出具公司').click()
  await button('填入 '+catalog.companies[0].name).click()
  await expect(button('编辑出具公司')).toBeDisabled()
  await button('产品').click()
  await button('填入 大疆机场 4 组合').click()
  await page.getByRole('button',{name:/加入清单/}).click()
  const [first,second,third]=catalog.dock.map(i=>catalog.products.find(p=>p.id===i.id)!.name)
  await button('锁定'+second).click()
  await expect(button('移除 '+second)).toBeDisabled()
  const rows=page.locator('[data-product]')
  await button('拖动排序 '+third).dragTo(rows.first())
  await expect(rows.first()).toHaveAttribute('data-product',third)
  await expect(rows.nth(1)).toHaveAttribute('data-product',second)
  await expect(rows.last()).toHaveAttribute('data-product',first)
  await button('详细报价单').click()
  for(const width of [1440,1024,375,320]) {
    await page.setViewportSize({width,height:1050})
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if(!process.env.DOCUMENT_TEST_DATA) await page.screenshot({path:'outputs/documents-'+width+'.png'})
  }
  await page.setViewportSize({width:1440,height:1050})
  await button('预览与导出').click()
  for(const [name,ext] of [['Word','docx'],['Excel','xlsx'],['PDF','pdf']]) {
    const waiting=page.waitForEvent('download',{timeout:25000})
    await button(name).click()
    const file=await waiting
    expect(file.suggestedFilename()).toMatch(new RegExp(ext+'$'))
    expect(readFileSync(await file.path()).length).toBeGreaterThan(2000)
    console.log('verified download',ext)
    if(process.env.DOCUMENT_EXPORT_DIR) await file.saveAs(process.env.DOCUMENT_EXPORT_DIR+'/test.'+ext)
  }
})
