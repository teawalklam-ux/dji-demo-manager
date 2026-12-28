import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/auth-context'
import { approvalService } from '@/services/approval.service'
import { getErrorMessage } from '@/lib/errors'
import type { ApprovalRecord } from '@/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

type Decision = 'approved' | 'rejected'

export function ApprovalActions({ record, onProcessed }: {
  record: ApprovalRecord
  onProcessed: () => void
}) {
  const { user, profile, isSuperAdmin } = useAuth()
  const reasonId = useId()
  const [decision, setDecision] = useState<Decision | null>(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const delegated = record.approver_id !== user?.id
  if (!user || profile?.id !== user.id || profile.status !== 'active' || record.acted_at || record.action || (delegated && !isSuperAdmin)) return null

  async function submit(action: Decision) {
    setSaving(true)
    try {
      await approvalService.processApproval(record.request_id, record.id, action, reason.trim())
      setDecision(null)
      setReason('')
      toast.success(action === 'approved' ? '审批通过' : '已拒绝申请')
      onProcessed()
    } catch (error) {
      toast.error(getErrorMessage(error, '审批操作失败'))
    } finally {
      setSaving(false)
    }
  }

  const verb = decision === 'approved' ? '通过' : '拒绝'
  return (
    <>
      <Button size="sm" className="bg-green-600 hover:bg-green-700" disabled={saving}
        onClick={() => delegated ? setDecision('approved') : void submit('approved')}>
        {delegated ? '代审通过' : '通过'}
      </Button>
      <Button size="sm" variant="destructive" disabled={saving} onClick={() => setDecision('rejected')}>
        {delegated ? '代审拒绝' : '拒绝'}
      </Button>
      <Dialog open={decision !== null} onOpenChange={open => {
        if (!open && !saving) { setDecision(null); setReason('') }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{delegated ? '超管审批' : '审批'} · {verb}</DialogTitle>
            <DialogDescription>
              {record.request?.request_number} 第 {record.step_level} 步
              {record.approver?.display_name && ` · 指定审批人 ${record.approver.display_name}`}
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor={reasonId}>{delegated ? '代审原因（必填）' : '拒绝原因（必填）'}</Label>
          <Textarea id={reasonId} value={reason} onChange={event => setReason(event.target.value)}
            disabled={saving} required rows={3} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={saving} onClick={() => { setDecision(null); setReason('') }}>取消</Button>
            <Button variant={decision === 'rejected' ? 'destructive' : 'default'}
              disabled={saving || !reason.trim()} onClick={() => decision && void submit(decision)}>
              确认{verb}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
