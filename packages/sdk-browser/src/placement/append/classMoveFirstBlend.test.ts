// The first move of a session into the blend pass (`classMove.ts`), in a session that never held a
// blended drawable: what the image it lands in binds and a frame would only start once it landed —
// the front stage, here — is compiled before it lands, no frame waiting (`prepareJoiningStages`,
// `layersCompiled`), and so are the programs of the translucency targets the session is granted for
// it (`prepareGrantedTranslucency`), the grant made once they are: the frame that makes those
// targets asks them made; the programs a layer that marks its responsiveness reaches are compiled
// responsive (`joinsResponsive`); the temporal pass's steps that read smaller layers
// (`prepareTaaReduced`) and the translucency lighting volume's stages a lit glass is lit from
// (`prepareTranslucencyVolume`) are compiled too. The old class is drawn every image meanwhile,
// and the swap happens in one image, the stage found made. Before, the stage was started at the
// entry of the image the move landed in and asked by that same image, the next one held on it;
// then the targets were granted before their compositions were compiled, and the frame that made
// them was held on those; and the image the move landed in asked the volume's stages, and the
// temporal steps that read smaller layers, still compiling.
// The test plays the device: it holds those compiles back and lets them land one at a time, those
// the layers name of their own last, as late as a slow device, every image checked
// (`landOneByOne`). The join asks them in turns — the front stage with the blend programs the
// copies' surfaces have them built again with (`grantGraphs`), the stages that read those programs
// once they landed —: none may be let land before it is asked. What the layers name of their own —
// the translucency targets' programs, the temporal steps that read smaller ones, the volume's
// stages — is asked in the first turn, beside the front stage (`prepareLayerStages`), where it was
// asked only once the front stage landed: a slow device then compiled them one after the other,
// the old class drawn the longer.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import {
  census,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  surfaceOf,
  writeMode,
} from './classMove.fixture.ts'
import { renderWebgpuPages } from '../../frame/render/render.ts'
import { flushWebgpuPages } from '../../frame/render/flush.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/** The images the main view held on compiles so far (`heldEmptyByAnswer`). */
const heldOnPipelines = (rt: WebgpuPagesRuntime) => rt.run.heldEmptyByAnswer.pipelines ?? 0

/** One image drawn as the page draws it, what landed meanwhile joining at its entry. */
async function image(rt: WebgpuPagesRuntime) {
  renderWebgpuPages(rt, camera())
  await rt.growth?.making
  await flushWebgpuPages(rt)
}

/** The compiles a joining layer names of its own (`prepareLayerStages`), by their module's label:
 *  the programs of the translucency targets — their compositions, the smaller layers' depth,
 *  responsiveness, feedback and upsample, the late composition —, the translucency lighting
 *  volume's stages, and the temporal pass's steps that read smaller layers. */
const LAYER_NAMED = [
  /translucency (compose|upsample|depth|responsive|feedback|late|volume)/,
  /^TAA_\w+ reduced$/,
]

/** The compiles the test holds back, by their module's label: the front stages, and those a
 *  joining layer names of its own. */
const HELD_BACK = [/front stage/, ...LAYER_NAMED]

/** The entry of the blend programs' responsiveness pass, whose compiles the test holds back too. */
const RESPONSIVE_PASS = 'fsBlendResponsive'

/** The name a compile of `stage` is held back by (`HELD_BACK`, `RESPONSIVE_PASS`): its module's
 *  label as the engine wrote it, without the session's tag (`sessionHandle.ts`); none for one that
 *  compiles as asked. */
function heldName(stage: GPUProgrammableStage | undefined) {
  if (stage?.entryPoint === RESPONSIVE_PASS) return RESPONSIVE_PASS
  const label = (stage?.module.label ?? '').replace(/ @t3d:\d+$/, '')
  return HELD_BACK.some((held) => held.test(label)) ? label : undefined
}

