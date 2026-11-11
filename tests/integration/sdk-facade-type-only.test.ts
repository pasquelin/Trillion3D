// What an entry exports as a type alone (`export type { … }`) the facade exports as a type alone: a
// class an entry names only as a type — the world's clock, its listener, a water surface — is no
// value of the package, so a page cannot make one tied to no world (`new WorldClock(…)`).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as browser from '../../packages/sdk/browser.ts'
import * as browserEntry from '../../packages/sdk-browser/src/index.ts'

test('a class an entry exports as a type alone is no value of the facade', () => {
  for (const name of ['WorldClock', 'WorldListener', 'WaterSurface', 'Waves']) {
    assert.equal(name in browserEntry, false, `${name}: the entry exports it as a type`)
    assert.equal((browser as Record<string, unknown>)[name], undefined, `${name}: nor the facade`)
  }
})
