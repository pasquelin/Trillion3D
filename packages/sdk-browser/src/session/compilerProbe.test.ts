// A session whose scene wears a graph, opened in a browser that grants no WebGPU device: it is
// refused by name before anything is read for it, and downloads nothing of the material graph's
// compiler (`prepareExplorer`: the compiler's round starts once a device is granted). No fixture holds
// the compiler here: the family is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily } from '../frame/slots/passSlot.fixture.ts'
import { tinted } from '../materials/graph/tinted.fixture.ts'
import { prepareExplorer } from './prepare.ts'
import type { ExplorerSession } from './session.ts'

test('a browser refused a device downloads nothing of the compiler its scene’s graph would need', async () => {
  const served = servedFamily('materialGraph', () => import('../materials/graph/graphCode.ts'))
  served.open()
  try {
    const opened = {
      options: { manifestUrl: '', gpu: undefined },
      scope: 'full',
      emit: () => {},
      diagnose: () => {},
      diagnosticChannel: { enabled: false },
    } as unknown as ExplorerSession
    const inputs = {
      manifestUrl: '',
      metadataUrl: '',
      base: '',
      resources: {},
      scene: { draws: [{ declaration: { graph: tinted() } }] },
    }
    await assert.rejects(
      prepareExplorer(opened, inputs as never),
      (error: unknown) => (error as { code?: string }).code === 'WEBGPU_UNAVAILABLE',
    )
    assert.equal(served.asked(), 0, 'no round of the compiler started')
  } finally {
    served.restore()
  }
})
