// The meshes' grid of an image (`encodeMeshGrid`): the stage that comes second reads the lists of the first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { MESH_FIELD_TRACE_RULES } from '../../../../../sdk-core/src/contracts/meshFieldTraceOptions.ts'
import { resolveMeshFieldTrace } from '../../../../../sdk-core/src/contracts/meshFieldTraceResolve.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { hizDepthEntries } from '../../../visibility/hiz/gpu/pyramidTexture.ts'
import { resourcesOn } from './bindResources.fixture.ts'
import { sceneLayoutEntries } from '../../distanceField/sceneBindings.ts'
import { gridCellCount, meshGridShape } from './gridParams.ts'
import { gridCellBytes } from './layout.ts'
import { encodeMeshGrid, type MeshGridHeld, type MeshGridInputs } from './gridPasses.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

const settings = () => resolveMeshFieldTrace(resolveSettings(MESH_FIELD_TRACE_RULES, {}))

/** A device with room, the grid's inputs over an image of `view` pixels in a target of 256, and a reader of its programs. */
function grid(view: [number, number] = [256, 256], binding = 2 ** 30) {
  const gpu = fakeDevice({
    limits: { maxStorageBuffersPerShaderStage: 16, maxStorageBufferBindingSize: binding },
  })
  const device = gpu.device as GPUDevice
  const held: MeshGridHeld = { view: undefined, why: undefined }
  const resources = resourcesOn(device)
  const depth = { resources: resources(hizDepthEntries(0, 2)).map((e) => e.resource) }
  const inputs = (): MeshGridInputs => ({
    depth: depth as never,
    objects: {
      count: 1,
      generation: 1,
      bindEntries: (first: number) => resources(sceneLayoutEntries(first)),
    } as never,
    image: {
      view,
      extent: [256, 256],
      viewProjection: new Float32Array(16),
      world: new Float32Array(16),
      projection: new Float32Array(16),
      near: 0.1,
      far: 100,
      perspective: true,
      frame: 0,
    } as never,
    settings: settings(),
    endDistance: 1000,
    traceDistance: 100,
    sceneDetail: 1,
    biasShare: 0.25,
    panes: undefined,
  })
  return { gpu, device, held, inputs }
}

/** The grid of an encoder, once the programs it waits for are compiled. */
async function encoded(
  { device, held, inputs }: ReturnType<typeof grid>,
  encoder: GPUCommandEncoder,
) {
  let lists = encodeMeshGrid(device, encoder, held, inputs())
  for (let turn = 0; turn < 40 && !lists; turn++) {
    await turns(1)
    lists = encodeMeshGrid(device, encoder, held, inputs())
  }
  assert.ok(lists, held.why)
  return lists
}

test('the view probes and the reflections of an image share one cull, each with its own reading of the settings', async () => {
  const made = grid()
  const { gpu, device, held, inputs } = made
  const lists = await encoded(made, device.createCommandEncoder())
  const encoder = device.createCommandEncoder()
  const first = await encoded(made, encoder)
  const passes = gpu.passes.length
  assert.equal(encodeMeshGrid(device, encoder, held, inputs()), first)
  assert.equal(gpu.passes.length, passes, 'no pass for the second stage')
  // Another image culls again.
  encodeMeshGrid(device, device.createCommandEncoder(), held, inputs())
  assert.ok(gpu.passes.length > passes)
  assert.equal(lists.cells, first.cells, 'over the view it keeps')
})

test('an image smaller than its target clears its own cells: what follows them is the lists', async () => {
  const made = grid([64, 64])
  const lists = await encoded(made, made.device.createCommandEncoder())
  const clear = made.gpu.clears.findLast(({ buffer }) => buffer === lists.cells)
  assert.equal(clear?.size, gridCellBytes(gridCellCount(lists.shape.cells)))
  const widest = meshGridShape([256, 256], 10, 1000, settings())
  assert.ok(clear!.size! < gridCellBytes(gridCellCount(widest.cells)))
})

test('cells that fill a binding leave the rays to the global field: no buffer the binding refuses, the old grid let go, and why', async () => {
  const made = grid([256, 256], 100_000)
  const { device, held, inputs } = made
  await encoded(made, device.createCommandEncoder())
  const old = held.view!
  let disposed = 0
  const dispose = old.dispose.bind(old)
  old.dispose = () => (disposed++, dispose())
  const wider = inputs()
  wider.image = { ...wider.image, view: [4096, 4096], extent: [4096, 4096] }
  assert.equal(encodeMeshGrid(device, device.createCommandEncoder(), held, wider), undefined)
  assert.match(held.why ?? '', /do not fit a binding/)
  assert.equal(held.view, undefined)
  assert.equal(disposed, 1)
})

test('an image that traces panes writes their depths before the scatter, one that traces none makes nothing of them', async () => {
  const made = grid()
  const { gpu, device, held, inputs } = made
  await encoded(made, device.createCommandEncoder())
  const compiled = () =>
    gpu.computePipelines.filter(({ label }) => label?.includes('paneDepths')).length
  assert.equal(compiled(), 0, 'no pane, no pipeline')
  const view = device.createTexture({ size: [256, 256], format: 'depth32float', usage: 4 })
  const panes = { depth: view.createView(), flags: view.createView() }
  const ran = () => {
    const from = gpu.dispatches.length
    assert.ok(encodeMeshGrid(device, device.createCommandEncoder(), held, { ...inputs(), panes }))
    return gpu.dispatches.slice(from).map(({ entryPoint }) => entryPoint)
  }
  assert.ok(!ran().includes('msdfPaneDepths'), 'no image waits for them')
  await turns(4)
  assert.ok(ran().includes('msdfPaneDepths'))
  assert.equal(compiled(), 1)
})

test('the entries the scatter was asked are copied one image in fifteen, and again once that image is submitted', async () => {
  const made = grid()
  const { gpu, device, held, inputs } = made
  await encoded(made, device.createCommandEncoder())
  const { view } = held
  const image = async () => {
    encodeMeshGrid(device, device.createCommandEncoder(), held, inputs())
    view!.counts!.submitted()
    await turns(2)
  }
  const copied = () => gpu.copies.filter(({ from }) => from === view!.scatterCount).length
  assert.equal(copied(), 1, 'the first image')
  for (let k = 0; k < 14; k++) await image()
  assert.equal(copied(), 1)
  await image()
  assert.equal(copied(), 2)
})

test("a reference's grid orders its lists after the compaction, a play's has no such pass", async () => {
  const kernelsOf = async (ordered: boolean) => {
    const kit = grid()
    const inputs = () => {
      const made = kit.inputs()
      return { ...made, objects: { ...made.objects, ordered } as never }
    }
    await encoded({ ...kit, inputs }, kit.device.createCommandEncoder())
    return { dispatched: kit.gpu.dispatches.length, pipelines: kit.gpu.computePipelines.length }
  }
  const play = await kernelsOf(false),
    reference = await kernelsOf(true)
  assert.equal(reference.dispatched, play.dispatched + 1)
  assert.equal(reference.pipelines, play.pipelines + 1, 'not even compiled for a play')
})
