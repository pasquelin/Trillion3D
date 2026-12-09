// A code family swapped for a test's own (`families[name]`, which the pass slots read by name,
// `./run.ts`, as the material graph's door does its compiler): its code given at once, behind a gate
// the test opens, refused a number of times first, or never; the session of the lit quad the slots'
// tests draw it in, and the images it draws (the steps a slot module's arrival tests share are
// `./slotArrival.fixture.ts`'s). For the pass slots' tests (`passSlotRun.test.ts`,
// `passSlotArrival.test.ts`), each slot module's and the material graph's compiler's
// (`../../materials/graph/compilerSession.test.ts`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families, type FamilyName } from '../../session/host/families.ts'
import { onDemand } from '../../session/host/onDemand.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import {
  SHADOW_LIMITS,
  camera,
  disposeQuadRun,
  flushedImage,
  quadScene,
} from '../backend/testScenes.fixture.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import type { PassSlotCode } from './passSlot.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** One turn of the event loop. */
export const turn = () => turns(1)

/** A store of the scene's lights: the sun the lit quad stands under, then `lights`, in that order. */
export function sunAnd(...lights: SceneLight[]) {
  const store = createSceneLightStore()
  store.add(SUN)
  for (const light of lights) store.add(light)
  return store
}

/** The module the family `N` loads (`families[N].load`). */
export type FamilyModule<N extends FamilyName> = Awaited<ReturnType<(typeof families)[N]['load']>>

/** The family `name` as the test serves it: what `load` resolves to once the gate is open — `code`'s
 *  module, the part of the family's own the test reads (a pass slot's `passSlot`) or the whole —,
 *  `refusals` loads refused first; `open` opens the gate, `restore` puts the engine's family back. */
export function servedFamily<N extends FamilyName>(
  name: N,
  code: () => Promise<Partial<FamilyModule<N>>>,
  refusals = 0,
) {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  let tries = 0,
    asked = 0,
    told = 0
  const table = families as Record<FamilyName, unknown>
  const kept = table[name]
  const demand = onDemand(
    name,
    async () => {
      asked++
      await opened
      if (tries++ < refusals) throw new Error('the code was not served')
      return (await code()) as FamilyModule<N>
    },
    () => void told++,
  )
  table[name] = demand
  return {
    demand,
    open,
    /** The loads asked so far, refused ones included. */
    tries: () => tries,
    /** The loads begun, those still behind the gate included. */
    asked: () => asked,
    /** The rounds refused so far, each told once (`onDemand`'s `refused`). */
    refusals: () => told,
    restore: () => void (table[name] = kept),
  }
}

/** The family `name` served as a refused round (`servedFamily`), its gate open: every load of its
 *  first round refused — its one import —, the rounds after never answered. */
export function refusedFamily(name: FamilyName) {
  const served = servedFamily(name, () => new Promise(() => {}), 1)
  served.open()
  return served
}

/** `body` run over `session` and its family `served`: the session closed and the family put back
 *  whatever happens. */
export async function servedRun(
  served: ReturnType<typeof servedFamily>,
  session: { close(): unknown },
  body: () => Promise<unknown>,
) {
  try {
    await body()
  } finally {
    await session.close()
    served.restore()
  }
}

/** The occlusion's family as the test serves it (`servedFamily`). */
export const servedOcclusion = (code: () => Promise<{ passSlot: PassSlotCode }>, refusals = 0) =>
  servedFamily('ambientOcclusion', code, refusals)

/** A session of the lit quad under the sun — wearing `surface` where given, the red one else —, the
 *  bounce off, on a device roomy enough for its shadows, `context` over its own (a row's scene
 *  objects, a world's word on its module), the device granted `limits` over the shadows' room (a
 *  real adapter's per-stage counts, for a row whose programs bind more than WebGPU's defaults): its
 *  runtime, its device's records, the commands its device recorded whose label holds `label`, the
 *  images it composed and rastered, and the compiles its frames wait for on its own handle of the
 *  device (`rt.gpu.device`, made at its preparation). */
export function litSession(
  context: Partial<EngineContext> = {},
  surface?: PageSurface,
  limits: Record<string, number> = {},
) {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, limits: { ...SHADOW_LIMITS, ...limits } })
  const sceneLights = sunAnd()
  const fixture = quadScene(surface)
  const made = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...fixture,
    gpuDevice: gpu.device,
    sceneLights,
    bounce: false,
    ...context,
  } as EngineContext
  const rt = createWebgpuPagesRuntime(made)
  const backend = webgpuPagesEngine(made, rt)
  const passes = (label: string) => gpu.commands.filter((command) => command.includes(label)).length
  return {
    rt,
    gpu,
    backend,
    passes,
    /** The images composed: one an image drawn (`Trillion3D HDR composition`). */
    drawnImages: () => passes('composition'),
    /** The images rastered, a capture's included: one a visibility pass. */
    rastered: () => passes('visibility primary'),
    waitedFor: () => heldCompiles(rt.gpu.device),
    close: () => disposeQuadRun(backend, fixture),
  }
}

