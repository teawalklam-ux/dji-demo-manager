import assert from 'node:assert/strict'
import { test } from 'node:test'
import { overdueReceipt } from '../supabase/functions/_shared/overdue-receipt.ts'

test('overdue receipt separates no work, switch off, config errors and vendor delivery', () => {
  const on = { failed: false, enabled: true }
  const off = { failed: false, enabled: false }
  assert.deepEqual(overdueReceipt(0, true, off, false, 0), {
    wecomStatus: 'no_recipients', inboxStatus: 'no_recipients', failed: false,
  })
  assert.deepEqual(overdueReceipt(2, true, off, false, 0), {
    wecomStatus: 'disabled', inboxStatus: 'recorded', failed: false,
  })
  assert.equal(overdueReceipt(2, true, { failed: true, enabled: false }, true, 0).wecomStatus, 'settings_error')
  assert.equal(overdueReceipt(2, true, on, false, 0).wecomStatus, 'unconfigured')
  assert.equal(overdueReceipt(2, true, on, true, 1).wecomStatus, 'failed')
  assert.equal(overdueReceipt(2, true, on, true, 2).failed, false)
  assert.deepEqual(overdueReceipt(2, false, on, true, 2), {
    wecomStatus: 'delivered', inboxStatus: 'failed', failed: true,
  })
})