/** A compile held back: what it compiles, and its landing. */
type Held = { name: string; land: () => void }

/** From now on the compiles of `device` the test names (`heldName`) wait in `late` until it lets
 *  each land; every other one compiles as asked. */
function holdBack(device: GPUDevice, late: Held[]) {
  const render = device.createRenderPipelineAsync.bind(device),
    compute = device.createComputePipelineAsync.bind(device)
  const held = <P>(name: string | undefined, compile: () => Promise<P>) =>
    name === undefined
      ? compile()
      : new Promise<P>((made) => late.push({ name, land: () => made(compile()) }))
  device.createRenderPipelineAsync = (descriptor) =>
    held(heldName(descriptor.fragment), () => render(descriptor))
  device.createComputePipelineAsync = (descriptor) =>
    held(heldName(descriptor.compute), () => compute(descriptor))
}

/** The images a compile is held through before it lands: a frame that waits for it is held. */
const STEP = 2

/** The held compile that lands next, taken out of `late`: the first asked of those the layers do
 *  not name of their own, else the first asked — the volume's and the temporal steps' long programs
 *  land last, as on a device, though the join starts them first: a join that would not wait for
 *  them is seen. */
function nextLanding(late: Held[]) {
  const other = late.findIndex(({ name }) => !LAYER_NAMED.some((held) => held.test(name)))
  return late.splice(Math.max(0, other), 1)[0]
}

/**
 * The compiles held back (`late`) let land one at a time (`nextLanding`), each once `STEP` images
 * were drawn while one is held — those the join asks once others landed included —, every image
 * checked: none held (`held`, the count before the move); the drawable drawn once, in its old class
 * until the move is swapped in — never while a compile asked before that image is held —, in its
 * new one from then on; and, the swap past, `STEP` images more with none held back. The names of
 * the compiles landed before the swap.
 */
async function landOneByOne(rt: WebgpuPagesRuntime, late: Held[], held: number) {
  const landed: string[] = []
  let swapped: number | undefined,
    waited = 0
  for (let drawn = 1; drawn <= 200; drawn++) {
    const holding = late.length > 0
    await image(rt)
    assert.equal(heldOnPipelines(rt), held, 'no image held while the programs land one by one')
    const { live, blended } = census(rt)
    if (swapped === undefined && blended) {
      assert.ok(!holding, 'swapped in only once every program asked before landed')
      swapped = drawn
    }
    assert.deepEqual([live, blended], [1, Number(swapped !== undefined)], 'one class, every image')
    waited = holding ? waited + 1 : 0
    if (waited === STEP) {
      const { name, land } = nextLanding(late)
      if (swapped === undefined) landed.push(name)
      land()
      waited = 0
    }
    if (swapped !== undefined && drawn - swapped >= STEP && !late.length && still(rt)) return landed
  }
  return assert.fail('the move swapped in and settled once its programs landed')
}

/** `surface`'s drawable moved into the blend pass of a session opened opaque with `options`, the
 *  compiles the test names held back until it lets them land one by one (`landOneByOne`): no image
 *  held before the swap nor at it. The names of the compiles asked in the join's first turn — held
 *  back while none landed —, and of those landed before the swap. */
async function firstMove(surface: PageSurface, options: Partial<EngineContext> = {}) {
  const source = rowSource(surface)
  // A view whose depth pyramid folds the transparents in: the front pass runs once one is drawn.
  const { rt, gpu } = await movingSession(
    [source],
    { hizFoldTransparents: true, ...options },
    { ...BACKEND, asyncPipelines: true },
  )
  // From now on those compile when the test lets them (`heldName`); every other pipeline as asked.
  const late: Held[] = []
  holdBack(gpu.device, late)
  const held = heldOnPipelines(rt)
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  for (let at = 0; at < 40 && !late.length; at++) await image(rt)
  assert.ok(late.length > 0, 'the programs the move reaches are compiled')
  assert.equal(census(rt).blended, 0, 'compiled before the move lands: the old class drawn')
  for (let at = 0; at < 8; at++) {
    await image(rt)
    assert.deepEqual([census(rt).live, census(rt).blended], [1, 0], 'the old class, every image')
  }
  assert.equal(heldOnPipelines(rt), held, 'no image held while it compiles')
  const asked = late.map(({ name }) => name)
  const landed = await landOneByOne(rt, late, held)
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 1)
  assert.equal(heldOnPipelines(rt), held, 'none held at the swap: the stage found made')
  return { asked, landed }
}

