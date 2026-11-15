// What the frame census records (`census.fixture.ts`), run on the kit's device: whole sessions of the
// lit quad under the sun in each shape a pass slot must keep (T1), the ambient occlusion's own passes
// (T1b), the lit and blend programs of the contract keys (T2) and, for every combination of what decides
// it, whether today's occlusion draws (T4's oracle).
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SHADOW_LIMITS, quadScene } from '../backend/testScenes.fixture.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { unsettledMask, unsettledReasons } from '../loop/unsettled.ts'
import { word } from '../render/skyFollow.fixture.ts'
import { beginCamera } from '../backend/state/previousCamera.ts'
import { occlusionRuntime } from '../../lighting/ao/occlusion.fixture.ts'
import {
  ambientOcclusionMetrics,
  ambientOcclusionSettling,
  encodeAmbientOcclusion,
} from '../../lighting/ao/frame.ts'
import { createContractVariants } from '../../lighting/deferred/contractVariants.ts'
import { FULL_CONTRACT, type ContractKey } from '../../lighting/deferred/contractCuts.ts'
import { createDeferredView } from '../../lighting/deferred/view.ts'
import { createDeferredPlaceholders } from '../../lighting/deferred/setup.ts'
import { createWebgpuBlendPipelines } from '../../blend/pipelines.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import type { Engine, EngineContext, EngineView } from '../../session/engine/types.ts'
import {
  NO_MARKS,
  deviceFacts,
  liveOf,
  marksOf,
  metricFacts,
  stableOf,
  stillClock,
  trackFamilies,
  windowFacts,
  type CensusDevice,
  type DeviceFacts,
  type WindowFacts,
} from './census.fixture.ts'

/** What a session's frame did, and how the frame path judged its image: its verdict, whether it was
 *  held, why it was drawn, and the work it still owes (`unsettledReasons`). */
interface FrameCensus extends WindowFacts {
  name: string
  verdict: string
  held: boolean
  because: string | null
  unsettled: string[]
}

/** A whole session's census: its windows — its opening (made, prepared, given its shape) and each
 *  frame —, what its device made, what was alive before and after its release, the families it asked
 *  and its last metrics, times left out. */
interface SceneCensus extends DeviceFacts {
  frames: FrameCensus[]
  live: string[]
  liveAfterRelease: string[]
  familiesAsked: string[]
  metrics: unknown
}

/** A shape of the lit view: the settings and switches of its session over `WITHOUT_BOUNCE`, and
 *  what it is given once prepared — a diagnostic view, a sky word, a view beside the main one, which
 *  then draws after the main view in every frame. `lacks` and `reaches`, what its frames' commands must
 *  not and must hold: what proves the census sees the occlusion where it draws and only there. */
interface SceneShape {
  context?: Partial<EngineContext>
  open?: (backend: Engine) => Promise<EngineView | undefined>
  reaches?: readonly RegExp[]
  lacks?: readonly RegExp[]
}

/** A shape's opening that gives the engine a word and adds no view. */
const given = (act: (backend: Engine) => void) => async (backend: Engine) => (
  act(backend),
  undefined
)

/** The rectangle of the main view's canvas a view beside it is drawn at. */
const SIDE_RECT = { x: 4, y: 4, width: 16, height: 8 }

/** A pass of the ambient occlusion, or of its ray-traced method, by its label. */
const OCCLUSION = /ambient occlusion/

/** A draw of the lit program: its pipelines are named by their key (`DIRECT…`, `BOUNCE…`,
 *  `contractVariants.ts`). */
const LIT_DRAW = / ← (DIRECT|BOUNCE)/

/**
 * The session every shape starts from: the bounce off. The engine's own default has it on, where the
 * screen probes carry their own short-range occlusion and the ambient occlusion draws nothing
 * (`ambientOcclusionMode`): the lit view the occlusion draws in is the one without it.
 */
const WITHOUT_BOUNCE: Partial<EngineContext> = { bounce: false }

