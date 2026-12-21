// A world cuts its meshes before its first session opens, which is what tells the page workers the
// admission in force (`../pageSources.ts`): the pool its first cut opens, never resized after, holds
// the workers a session's would — every core but the main thread's, one on one core, two to sixteen (`pageWorkerCount`) —, never the one worker of no admission,
// on which the first world of a page cut and refined its meshes one at a time for its whole life. A
// file of its own: the module, once loaded, stays for the process (`workerCut.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { pageWorkerCount } from '../../../../sdk-core/src/page/taskContracts.ts'
import { poolWorkers } from '../../geometry/work/workCode.ts'
import { DEFAULT_PAGE_WORKERS } from '../engine/common.ts'
import { cutInWorker } from './workerCut.fixture.ts'

test('the pool a world’s first cut opens holds the workers its session would', async (t) => {
  await cutInWorker(t)
  const cores = (globalThis.navigator as { hardwareConcurrency?: number } | undefined)
    ?.hardwareConcurrency
  assert.equal(poolWorkers(), pageWorkerCount(cores, DEFAULT_PAGE_WORKERS))
})
