// The decals in a frame, on the tests' device: each decal the view holds faded then laid over the
// surfaces' base and normal layers, in the order of its sortOrder, one outside the view never
// drawn, the emission added to the lit image once lit; the session's first image waits for the
// programs, a program compiling after it leaves its decal out, no frame held, a page's read waiting
// for it and its landing drawing the view again; one whose graph reads the world's time while it
// moves since the view's last image —
// neither paused nor while a reference stands it —, which the hold itself asks: a world resumed
// after a paused image draws it again, one out of sight asks nothing; a decal whose graph is written
// in place drawn with the program of its new shape; the module stopped letting go of what the last
// image named of the session, and the image after a decal left the store naming nothing of it; a
// program no decal wears let go, and a uniform made again let go with its group.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import type { UniformBlock } from '../../gpu/core/uniformBlock.ts'
import {
  askDecalPrograms,
  decalsWaiting,
  encodeDecalEmission,
  encodeDecals,
  releaseDecals,
} from './decalFrame.ts'
import {
  heldCompiles,
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { createDecalGpu } from './decalGpu.ts'
import { decalProgramOf, usableDecalProgram } from './kit.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { CAUSE, STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { clockedView } from '../../materials/graph/clocks.fixture.ts'
import { decalRuntime, landed, placed } from './decalRuntime.fixture.ts'

test('the decals the view holds are faded then laid in their order, the emission added once lit', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'late', matrix: placed(1), sortOrder: 1, color: [1, 0, 0] })
  store.add({ id: 'early', matrix: placed(-1), sortOrder: 0, emissive: [2, 2, 2] })
  store.add({ id: 'away', matrix: placed(40) })
  const { device, rt, cam, draws, passes } = decalRuntime(store)
  const encode = () => {
    const encoder = device.createCommandEncoder()
    const laid = encodeDecals(rt, device, encoder, cam)
    return laid + encodeDecalEmission(rt, device, encoder)
  }
  assert.equal(encode(), 0, 'nothing drawn while the programs compile')
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for them')
  assert.equal(decalsWaiting(rt), false, 'nothing beside the hold draws the view again')
  await landed()
  draws.length = 0
  assert.equal(encode(), 5)
  assert.equal(decalsWaiting(rt), false)
  assert.deepEqual(
    draws.map((draw) => [draw.fragment, draw.vertexCount]),
    [
      ['decalFade', 36],
      ['decalLay', 36],
      ['decalFade', 36],
      ['decalLay', 36],
      ['decalEmit', 36],
    ],
  )
  // The early decal, the first laid, is the one that emits; the one outside the view is drawn
  // nowhere.
  assert.equal(draws[0].groups[0], draws[4].groups[0])
  const surfaces = passes.at(-2)!,
    emission = passes.at(-1)!
  assert.equal(surfaces.colors.length, 2)
  assert.equal(emission.colors.length, 1)
  // A view whose resolve paints a diagnostic lays none.
  ;(rt.run as { diagnostic: string }).diagnostic = 'xray'
  assert.equal(encode(), 0)
})

test('a decal whose graph reads the world’s time draws the view again while it moves, neither paused nor while a reference stands it', async () => {
  const g = material.graph('deferredDecal')
  g.output('baseColor', g.multiply(g.constant(1, 0, 0), g.time()))
  const store = createSceneDecalStore()
  store.add({ id: 'pulse', matrix: placed(0), graph: g })
  const { device, rt, cam } = decalRuntime(store)
  const view = clockedView(rt, rt.run.graphClocks)
  const image = () => view.image(() => encodeDecals(rt, device, device.createCommandEncoder(), cam))
  image()
  await landed()
  assert.equal(image(), 2, 'faded then laid')
  assert.equal(decalsWaiting(rt), false, 'the time stood since the view’s last image')
  view.step()
  assert.equal(decalsWaiting(rt), true, 'the time moved: the view is drawn again')
  assert.equal(image(), 2, 'drawn again')
  assert.equal(decalsWaiting(rt), false, 'the world is paused: nothing waits')
  view.step()
  assert.equal(decalsWaiting(rt), true, 'resumed')
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  assert.equal(decalsWaiting(rt), false, 'the world’s clock stands: nothing waits')
  assert.equal(image(), 2, 'still drawn')
  assert.equal(decalsWaiting(rt), false)
  // The view turned away from the decal: its next image reads no clock of it.
  Object.assign(rt.run, { gate: undefined })
  viewProj[12] = 50
  assert.equal(image(), 0, 'out of sight')
  view.step()
  assert.equal(decalsWaiting(rt), false, 'a decal out of sight asks nothing')
})