/** What of a session's backend draws an image: its `render` and its `flush` (`flushedImage`). */
type Drawer = Parameters<typeof flushedImage>[0]

/** `count` images of `backend` drawn and flushed, the `image`-th under the camera `eye(image)`. */
export async function drawnUnder(
  backend: Drawer,
  count: number,
  eye: (image: number) => Parameters<Drawer['render']>[0],
) {
  for (let image = 0; image < count; image++) await flushedImage(backend, eye(image))
}

/** `count` images drawn and flushed, the camera sliding along X: none of them a still view's. */
export const draw = (backend: Drawer, count: number) =>
  drawnUnder(backend, count, (image) => cameraAt(image * 0.02, 5))

/** A session that draws its own images (`draw`, under its own camera: the rest grid's, the sorted
 *  layers'), or one of the lit quad, whose images `draw` draws, the camera sliding. */
export type Drawing =
  { draw(count: number): Promise<unknown> } | Pick<ReturnType<typeof litSession>, 'backend'>

/** `count` images of `session` drawn and flushed: by its own `draw` where it has one. */
export const drawImages = (session: Drawing, count: number) =>
  'draw' in session ? session.draw(count) : draw(session.backend, count)

/** A millisecond: what the images asked of the device lands meanwhile. */
export const aMillisecond = () => new Promise<void>((land) => setTimeout(land, 1))

/** Images of `session` drawn one by one (`drawImages`), `pause` after each — a millisecond, so what
 *  they asked lands —, until `done` or `most` of them: whether `done` holds. */
export async function drawnUntil(
  session: Drawing,
  done: () => boolean,
  most = 50,
  pause: () => Promise<unknown> = aMillisecond,
) {
  for (let image = 0; image < most && !done(); image++) {
    await drawImages(session, 1)
    await pause()
  }
  return done()
}

/** `count` images of `session` drawn, the camera sliding, a turn of the event loop after each: what
 *  its reads and compiles under way settle in. */
export async function settleImages(
  session: Pick<ReturnType<typeof litSession>, 'backend'>,
  count = 4,
) {
  await drawnUntil({ backend: session.backend }, () => false, count, turn)
}

/** `session` prepared and drawn three images (`drawImages`), its family `served` at once: its code
 *  never asked nor arrived. */
export async function drawnAskingNone(
  served: ReturnType<typeof servedFamily>,
  session: Drawing & { backend: { prepare(): Promise<unknown> } },
) {
  served.open()
  await session.backend.prepare()
  await drawImages(session, 3)
  assert.deepEqual([served.asked(), served.demand.arrived], [0, false], 'its family never loaded')
}

/** `session` drawn asking none of its family's code (`drawnAskingNone`), `absent` asserting what it
 *  drew without; the session closed and the family put back whatever happens. */
export async function drawnNeverLoading(
  served: ReturnType<typeof servedFamily>,
  session: Parameters<typeof drawnAskingNone>[1] & { close(): unknown },
  absent: () => void = () => {},
) {
  await servedRun(served, session, async () => {
    await drawnAskingNone(served, session)
    absent()
  })
}

/** `count` images of `backend` drawn and flushed under the still main camera (`camera`). */
export const drawStill = (backend: Drawer, count: number) => drawnUnder(backend, count, camera)

/** One image of `session` rendered at `at` along X, never flushed — a flush waits for what is
 *  swapped in —, a turn after it: asserted drawn, no frame held on a program whose label `held`
 *  matches (`what`). */
export async function renderedUnheld(session: SlotSession, at: number, held: RegExp, what: string) {
  const drawn = session.drawnImages()
  session.backend.render(cameraAt(at, 5))
  await turn()
  assert.equal(session.drawnImages(), drawn + 1, `drawn, never held on ${what}`)
  assert.equal(
    session.waitedFor().some((label) => held.test(label)),
    false,
    'no frame waits for its programs',
  )
}

/** The programs landed that the frame gate of `rt` is told of from the call on (`CAUSE.programLanded`),
 *  its gate's word mocked for the test `t`. */
export function landingsTold(t: TestContext, rt: ReturnType<typeof litSession>['rt']) {
  const landed = t.mock.method(rt.run.gate, 'resourcesChanged')
  return () =>
    landed.mock.calls.filter(({ arguments: [cause] }) => cause === CAUSE.programLanded).length
}

/** What a step reads of a session (`renderedUnheld`, `./slotArrival.fixture.ts`'s): the lit quad's
 *  (`litSession`) or a slot module's own. */
export type SlotSession = Pick<
  ReturnType<typeof litSession>,
  'backend' | 'waitedFor' | 'drawnImages'
>
