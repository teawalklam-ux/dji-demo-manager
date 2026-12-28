import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { APP_VERSION } from '@/lib/version'
import { supabase } from '@/lib/supabase'
import contract from '../../../ops/release-contract.json'
import { backendProblems } from '@/lib/backend-contract.mjs'

type Queue = { pending: number; failed: number; reason: string | null; last: string | null }
type Health = {
  checked: string; inventory: boolean; enabled: boolean | null
  schedule?: {active: boolean | null; success: string | null; failed: string | null}
  receipt?: {time: string; total: number; channel: string; inbox: string}
  reservation: Queue & { partial: number; sent: number }
  archive: Queue & { late: number }
}
const labels: Record<string,string> = {
  no_recipients: '无应发', disabled: '渠道关闭', unconfigured: '未配置渠道', settings_error: '设置读取失败',
  failed: '失败', delivered: '企微已接收', job_error: '任务执行失败', recorded: '已写入', unknown: '待核验',
}
const date = (value?: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '暂无记录'

function Summary({title, rows}: {title:string; rows: [string,string | number][]}) {
  return <Card className="min-w-0">
    <CardHeader className="border-b gap-0 p-4 sm:px-4"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
    <CardContent className="p-4 sm:px-4"><dl className="space-y-3 text-sm">
      {rows.map(([key,value]) => <div key={key} className="flex justify-between gap-4">
        <dt className="shrink-0 text-muted-foreground">{key}</dt>
        <dd className={'min-w-0 break-words text-right font-medium tabular-nums ' + (key === '失败' && Number(value)>0 ? 'text-destructive' : '')}>{value}</dd>
      </div>)}
    </dl></CardContent>
  </Card>
}

export default function OperationsPage() {
  const [attempt, retry] = useState(0)
  const [health, setHealth] = useState<Health | null>()
  const [contractState, setContractState] = useState('待核验')
  useEffect(() => {
    let live = true
    setHealth(undefined)
    supabase.rpc('operations_health').then(({data,error}) => {
      if (live) setHealth(error || !data ? null : data)
    }, () => { if (live) setHealth(null) })
    return () => { live = false }
  }, [attempt])
  const {reservation,archive,receipt,schedule} = health || {}
  return <div className="hm-page space-y-4 sm:space-y-6">
    <header className="flex items-center justify-between gap-4 border-b pb-4">
      <h1 className="hm-page-title">运维概览</h1>
      <Button variant="outline" disabled={health === undefined} onClick={()=>retry(attempt+1)}>
        {health === null ? '重试' : '刷新'}
      </Button>
    </header>
    {health === undefined ? <p role="status">正在读取队列…</p>
      : !health || !reservation || !archive ? <p role="alert">运维数据加载失败</p> :
      <>
        <p className="text-sm text-muted-foreground">更新于 {date(health.checked)}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <Summary title="预约通知" rows={[
            ['等待或处理中',reservation.pending],['失败',reservation.failed],['部分送达',reservation.partial],
            ['失败原因',reservation.reason || '—'],['近 24 小时送达',reservation.sent],['最近投递',date(reservation.last)],
          ]}/>
          <Summary title="逾期催还" rows={[
            ['定时任务',schedule?.active == null ? '待核验' : schedule.active ? '已启用' : '已暂停'],
            ['最近调度成功',date(schedule?.success)],['最近调度失败',date(schedule?.failed)],
            ['当前企微开关',health.enabled == null ? '待核验' : health.enabled ? '开启' : '关闭'],
            ['最近回执',date(receipt?.time)],['应发记录',receipt && receipt.channel !== 'job_error' ? receipt.total : '—'],
            ['企微',labels[receipt?.channel || 'unknown']],['站内',labels[receipt?.inbox || 'unknown']],
          ]}/>
          <Summary title="归还照片归档" rows={[
            ['等待或处理中',archive.pending],['超一小时可重试',archive.late],['失败',archive.failed],
            ['失败原因',archive.reason || '—'],['最近校验通过',date(archive.last)],
          ]}/>
          <div className="space-y-3">
            <Summary title="版本核验" rows={[
              ['当前前端','v'+APP_VERSION],['列表 RPC',health.inventory ? '已安装' : '缺失'],
              ['DB / Edge 快照',contractState],
            ]}/>
            <label className="block text-sm">选择发布元数据 JSON（仅本机校验）
              <input className="mt-2 block w-full rounded-md border p-2 file:mr-3 file:rounded file:bg-muted file:px-3 file:py-2" type="file" accept=".json" onChange={async event=>{
                const file = event.target.files?.[0]
                if (!file) return
                try {
                  if (file.size > 500000) throw Error()
                  const errors = backendProblems(contract, JSON.parse(await file.text()))
                  setContractState(errors.length ? errors.join(' · ') : '符合当前前端要求')
                } catch { setContractState('快照格式错误') }
              }}/>
            </label>
          </div>
        </div>
      </>}
  </div>
}
