import { expect, test, type Page } from '@playwright/test'

async function mock(page: Page, role: string, dense = false) {
  const profile = {id:'actor',role,status:'active',display_name:'测试人员',department:'产品研发部'}
  const request = {id:'demo',requester_id:'actor',requester:profile,request_number:'TEST-2026-00000000000000001',
    status:'pending',borrow_type:'test',request_items:[],approval_records:[],created_at:'2026-12-01',
    expected_borrow_date:'2026-12-02',expected_return_date:'2026-12-10',purpose:'户外环境测试'.repeat(18)}
  await page.addInitScript(user => localStorage.setItem('sb-db-auth-token',JSON.stringify({
    user, access_token:'replace-local',refresh_token:'replace-local',expires_at:Math.floor(Date.now()/1000)+3600
  })),profile)
  let fail = false
  await page.route('**/*',async route => {
    const url = new URL(route.request().url())
    if (url.port==='4178') return route.continue()
    if (url.hostname!=='db.example.invalid') return route.abort()
    const table = url.pathname.split('/').pop()
    if (fail && ['operations_health','approval_records','borrow_requests','current_approval_rows'].includes(table!))
      return route.fulfill({status:403,json:{message:'unavailable'}})
    const queue = {pending:8,failed:2,reason:'连接超时',last:'2026-12-01T10:00:00Z'}
    const json = table==='user'||table==='profiles' ? profile : table==='borrow_requests' ? request
      : table==='current_approval_rows' && dense ? Array.from({ length:21 }, (_,i)=>({
        id:'approval-'+i,request_id:'req-'+i,step_level:1,approver_id:'other',action:null,acted_at:null,
        request:{...request,request_number:'TEST-ROW-'+i}
      }))
      : table==='operations_health' ? {checked:queue.last,inventory:true,enabled:true,
        receipt:{time:queue.last,total:5,channel:'delivered',inbox:'recorded'},
        reservation:{...queue,sent:5,partial:1},archive:{...queue,late:1}} : []
    await route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}})
  })
  return (value:boolean)=>{ fail=value }
}

test('admin screens',async ({page})=>{
  test.setTimeout(70000)
  const fail = await mock(page,'admin')
  for (const [path,label] of [['approval/queue','暂无待审批申请'],['borrow/requests/demo','TEST-2026-00000000000000001'],['admin/operations','企微已接收']]) {
    await page.goto(path)
    await expect(page.getByText(label).first()).toBeVisible()
    for (const width of [1280,360,390]) {
      await page.setViewportSize({width,height:840})
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({path:'outputs/after-'+path.split('/').pop()+'-'+width+'.png',fullPage:true})
    }
    if (path==='admin/operations') {
      fail(true)
      await page.getByRole('button',{name:'刷新',exact:true}).click()
      await expect(page.getByRole('alert').first()).toBeVisible()
      fail(false)
      await page.getByRole('button',{name:'重试',exact:true}).press('Enter')
      await expect(page.getByText(label).first()).toBeVisible()
    }
  }
})

for (const role of ['user','approver','admin','super_admin']) {
  test(role+' menu and direct routes',async ({page})=>{
    test.setTimeout(30000)
    await mock(page,role)
    await page.goto('approval/queue')
    await expect(page.getByText('暂无待审批申请')).toBeVisible()
    await expect(page.locator('a[href$="/admin/operations"]')).toHaveCount(role.includes('admin') ? 1 : 0)
    await expect(page.locator('a[href$="/admin/settings"]')).toHaveCount(role==='super_admin' ? 1 : 0)
    await page.goto('admin/operations')
    if (role.includes('admin')) await expect(page.getByText('企微已接收')).toBeVisible()
    else await expect(page).toHaveURL(/dji-demo-manager\/?$/)
  })
}

for (const role of ['admin','super_admin']) {
  test(role+' current step, pagination and retry',async ({page})=>{
    test.setTimeout(35000)
    const fail = await mock(page,role,true)
    await page.setViewportSize({width:360,height:840})
    await page.goto('approval/queue')
    await expect(page.getByText('TEST-ROW-0',{exact:true})).toBeVisible()
    await expect(page.getByRole('button',{name:'代审通过'})).toHaveCount(role==='admin'?0:20)
    await page.screenshot({path:'outputs/dense-'+role+'.png'})
    await page.getByRole('button',{name:'下一页'}).click()
    await expect(page.getByText('TEST-ROW-20',{exact:true})).toBeVisible()
    if (role==='super_admin') {
      await page.getByRole('button',{name:'代审通过'}).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
    }
    fail(true)
    await page.reload()
    await expect(page.getByText('审批队列加载失败')).toBeVisible()
    fail(false)
    await page.getByRole('button',{name:'重试'}).press('Enter')
    await expect(page.getByText('TEST-ROW-0',{exact:true})).toBeVisible()
  })
}
