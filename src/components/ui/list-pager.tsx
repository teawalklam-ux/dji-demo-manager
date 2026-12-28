import { Button } from './button'

export function ListPager({ page, total, size, onChange }: {
  page: number; total: number; size: number; onChange: (page: number) => void
}) {
  const pages = Math.ceil(total / size)
  if (pages < 2) return null
  return <nav aria-label="列表分页" className="flex flex-wrap items-center justify-between gap-2 border-t p-4">
    <p aria-live="polite" className="text-sm tabular-nums text-muted-foreground">第 {page} / {pages} 页</p>
    <div className="flex gap-2">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={()=>onChange(page-1)}>上一页</Button>
      <Button variant="outline" size="sm" disabled={page >= pages} onClick={()=>onChange(page+1)}>下一页</Button>
    </div>
  </nav>
}
