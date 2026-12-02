import type { BorrowRecordStatus } from '@/types'

const shanghaiDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
})
const labels = {
  reserved: { label: '预定', color: 'bg-violet-100 text-violet-800' },
  active: { label: '借用中', color: 'bg-blue-100 text-blue-800' },
  dueToday: { label: '今日应还', color: 'bg-amber-100 text-amber-800' },
  overdue: { label: '逾期', color: 'bg-red-100 text-red-800' },
  returned: { label: '已归还', color: 'bg-green-100 text-green-800' },
  transferred: { label: '已转借', color: 'bg-amber-100 text-amber-800' },
  revoked: { label: '已撤销', color: 'bg-orange-100 text-orange-800' },
}

export function getBorrowPeriodStatus(record: {
  status: BorrowRecordStatus | 'reserved'
  due_date: string
  overdue_days?: number
}, now = new Date()) {
  const storedDays = record.overdue_days || 0
  if (record.status !== 'active' && record.status !== 'overdue') {
    return { ...labels[record.status], overdueDays: storedDays }
  }

  const today = shanghaiDate.format(now)
  const elapsed = (Date.parse(today) - Date.parse(record.due_date)) / 86_400_000
  if (!Number.isFinite(elapsed)) return { ...labels[record.status], overdueDays: storedDays }
  const state = elapsed > 0 ? 'overdue' : elapsed === 0 ? 'dueToday' : 'active'
  return { ...labels[state], overdueDays: Math.max(0, elapsed) }
}
