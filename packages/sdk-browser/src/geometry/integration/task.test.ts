// The integration runner keeps the imprint of each address it planned (`task.ts`), the latest asked
// only: a page made at run time has an address of its own, never given twice (`served`), so a page
// that cuts again and again would keep every imprint it ever made. Past the bound, the imprint asked
// longest ago goes; its next arrival is refused as unknown, and its imprint sent again is planned.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGE_INTEGRATION_PROTOCOL } from '../../../../sdk-core/src/page/integrationContracts.ts'
import { createPageIntegrationRunner, PAGE_SPECS_KEPT } from './task.ts'

/** A request of `url`, its imprint sent when `imprint`. */
const request = (url: string, imprint: boolean) => ({
  protocol: PAGE_INTEGRATION_PROTOCOL,
  id: 0,
  url,
  words: 8,
  specs: imprint ? (new Int32Array([0, 1, 8]).buffer as ArrayBuffer) : null,
})

test('a runner keeps the imprints of the latest addresses asked, and plans an address again once it is sent its imprint', () => {
  const runner = createPageIntegrationRunner()
  for (let k = 0; k <= PAGE_SPECS_KEPT; k++) assert.ok(runner.run(request(`held:${k}`, true)).ok)
  assert.equal(runner.knows('held:0'), false, 'the imprint asked longest ago let go')
  // Asked again, the oldest imprint left is the latest: the next to go is the one after it.
  assert.ok(runner.run(request('held:1', false)).ok)
  assert.ok(runner.run(request(`held:${PAGE_SPECS_KEPT + 1}`, true)).ok)
  assert.equal(runner.knows('held:1'), true, 'asked since: kept')
  assert.equal(runner.knows('held:2'), false, 'asked longest ago now: let go')
  assert.equal(runner.run(request('held:0', false)).ok, false, 'refused as unknown')
  assert.ok(runner.run(request('held:0', true)).ok, 'its imprint sent again: planned')
})

test('a request that says to forget lets go of every imprint the runner keeps before it is read', () => {
  const runner = createPageIntegrationRunner()
  assert.ok(runner.run(request('kept:0', true)).ok)
  assert.ok(runner.run(request('kept:1', true)).ok)
  assert.ok(
    runner.run({ ...request('kept:1', true), forget: true }).ok,
    'its own imprint read after',
  )
  assert.equal(runner.knows('kept:0'), false, 'the others let go')
  assert.equal(runner.run(request('kept:0', false)).ok, false, 'refused until sent again')
})