/** Each of `names` is in `list` — the compiles landed before the swap (`landOneByOne`), or those
 *  asked in the join's first turn —, as `heldName` names them; `what` says which list. */
const among = (what: string, list: readonly string[], ...names: string[]) =>
  assert.deepEqual(
    names.filter((name) => !list.includes(name)),
    [],
    `${what}, of ${list.join(', ')}`,
  )

/** Each of `names` was compiled before the swap, and asked in the join's first turn, beside the
 *  front stage, while none had landed (`prepareLayerStages`): the layers name it of their own. */
function askedFirst({ asked, landed }: Awaited<ReturnType<typeof firstMove>>, ...names: string[]) {
  among('compiled before the swap', landed, ...names)
  among('asked in the first turn, beside the front stage', asked, ...names)
}

test('the first move into the blend pass holds no image: the old class is drawn until the front stage it binds is compiled, then swapped in one image', async () => {
  const moved = await firstMove(surfaceOf())
  among('compiled before the swap', moved.landed, 'Trillion3D front stage')
  askedFirst(moved, 'Trillion3D translucency compose')
})

// A layer kept out of the fog: the blend programs in place, which lay no fog per vertex, draw it as
// they are, none built again, so the front stage it binds is compiled by its join alone
// (`prepareJoiningStages`).
test('the first move into the blend pass of a layer the programs in place draw as they are holds no image: its join compiles the front stage itself', async () => {
  const unfogged = { color: 0x00ff00, side: G.DOUBLE_SIDE, fog: false }
  const moved = await firstMove(G.basicSurface(unfogged))
  among('compiled before the swap', moved.landed, 'Trillion3D front stage')
})

test('the first move into the blend pass of a session whose translucency is drawn smaller than the image holds no image: the programs of the smaller targets, and the temporal steps that read them, are compiled before they are made', async () => {
  const moved = await firstMove(surfaceOf(), { translucencyScreenPercentage: 50 })
  askedFirst(
    moved,
    'Trillion3D translucency upsample',
    'Trillion3D translucency depth',
    'TAA_REJECT_SHADING reduced',
  )
})

test('the first move into the blend pass of a layer drawn after the motion blur holds no image: the late composition is compiled before the targets add its set', async () => {
  const late = { color: 0x00ff00, side: G.DOUBLE_SIDE, translucencyPass: 'afterMotionBlur' }
  askedFirst(await firstMove(G.basicSurface(late)), 'Trillion3D translucency late')
})

test('the first move into the blend pass of a layer that marks its responsiveness, on a view the temporal pass draws, holds no image: the programs it reaches are compiled responsive before it joins', async () => {
  const marking = {
    ...{ color: 0x00ff00, side: G.DOUBLE_SIDE },
    ...{ translucencyPass: 'beforeDepthOfField', responsive: 'full' },
  }
  const moved = await firstMove(G.basicSurface(marking), { temporalAntialiasing: true })
  among('compiled before the swap', moved.landed, RESPONSIVE_PASS)
})

test('the first move into the blend pass of a lit glass holds no image: the stages of the translucency lighting volume it is lit from are compiled before it joins', async () => {
  const glass = G.standardSurface({ color: 0x00ff00, side: G.DOUBLE_SIDE })
  askedFirst(
    await firstMove(glass),
    'Trillion3D translucency volume inject',
    'Trillion3D translucency volume filter',
  )
})
