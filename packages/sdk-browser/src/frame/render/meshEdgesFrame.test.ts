// The mesh edges in the engine's own frame: asked, the image draws them in a pass of their own over
// the composed image, from the slots the cut filled; unasked, no such pass, and the frame is as
// before. The wireframe view draws them too, over its see-through background.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { camera, disposeQuadRun, quadBackend } from '../backend/testScenes.fixture.ts'
import { resolveMeshEdges } from '../../session/world/meshEdgesOption.ts'
import {
  MESH_EDGES_PASS,
  SEE_THROUGH_BACKGROUND_PASS,
  XRAY_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { presentationOf } from './surfaceLighting.ts'
import { standInPresenter } from '../../gpu/core/presenter.fixture.ts'

const LIMITS = { maxBufferSize: 1 << 24, maxStorageBufferBindingSize: 1 << 24 }

type Backend = ReturnType<typeof quadBackend>['backend']

/** The quad drawn, then `set`: the render passes of the four images drawn after, each once its
 *  programs compiled; what the console said of a resource the session's teardown left to its
 *  sweep. */
async function quadFrames(set: (backend: Backend) => void) {
  installGpuGlobals()
  ;(globalThis as { GPUColorWrite?: object }).GPUColorWrite ??= { RED: 1, GREEN: 2, BLUE: 4 }
  const gpu = fakeDevice({ ...BACKEND, limits: LIMITS })
  const { fixture, backend } = quadBackend(gpu.device)
  await backend.prepare()
  const image = async () => {
    const from = gpu.commands.length
    backend.render(camera())
    await backend.flush({ image: false })
    await pipelinesSettled(gpu.device)
    return gpu.commands.slice(from).filter((command) => command.startsWith('render'))
  }
  await image()
  set(backend)
  const passes = [...(await image()), ...(await image()), ...(await image()), ...(await image())]
  const swept: string[] = []
  const info = console.info
  console.info = (message: string) => void swept.push(message)
  try {
    disposeQuadRun(backend, fixture)
    await new Promise((settled) => setImmediate(settled))
  } finally {
    console.info = info
  }
  return { passes, swept: swept.join('\n') }
}

test('edges laid over the lit image are one pass of their own, after the composition; none unasked', async () => {
  const off = await quadFrames(() => {})
  assert.ok(!off.passes.includes(`render ${MESH_EDGES_PASS}`), 'unasked: no pass')
  const on = await quadFrames((backend) => backend.setMeshEdges(resolveMeshEdges(true)))
  assert.ok(on.passes.includes(`render ${MESH_EDGES_PASS}`))
  assert.ok(
    !on.passes.includes(`render ${SEE_THROUGH_BACKGROUND_PASS}`),
    'the lit image kept under them',
  )
  assert.ok(!on.swept.includes(MESH_EDGES_PASS), 'their uniform freed by the teardown itself')
})

test('the wireframe view draws its edges over its background, and never the x-ray’s', async () => {
  const { passes } = await quadFrames((backend) => backend.setDiagnostic('wireframe'))
  assert.ok(
    passes.includes(`render ${SEE_THROUGH_BACKGROUND_PASS}`),
    'the surfaces are the background',
  )
  assert.ok(passes.includes(`render ${MESH_EDGES_PASS}`))
  assert.ok(!passes.includes(`render ${XRAY_PASS}`))
  assert.ok(
    passes.indexOf(`render ${SEE_THROUGH_BACKGROUND_PASS}`) <
      passes.indexOf(`render ${MESH_EDGES_PASS}`),
    'the edges over it',
  )
})

test('an image with edges over it composes offscreen: they are drawn before it is shown', () => {
  const swapChain = { canvas: true } as unknown as GPUTextureView
  const rt = (diagnostic: string, meshEdges: ReturnType<typeof resolveMeshEdges>) =>
    ({
      gpu: { presenter: standInPresenter({ targetView: () => swapChain }), displaySize: [8, 4] },
      run: { diagnostic, meshEdges, imageWithheld: false },
      capture: { capturing: false },
      views: { active: {} },
      context: {},
    }) as unknown as Parameters<typeof presentationOf>[0]
  assert.equal(presentationOf(rt('beauty', null), false), swapChain, 'nothing over it: the canvas')
  assert.equal(presentationOf(rt('beauty', resolveMeshEdges(true)), false), undefined)
  assert.equal(presentationOf(rt('wireframe', null), false), undefined)
  assert.equal(presentationOf(rt('beauty', null), true), undefined, 'a guide over it')
})