/**
 * THE SHAPES THE CENSUS RUNS, in the order it runs them: those that never draw the ambient occlusion
 * first (its switch off, the bounce on, a raw view), so that no family a later shape fetches has
 * arrived when they are recorded. Each name starts with the design's number of its shape; S9, the
 * occlusion laid over the screen probes' light (its mode `probes`), is the census's own.
 */
export const SCENE_SHAPES: Readonly<Record<string, SceneShape>> = {
  'S3 the lit view, the ambient occlusion off': {
    context: { ambientOcclusion: false },
    lacks: [OCCLUSION],
  },
  "S2 the lit view with the bounce, the engine's default": {
    context: { bounce: true },
    lacks: [OCCLUSION],
  },
  'S4 a raw diagnostic view': {
    open: given((backend) => backend.setDiagnostic('clusters')),
    lacks: [OCCLUSION],
  },
  'S1 the lit view: a sun, its shadows, every default but the bounce': {
    reaches: [OCCLUSION, LIT_DRAW],
  },
  "S9 the bounce with the ambient occlusion over the screen probes' light": {
    context: {
      bounce: true,
      ambientOcclusionWithScreenProbes: true,
      screenProbeShortRangeOcclusion: false,
    },
    reaches: [OCCLUSION, LIT_DRAW],
  },
  'S5 the lit view with a view beside the main one': {
    open: (backend) => backend.addView({ rect: SIDE_RECT }),
    reaches: [OCCLUSION],
  },
  // The sun is sampled too: with a sun alone and the directional lights left out, the sampled lighting
  // would light nothing.
  'S6 the lit view with the sampled lighting': {
    context: { sampledLights: true, sampledLightsDirectional: true },
    reaches: [OCCLUSION],
  },
  'S7 the lit view under a sky word with its sky light and clouds': {
    open: given((backend) => backend.applySky(word({ skyLight: true, clouds: true }))),
    reaches: [OCCLUSION],
  },
  'S8 a debug view of the lit image': {
    open: given((backend) => backend.setDiagnostic('virtual-shadow-map-shadow-factor')),
    reaches: [OCCLUSION],
  },
}

/** The front camera, 5 m before the quad, slid `x` metres along X: the quad in sight. */
const sliding = (x: number) => cameraAt(x, 5)

/** The frames of a census, in order: three drawn from a camera that moves, then one still. */
const FRAMES: readonly (readonly [name: string, x: number])[] = [
  ['drawn 1', 0],
  ['drawn 2', 0.02],
  ['drawn 3', 0.04],
  ['still', 0.04],
]

/** Where the view beside the main one looks from: aside, the quad in sight. */
const SIDE_X = 0.5

/** How the frame path judged the last image of `rt`, and what it still owes. */
const judged = (rt: WebgpuPagesRuntime) => ({
  verdict: rt.run.frameVerdict,
  held: rt.run.frameHeld,
  because: rt.run.drawnBecause,
  unsettled: unsettledReasons(unsettledMask(rt)),
})

/**
 * The census of one session of the lit quad under the sun in `shape` (`SceneShape`), on a kit's device
 * roomy enough for the shadows (`SHADOW_LIMITS`), its pipelines built at the call: made, prepared and
 * given its shape (the window `opening`), then each of `FRAMES` drawn and flushed — the view beside the
 * main one drawn after it —, then released. The CPU clock stands still throughout (`stillClock`).
 */