test('a decal whose graph is written in place wears the program of its new shape', async () => {
  const g = material.graph('deferredDecal')
  g.output('baseColor', g.constant(1, 0, 0))
  const store = createSceneDecalStore()
  store.add({ id: 'edited', matrix: placed(0), graph: g })
  const { device, rt, cam } = decalRuntime(store)
  const encode = () => encodeDecals(rt, device, device.createCommandEncoder(), cam)
  encode()
  await landed()
  assert.equal(encode(), 2, 'faded then laid')
  const revision = store.revision
  // Written in place: the store hears nothing, the graph's shape moves.
  g.output('roughness', g.constant(0.5))
  assert.equal(store.revision, revision)
  // Was: the walk of the store's revision kept the old program, drawn with no time bound.
  assert.equal(encode(), 0, 'nothing drawn while the program of its new shape compiles')
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for it')
  await landed()
  assert.equal(encode(), 2, 'drawn with its new program')
})

test("a decal's program compiling after the session's first image holds no frame: the decal is left out, a page's read waits for it, and its landing draws the view again", async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'laid', matrix: placed(0), color: [1, 0, 0] })
  const { device, rt, cam } = decalRuntime(store)
  const told: number[] = []
  Object.assign(rt.run, { gate: { resourcesChanged: (cause: number) => void told.push(cause) } })
  noteFirstImage(device)
  askDecalPrograms(rt, device)
  assert.equal(pipelinesCompiling(device), false, "the entry's ask holds no frame")
  const encode = () => encodeDecals(rt, device, device.createCommandEncoder(), cam)
  assert.equal(encode(), 0, 'compiling: the decal left out of the image')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.equal(decalsWaiting(rt), false, 'nothing beside the gate draws the view again')
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for it")
  await read
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    'the landing of its fade and its lay draws the view again, each once',
  )
  assert.equal(encode(), 2, 'faded then laid')
  assert.equal(told.length, 2, 'a compiled program is only read')
})

test('the decals module stopped lets go of what the last image named of the session', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'lit', matrix: placed(0), emissive: [2, 2, 2] })
  // The session's own: let go but for what the decals' records hold of it.
  const held = await (async () => {
    const { device, rt, cam } = decalRuntime(store)
    const image = () => {
      const encoder = device.createCommandEncoder()
      return encodeDecals(rt, device, encoder, cam) + encodeDecalEmission(rt, device, encoder)
    }
    image()
    await landed()
    assert.equal(image(), 3, 'faded, laid, then its emission added')
    assert.equal(releaseDecals(rt), true)
    return { atlas: new WeakRef(rt.vis.mapLayer), depth: new WeakRef(rt.gpu.depthView!) }
  })()
  // Was: kept but where the session still emitted, the draws named its uniforms and programs, the
  // record its colour atlas's slots and depth, until the session closed.
  assert.ok(await collectUntil(() => !held.atlas.deref()), 'the colour atlas’s slots let go')
  assert.ok(await collectUntil(() => !held.depth.deref()), 'the depth let go')
})

