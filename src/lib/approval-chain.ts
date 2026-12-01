import type { ApprovalChain, ApprovalRecord } from '@/types'

export function getApprovalActorLabel(record: ApprovalRecord): string {
  const assigned = record.approver?.display_name || '待配置审批人'
  return record.override_actor_id
    ? `超管审批 · ${record.override_actor_name || record.override_actor_id}（原审批人：${assigned}）`
    : assigned
}

/** 只匹配启用中的专属审批链；没有专属链时才使用 all，不跨借用类型回退。 */
export function getApplicableApprovalChain(
  chains: ApprovalChain[],
  borrowType: string,
): ApprovalChain | undefined {
  return chains.find((chain) => chain.is_active && chain.borrow_type === borrowType)
    || chains.find((chain) => chain.is_active && chain.borrow_type === 'all')
}