export async function censusScene(shape: SceneShape): Promise<SceneCensus> {
  installGpuGlobals()
  const restoreClock = stillClock()
  const asked = trackFamilies()
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const scene = quadScene()
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  try {
    const context = {
      textureCaches: createTextureCaches(createPageCache()),
      maxResidentPages: 2,
      viewport: [32, 32],
      ...scene,
      gpuDevice: gpu.device,
      sceneLights,
      ...WITHOUT_BOUNCE,
      ...shape.context,
    } as EngineContext
    const rt = createWebgpuPagesRuntime(context)
    const backend = webgpuPagesEngine(context, rt)
    await backend.prepare()
    const side = await shape.open?.(backend)
    const frames: FrameCensus[] = [
      { name: 'opening', ...judged(rt), ...windowFacts(gpu, NO_MARKS) },
    ]
    for (const [name, x] of FRAMES) {
      const from = marksOf(gpu)
      backend.render(sliding(x))
      side?.render(sliding(SIDE_X), 0)
      await backend.flush()
      frames.push({ name, ...judged(rt), ...windowFacts(gpu, from) })
    }
    const metrics = metricFacts(backend.metrics())
    const live = liveOf(gpu)
    await side?.release()
    await backend.dispose()
    return {
      frames,
      ...deviceFacts(gpu),
      live,
      liveAfterRelease: liveOf(gpu),
      familiesAsked: asked.names(),
      metrics,
    }
  } finally {
    scene.geometry.dispose()
    scene.material.dispose()
    asked.restore()
    restoreClock()
  }
}

/** The commands of every frame of a scene's census, the opening's included. */
export const commandsOf = (census: SceneCensus) => census.frames.flatMap((frame) => frame.commands)

/** The occlusion's settings of the census of its own passes: the default method, and the horizon. */
export const OCCLUSION_METHODS: Readonly<Record<string, Record<string, unknown>>> = {
  disc: {},
  horizon: { ambientOcclusionMethod: 'horizon' },
}

/**
 * The census of the ambient occlusion's own passes (T1b), over the runtime its tests draw it in
 * (`occlusionRuntime`: the lit view, no bounce): the runtime's making (`opening`), then three images,
 * each encoded until its programs have compiled and it draws; each image with whether the occlusion
 * still settles. What the device made, what is alive and the occlusion's metrics after the third.
 */
export async function occlusionCensus(options: Record<string, unknown>) {
  installGpuGlobals()
  const restoreClock = stillClock()
  try {
    const run = await occlusionRuntime(options)
    const device: CensusDevice = run.h
    const images: (WindowFacts & { name: string; settling: boolean })[] = []
    let from = marksOf(device)
    const opening = windowFacts(device, NO_MARKS)
    for (const name of ['image 1', 'image 2', 'image 3']) {
      await run.encode()
      images.push({
        name,
        settling: ambientOcclusionSettling(run.rt),
        ...windowFacts(device, from),
      })
      from = marksOf(device)
    }
    return {
      opening,
      images,
      ...deviceFacts(device),
      live: liveOf(device),
      metrics: stableOf(ambientOcclusionMetrics(run.rt.gpu.ambientOcclusion)) ?? null,
    }
  } finally {
    restoreClock()
  }
}

/** The contract keys whose programs the census pins (T2): every code path, the lobes left out, the
 *  sampled lighting on (off is the first), the heterogeneous volumes' shadows read. */
export const PROGRAM_KEYS: Readonly<Record<string, ContractKey>> = {
  full: FULL_CONTRACT,
  lobeless: { ...FULL_CONTRACT, lobeless: true },
  sampled: { ...FULL_CONTRACT, sampled: true },
  volumeShadow: { ...FULL_CONTRACT, volumeShadow: true },
}

/** What a kit's device made while `build` ran on it, and the failures `build` heard. */
async function programsMadeBy(
  build: (device: GPUDevice, failed: (e: unknown) => void) => Promise<void>,
) {
  installGpuGlobals()
  const gpu = fakeDevice()
  const failures: unknown[] = []
  await build(gpu.device, (error) => void failures.push(error))
  if (failures.length) throw failures[0]
  const { pipelines, bindGroupLayouts, pipelineLayouts } = deviceFacts(gpu)
  return { pipelines, bindGroupLayouts, pipelineLayouts }
}

/** The opaque lit programs a first frame of `key` asks, with the probes or without (`bounce`),
 *  precompiled with their twin as the lighting precompiles them, on a device of their own. */
export const opaquePrograms = (key: ContractKey, bounce: boolean) =>
  programsMadeBy(async (device, onFailure) => {
    const bindings = {
      uniform: createDeferredView(device).buffer,
      placeholders: createDeferredPlaceholders(device),
    }
    const variants = createContractVariants(device, bindings, undefined, { onFailure })
    await variants.precompile(bounce, key)
    variants.release()
  })

