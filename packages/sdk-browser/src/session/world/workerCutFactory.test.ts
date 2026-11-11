// A world whose meshes are cut in the page worker, on a session handed its engine's factory
// (`MeasuredWorldOptions.engine`, a bench page's), in a process whose main thread never loaded the
// SDK module: no renderer family loads, and the session still builds its engine once the module
// has arrived (`../prepare.ts`), as `workerCutWorld.test.ts` proves of its own factory (#1580).
// A file of its own: the module, once loaded, stays for the process.
import test from 'node:test'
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
import { webgpuPagesEngine } from '../../measurement/measurement.ts'
import { families } from '../host/families.ts'
import { engineWorld } from './engineWorldCore.fixture.ts'

test('a world cut in the page worker on a session handed its factory opens and grows, its main thread never having loaded the module', (t) =>
  withNodeWorkerShim(NodeWorker, async () => {
    assert.throws(() => loadedSdkWasm(), /SDK_WASM_UNAVAILABLE/, 'no module on the main thread')
    const world = engineWorld(t, undefined, undefined, { given: { engine: webgpuPagesEngine } })
    t.after(closePool)
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
      const href = input instanceof Request ? input.url : String(input)
      return href.endsWith('/kernels.wasm')
        ? fileResponse(href, null)
        : new Response('', { status: 404 })
    })
    const meshes = world.scene.children as Mesh[]
    const drawn = async () => {
      for (let frame = 0; frame < 400 && !world.said.failed.length; frame++) {
        if ((await world.runtime.drawable()) && (world.runtime.render(), meshes.every(world.draws)))
          return
        await new Promise((settle) => setTimeout(settle, 25))
      }
      assert.fail(`every mesh drawn: ${world.said.failed}`)
    }
    const meshAt = (x: number) => {
      const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
      mesh.position.x = x
      return mesh
    }
    world.scene.add(meshAt(0))
    await drawn()
    world.scene.add(meshAt(3))
    await drawn()
    assert.deepEqual(world.said.failed, [])
    assert.equal(families.webgpu.arrived, false, 'the handed factory: no renderer family')
    assert.ok(poolWorkers()! >= 1, 'the meshes were cut in the page worker')
  }))
