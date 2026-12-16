// The imprints the integration's runners keep name page ranks (`planArrivalHere`): once a compaction
// renumbered them, every imprint is let go (`forgetPageIntegrationImprints`) and each address is sent
// its imprint again at its next arrival — as it is to a lane made again once its idle hold let the
// last go.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  forgetPageIntegrationImprints,
  pageIntegrationStats,
  planArrival,
  planArrivalHere,
  releasePageIntegration,
} from './host.ts'
import { createPageIntegrationRunner } from './task.ts'
import { WORKER_IDLE_MS } from '../pages/workerLatch.ts'
import { PortEvent } from '../../../../../bench/kit/worker.ts'
import { withNodeWorkerShim } from '../../../../../bench/oracles/browser/pageWorkNodeWorker.ts'
import type { PageIntegrationRequest } from '../../../../sdk-core/src/page/integrationContracts.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

type Handler = ((event: PortEvent) => void) | null

/** The lane's worker on this thread, with a runner of its own: one made again keeps no imprint. */
class RunnerWorker {
  onmessage: Handler = null
  onerror: Handler = null
  onmessageerror: Handler = null
  readonly #runner = createPageIntegrationRunner()
  postMessage(request: PageIntegrationRequest) {
    const answer = this.#runner.run(request)
    queueMicrotask(() => this.onmessage?.(new PortEvent('message', answer)))
  }
  terminate() {}
}

/** `url` planned by the lane, asked again each turn until its probe answered and it serves. */
async function laneSent(url: string, specs: Int32Array) {
  for (let turn = 0; turn < 10; turn++) {
    const planned = planArrival(url, 3, specs)
    if (planned instanceof Promise) return planned
    await turns(1)
  }
  throw new Error('the lane never served')
}

test('the imprints forgotten, an address is planned only once sent its imprint again', () => {
  try {
    const url = 'host:forgotten',
      specs = Int32Array.from([0, 1, 7])
    assert.equal(planArrivalHere(url, 3, specs)?.count, 1, 'planned, its imprint kept')
    assert.equal(planArrivalHere(url, 3, undefined)?.count, 1, 'planned from the imprint kept')
    forgetPageIntegrationImprints()
    assert.equal(planArrivalHere(url, 3, undefined), undefined, 'no imprint kept: none planned')
    assert.equal(planArrivalHere(url, 3, specs)?.count, 1, 'its imprint sent again: planned')
  } finally {
    releasePageIntegration()
  }
})

test('a lane made again once its idle hold let the last go is sent each imprint again', (t) =>
  withNodeWorkerShim(RunnerWorker, async () => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
    // The engine's CPU clock the hold is measured on (`cpuNow`), moved with the timers.
    const cpu = performance.now.bind(performance)
    let skew = 0
    t.mock.method(performance, 'now', () => cpu() + skew)
    try {
      const url = 'host:idle',
        specs = Int32Array.from([0, 1, 7])
      assert.equal((await laneSent(url, specs))?.count, 1, 'planned by the lane, its imprint sent')
      skew += WORKER_IDLE_MS
      t.mock.timers.tick(WORKER_IDLE_MS)
      const before = pageIntegrationStats().offThread ?? 0
      assert.equal((await laneSent(url, specs))?.count, 1, 'planned by the lane made again')
      assert.equal(pageIntegrationStats().offThread, before + 1, 'its imprint sent: planned there')
    } finally {
      releasePageIntegration()
    }
  }))

// Behaviour: the imprints forgotten while a lane serves, the lane is sent each imprint again: an address
// asked without its imprint is planned by none, nothing sent, and with it by the lane. Mutant: the
// lane's table kept at a forget asks the lane, which let the imprint go.
test('the imprints forgotten while a lane serves, the lane is sent each imprint again', () =>
  withNodeWorkerShim(RunnerWorker, async () => {
    try {
      const url = 'host:lane forgotten',
        specs = Int32Array.from([0, 1, 7])
      assert.equal((await laneSent(url, specs))?.count, 1, 'planned by the lane, its imprint sent')
      assert.equal((await planArrival(url, 3, undefined))?.count, 1, 'from the imprint it keeps')
      forgetPageIntegrationImprints()
      assert.equal(planArrival(url, 3, undefined), undefined, 'no imprint known: nothing sent')
      const before = pageIntegrationStats().offThread ?? 0
      assert.equal((await planArrival(url, 3, specs))?.count, 1, 'its imprint sent again')
      assert.equal(pageIntegrationStats().offThread, before + 1, 'planned by the lane')
    } finally {
      releasePageIntegration()
    }
  }))