test('a decal the store lets go of is let go by the image after: no draw past the decals names it', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'kept', matrix: placed(-1) })
  // The store's hold of the graph alone: its program goes with it.
  const program = (() => {
    const g = material.graph('deferredDecal')
    g.output('baseColor', g.constant(0, 1, 0))
    store.add({ id: 'gone', matrix: placed(1), sortOrder: 1, graph: g })
    return new WeakRef(decalProgramOf({ graph: g, blend: 'normal' }) as object)
  })()
  const { device, rt, cam } = decalRuntime(store)
  const encode = () => encodeDecals(rt, device, device.createCommandEncoder(), cam)
  encode()
  await landed()
  assert.equal(encode(), 4, 'both faded then laid')
  store.remove('gone')
  assert.equal(encode(), 2, 'the one left')
  // Was: the image's draws kept their length, the second naming the program and the uniform the
  // store let go.
  assert.ok(await collectUntil(() => !program.deref()), 'its program let go with its graph')
})

test('a program no decal wears any more is let go, here and on the device; one still worn is kept', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'plain', matrix: placed(-1) })
  store.add({ id: 'twin', matrix: placed(1) })
  store.add({ id: 'over', matrix: placed(3), blend: 'alphaComposite' })
  const made = decalRuntime(store)
  // Through a session's handle, as the engine draws: the device keeps the pipelines it compiled.
  const { device } = sessionHandle(made.device, '@t3d:decals')
  const { rt, cam, renderPipelines } = made
  const encode = async () => {
    encodeDecals(rt, device, device.createCommandEncoder(), cam)
    await landed()
  }
  await encode()
  const compiled = renderPipelines.length
  assert.equal(compiled, 4, 'two programs, each faded then laid')
  store.remove('twin')
  await encode()
  store.add({ id: 'twin', matrix: placed(1) })
  await encode()
  assert.equal(renderPipelines.length, compiled, 'the program another decal wears is kept')
  // Was: every program a decal ever wore stayed, its module and pipelines, on the device too.
  store.remove('over')
  await encode()
  store.add({ id: 'over', matrix: placed(3), blend: 'alphaComposite' })
  await encode()
  assert.equal(renderPipelines.length, compiled + 2, 'the one none wore was let go: compiled again')
})

test('a decal whose uniform changes size lets go of the old uniform and of its group', async () => {
  const { device, rt } = decalRuntime(createSceneDecalStore())
  const gpu = createDecalGpu(device)
  const program = usableDecalProgram({ blend: 'normal' })!
  const scene = { depth: rt.gpu.depthView!, size: [4, 4] as const }
  const [base, normal] = [0, 1].map((layer) =>
    rt.gpu.surfaces!.colours.createView({
      dimension: '2d',
      baseArrayLayer: layer,
      arrayLayerCount: 1,
    }),
  )
  const lay = (given: UniformBlock) =>
    gpu.lay(device.createCommandEncoder(), base, normal, scene, [{ program, given }])
  gpu.ahead(program, ['fade', 'lay'])
  await landed()
  // The test's one hold of the old uniform, let go before the collection is awaited.
  const held: { old?: UniformBlock } = { old: gpu.given('d', program.bytes) }
  assert.equal(lay(held.old!), 2, 'drawn: its group made')
  const gone = new WeakRef(held.old!)
  const grown = gpu.given('d', program.bytes + 16)
  assert.notEqual(grown, held.old)
  delete held.old
  assert.equal(lay(grown), 2)
  // Was: the old uniform's group and its key stayed held, one set at each such edit.
  assert.ok(await collectUntil(() => gone.deref() === undefined), 'the old uniform let go')
})

test('the programs of every decal of the scene are asked at prepare, the one out of view too: the image it comes into view in holds none', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'away', matrix: placed(40), emissive: [2, 2, 2] })
  const { device, rt } = decalRuntime(store)
  const before = heldCompiles(device).length
  askDecalPrograms(rt, device)
  assert.equal(heldCompiles(device).length, before + 3, 'its fade, lay and emission, out of view')
  await pipelinesSettled(device)
  askDecalPrograms(rt, device)
  assert.equal(heldCompiles(device).length, before, 'landed, nothing more asked')
  // A decal of another program the scene gains later: asked at the entry after.
  store.add({ id: 'over', matrix: placed(41), blend: 'alphaComposite' })
  askDecalPrograms(rt, device)
  assert.equal(heldCompiles(device).length, before + 2, 'its fade and lay, the store moved')
})