/** The blend programs of one plain blended surface under `key`, precompiled, on a device of their
 *  own. */
export const blendPrograms = (key: ContractKey) =>
  programsMadeBy(async (device, onFailure) => {
    const items = [
      { surface: surfaceOf(G.basicSurface()), transmissive: false },
    ] as unknown as BlendGpuItem[]
    await createWebgpuBlendPipelines(device, items, undefined, true, undefined, false, {
      lit: { precompile: true, key, onFailure },
    })
  })

/** What decides whether the occlusion draws (T4), in the order a combination's name lists them. */
const ORACLE_DIMENSIONS = [
  'on',
  'intensity',
  'horizon',
  'rayTraced',
  'bounce',
  'shortRange',
  'withProbes',
  'lit',
] as const
type OracleDimension = (typeof ORACLE_DIMENSIONS)[number]

/** The turns an image of the oracle is encoded again while its programs compile. */
const ORACLE_TURNS = 100

/** One turn of the event loop: a compile the kit's device answers lands. */
const nextTurn = () => new Promise<void>((done) => setImmediate(done))

/**
 * T4'S ORACLE: for each of the 256 combinations of the occlusion switched on or off, an intensity of 1
 * or 0, the horizon method or the disc, the ray-traced occlusion asked or not, the bounce on or off, the
 * probes' short-range occlusion on or off, the occlusion over the screen probes' light or not, and a lit
 * view or a raw one (`clusters`), whether today's encode records a pass of the occlusion (`pass`), and
 * whether it leaves the lighting a mode and share that are not zero (`word`), over the runtime its
 * tests draw it in. One runtime walks every combination, each its settings anew and one image, encoded
 * again each turn till it draws or `ORACLE_TURNS` passed.
 */
export async function occlusionOracle() {
  installGpuGlobals()
  const restoreClock = stillClock()
  try {
    const { rt, h, camera } = await occlusionRuntime()
    const deferred = rt.gpu.deferred!
    const tell = deferred.setAmbientOcclusion
    let told: readonly number[] = [0, 0]
    deferred.setAmbientOcclusion = (mode: number, amount: number) => {
      told = [mode, amount]
      tell(mode, amount)
    }
    const table: Record<string, string> = {}
    for (let set = 0; set < 1 << ORACLE_DIMENSIONS.length; set++) {
      const has = (dimension: OracleDimension) =>
        (set & (1 << ORACLE_DIMENSIONS.indexOf(dimension))) !== 0
      // A new object each combination: the settings are read again (`settingsWatch`).
      rt.context = {
        ambientOcclusion: has('on'),
        ambientOcclusionIntensity: has('intensity') ? 1 : 0,
        ambientOcclusionMethod: has('horizon') ? 'horizon' : 'disc',
        rayTracedAmbientOcclusion: has('rayTraced') ? 'on' : 'off',
        screenProbeShortRangeOcclusion: has('shortRange'),
        ambientOcclusionWithScreenProbes: has('withProbes'),
      } as unknown as EngineContext
      rt.bounce.wanted = has('bounce')
      rt.run.diagnostic = has('lit') ? 'beauty' : 'clusters'
      rt.run.frame++
      beginCamera(rt, camera)
      let pass = false
      for (let turn = 0; !pass && turn < ORACLE_TURNS; turn++) {
        const from = h.commands.length
        encodeAmbientOcclusion(rt, h.encoder, camera)
        pass = h.commands.slice(from).some((command) => OCCLUSION.test(command))
        if (!pass) await nextTurn()
      }
      const word = told.some((value) => value !== 0)
      const name = ORACLE_DIMENSIONS.map((d) => `${d} ${has(d) ? 'yes' : 'no'}`).join(', ')
      table[name] = pass && word ? 'pass, word' : pass ? 'pass' : word ? 'word' : 'none'
    }
    return table
  } finally {
    restoreClock()
  }
}
