// The coarser levels of a world's meshes are cut side by side on the page workers — every worker
// but one, which stays free for a first cut (`longTaskSlots`) — and swapped in in the order they were
// asked, whatever order the workers answer in (`cuts.ts`, `refine`): a wait for the world's image
// lasts about the slowest, not their sum, and the catalogue grows as one at a time grew it. A wait for
// those asked up to one of them ends with it, the later ones still cutting (`through`). The pool is
// the engine's (`geometry/work/pool.ts`), over workers that run each task on this thread, a cut with
// levels answered once released. A file of its own: the pool, once open, stays for the process.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { PageTaskRequest } from '../../../../sdk-core/src/page/taskContracts.ts'
import { PortEvent } from '../../../../../bench/kit/worker.ts'
import { withNodeWorkerShim } from '../../../../../bench/oracles/browser/pageWorkNodeWorker.ts'
import { unpackDrawn } from '../../geometry/runtime/runtimePack.ts'
import { runPageTask } from '../../geometry/work/task.ts'
import { closePool, poolWorkers } from '../../geometry/work/workCode.ts'
import { createWorldCuts } from './cuts.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** The cuts with levels a worker took and has not answered, by their triangles; those answered. */
const held = new Map<number, () => void>()
let answered = 0

/** A page worker that runs each task on this thread, a cut with levels answered once released. */
class ThreadWorker {
  onmessage: ((event: PortEvent) => void) | null = null
  onerror: ((event: PortEvent) => void) | null = null
  onmessageerror: ((event: PortEvent) => void) | null = null
  postMessage(request: PageTaskRequest) {
    const answer = async () =>
      this.onmessage?.(new PortEvent('message', (await runPageTask(request)).answer))
    const levels = request.op === 'cut' && unpackDrawn(request.source).levels
    if (!levels) return void queueMicrotask(() => void answer())
    const triangles = unpackDrawn(request.source).drawn.indices.length / 3
    held.set(triangles, () => void answer().then(() => answered++))
  }
  terminate() {}
}

/** `navigator.hardwareConcurrency` reads `cores` while `run` runs. */
async function withCores<T>(cores: number, run: () => Promise<T>) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const navigator = { hardwareConcurrency: cores }
  Object.defineProperty(globalThis, 'navigator', { value: navigator, configurable: true })
  return run().finally(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous)
  })
}

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** Waits till `done`, 4 s at most. */
async function until(done: () => boolean) {
  for (let step = 0; step < 800 && !done(); step++) await pause(5)
}

test('a world’s coarser levels are cut side by side on every page worker but one, swapped in as asked', () =>
  withNodeWorkerShim(ThreadWorker, () =>
    withCores(4, async () => {
      closePool()
      const cuts = createWorldCuts()
      const swapped: Mesh[] = []
      cuts.reread = (mesh) => void swapped.push(mesh)
      const paint = material.meshStandard()
      const meshes = [32, 36, 40, 44].map((around) =>
        object.mesh(geometry.sphere(1, around, 16), paint),
      )
      // One after another: their coarser levels are asked in this order.
      const sizes: number[] = []
      for (const mesh of meshes) sizes.push((await cuts.of(mesh))!.drawn.indices.length / 3)
      const release = (at: number) => held.get(sizes[at])!()
      assert.equal(poolWorkers(), 4)
      await until(() => held.size === 3)
      const building = [...held.keys()].sort((a, b) => a - b)
      assert.deepEqual(
        building,
        sizes.slice(0, 3).sort((a, b) => a - b),
        'three at once, first asked',
      )
      let thirdOver = false
      void cuts.through(3)!.then(() => (thirdOver = true))
      release(2)
      release(1)
      await until(() => answered === 2)
      await pause(20)
      assert.deepEqual(swapped, [], 'built, the second and the third wait for the first')
      assert.equal(held.size, 3, 'holding their room meanwhile: the fourth waits for it')
      release(0)
      await until(() => thirdOver)
      assert.deepEqual(swapped, meshes.slice(0, 3), 'swapped in the order asked')
      assert.ok(cuts.through(4), 'a wait for the first three ends, the fourth still on its way')
      await until(() => held.size === 4)
      release(3)
      await cuts.refined()
      assert.deepEqual(swapped, meshes)
      assert.equal(cuts.through(4), undefined, 'all over')
      cuts.dispose()
      closePool()
    }),
  ))
