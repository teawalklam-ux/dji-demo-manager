import { test, expect } from '@playwright/test'

test('workspace cards, filters, dates and controls fit at phone, tablet and desktop sizes',async({page})=>{
  test.setTimeout(220000)
  const profile={id:'actor',role:'super_admin',status:'active',display_name:'测试管理员',department:'产品研发部'}
  const long='TEST-DEVICE-'+'ABC123'.repeat(12)
  const request={id:'demo',requester_id:profile.id,requester:profile,request_number:long,
    status:'pending',borrow_type:'test',request_items:[],approval_records:[],created_at:'2026-12-01',
    expected_borrow_date:'2026-12-02',expected_return_date:'2026-12-10',purpose:long}
  await page.addInitScript(user=>localStorage.setItem('sb-db-auth-token',JSON.stringify({
    user,access_token:'replace-local',refresh_token:'replace-local',expires_at:Math.floor(Date.now()/1000)+3600
  })),profile)
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.hostname==='127.0.0.1')return route.continue()
    if(url.hostname!=='db.example.invalid')return route.abort()
    const table=url.pathname.split('/').pop()
    const single=route.request().headers().accept?.includes('object')
    const json=table==='user'?profile:table==='profiles'?(single?profile:[profile])
      :table==='borrow_requests'?(single?request:[request])
      :table==='user_customers'?[{id:'customer',customer_name:long,customer_contact:'测试联系人',created_at:'2026-12-01',user:profile}]
      :table==='current_approval_rows'?[{id:'approval',request_id:'demo',step_level:1,approver_id:profile.id,action:null,request}]
      :[]
    return route.fulfill({json})
  })
  const failures:string[]=[]
  const paths=['reports','admin/system-logs','borrow/apply','borrow/my-requests','borrow/requests/demo','approval/queue',
    'admin/customers','admin/request-history','admin/categories','admin/approval-chains','admin/users','admin/settings',
    'admin/request-cleanup','items/new','items','./']
  for(const path of paths){
    await page.goto(path,{waitUntil:'domcontentloaded'})
    await expect(page.locator('main h1').first(),path).toBeVisible({timeout:15000})
    expect(new URL(page.url()).pathname.endsWith(path==='./'?'/':path)).toBeTruthy()
    for(const width of [320,375,430,768,1024,1280,1536]){
      await page.setViewportSize({width,height:812})
      await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
      const problems=await page.locator('main').evaluate(main=>{
        const problems:string[]=[]
        if(document.documentElement.scrollWidth>innerWidth+1||main.scrollWidth>main.clientWidth+1)problems.push('content '+main.scrollWidth+'/'+main.clientWidth)
        for(const el of main.querySelectorAll<HTMLElement>('time,input[type=date],[data-slot=card],button')){
          if(!el.offsetWidth||el.closest('table,[data-slot=table-container]'))continue
          const box=el.getBoundingClientRect()
          const label=el.tagName+' '+(el.textContent||el.id).trim().slice(0,14)
          if(el.tagName==='TIME'&&box.height>parseFloat(getComputedStyle(el).lineHeight)+1)problems.push(label+' wrapped')
          if(el.tagName==='INPUT'&&box.width<145)problems.push(label+' narrow')
          if(el.scrollWidth>el.clientWidth+2&&getComputedStyle(el).overflowX==='visible')problems.push(label+' overflow')
          const next=el.nextElementSibling
          if(!next?.matches('button,[data-slot=card]')||!next.getClientRects().length)continue
          const b=next.getBoundingClientRect()
          if(Math.min(box.right,b.right)>Math.max(box.left,b.left)+2 && Math.min(box.bottom,b.bottom)>Math.max(box.top,b.top)+2)problems.push(label+' overlap')
        }
        return problems
      })
      if(problems.length)failures.push(path+' '+width+' '+problems.join(', '))
    }
  }
  expect(failures).toEqual([])
})
