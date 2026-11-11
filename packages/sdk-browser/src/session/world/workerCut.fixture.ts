// A world built in code whose meshes are cut in the page worker — a Node thread behind `Worker`
// (`bench/kit/worker.ts`), which loads the SDK module in its own realm — in a process whose main
// thread never loaded the module, as in a browser: what `workerCutWorld.test.ts` and
// `workerCutFactory.test.ts` share, each a file of its own since the module, once loaded, stays for
// the process (#1580).
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { NodeWorker } from '../../../../../bench/kit/worker.ts'
import { fileResponse } from '../../../../../bench/kit/fileFetch.ts'
import { withNodeWorkerShim } from '../../../../../bench/oracles/browser/pageWorkNodeWorker.ts'
import { loadedSdkWasm } from '../../wasm/sdkWasm.ts'
import { closePool, poolWorkers } from '../../geometry/work/workCode.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { engineWorld } from './engineWorldCore.fixture.ts'

type World = ReturnType<typeof engineWorld>

const meshAt = (x: number) => {
  const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  mesh.position.x = x
  return mesh
}

/** Frames led until every mesh of `world` draws, or its opening failed. */
async function drawn(world: World) {
  const meshes = world.scene.children as Mesh[]
  for (let frame = 0; frame < 400 && !world.said.failed.length; frame++) {
    if ((await world.runtime.drawable()) && (world.runtime.render(), meshes.every(world.draws)))
      return
    await new Promise((settle) => setTimeout(settle, 25))
  }
  assert.fail(`every mesh drawn: ${world.said.failed}`)
}

/** A world on a session opened with `given`, its main thread without the module: a mesh drawn,
 *  then a second joining it, nothing failed, the meshes cut in the page worker. */
export const cutInWorker = (t: TestContext, given?: Partial<MeasuredWorldOptions>) =>
  withNodeWorkerShim(NodeWorker, async () => {
    assert.throws(() => loadedSdkWasm(), /SDK_WASM_UNAVAILABLE/, 'no module on the main thread')
    const world = engineWorld(t, undefined, undefined, { given })
    t.after(closePool)
    // The main thread reads the module where a page does, by its address beside the code.
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
      const href = input instanceof Request ? input.url : String(input)
      return href.endsWith('/kernels.wasm')
        ? fileResponse(href, null)
        : new Response('', { status: 404 })
    })
    world.scene.add(meshAt(0))
    await drawn(world)
    world.scene.add(meshAt(3))
    await drawn(world)
    assert.deepEqual(world.said.failed, [])
    assert.ok(poolWorkers()! >= 1, 'the meshes were cut in the page worker')
  })
