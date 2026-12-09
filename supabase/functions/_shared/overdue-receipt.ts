export type WecomResult = 'no_recipients' | 'disabled' | 'unconfigured' | 'settings_error' | 'failed' | 'delivered'

export function overdueReceipt(
  count: number,
  inboxOk: boolean,
  settings: { failed: boolean; enabled: boolean },
  webhookConfigured: boolean,
  delivered: number,
) {
  const wecomStatus: WecomResult = count === 0 ? 'no_recipients'
    : settings.failed ? 'settings_error'
    : !settings.enabled ? 'disabled'
    : !webhookConfigured ? 'unconfigured'
    : delivered === count ? 'delivered' : 'failed'
  return {
    wecomStatus,
    inboxStatus: count === 0 ? 'no_recipients' : inboxOk ? 'recorded' : 'failed',
    failed: (count > 0 && !inboxOk) || ['failed', 'unconfigured', 'settings_error'].includes(wecomStatus),
  }
}
