import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backendProblems, getAppVersion } from '../scripts/verify-release.mjs'
test('release check reports a missing migration, outdated code and inactive functions', () => {
  const contract = { migrations: ['20261202024857'], functions: { overdue: 5, archival: 3 } }
  const stale = backendProblems(contract, { migrations: [], functions: [
    { slug: 'overdue', version: 4, status: 'ACTIVE' },
    { slug: 'archival', version: 3, status: 'INACTIVE' },
  ] })
  assert.equal(stale.length, 3)
  assert.deepEqual(backendProblems(contract, {
    migrations: [{ version: '20261202024857' }],
    functions: [{ slug: 'overdue', version: 5, status: 'ACTIVE' }, { slug: 'archival', version: 4, status: 'ACTIVE' }],
  }), [])
  assert.equal(getAppVersion("export const APP_VERSION = '1.89'"), '1.89')
  assert.throws(() => getAppVersion('export const SOMETHING_ELSE = "1.89"'), /APP_VERSION/)
})
