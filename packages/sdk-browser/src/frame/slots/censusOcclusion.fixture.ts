// The ambient occlusion alone, over the runtime its own tests draw it in (`occlusionRuntime`): the
// census of its passes (T1b), and T4's oracle, whether today's encode draws it under each combination of
// what decides it. Read by `census.test.ts`.
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { beginCamera } from '../backend/state/previousCamera.ts'
import { occlusionRuntime } from '../../lighting/ao/device/kit.fixture.ts'
import {
  ambientOcclusionMetrics,
  ambientOcclusionSettling,
  encodeAmbientOcclusion,
  occlusions,
} from '../../lighting/ao/kit.fixture.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { stableOf } from './censusData.fixture.ts'
import {
  NO_MARKS,
  deviceFacts,
  liveOf,
  marksOf,
  windowFacts,
  type CensusDevice,
  type WindowFacts,
} from './censusFacts.fixture.ts'
import { stillClock } from './censusHold.fixture.ts'
import { OCCLUSION } from './censusShapes.fixture.ts'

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
      metrics: stableOf(ambientOcclusionMetrics(occlusions.get(run.rt.gpu))) ?? null,
    }
  } finally {
    restoreClock()
  }
}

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

/** Whether a combination says yes to a dimension. */
type Combination = (dimension: OracleDimension) => boolean

/** A combination as its name in the oracle's table says it (`occlusionOracle`). */
export const combinationNamed = (name: string): Combination => {
  const said = name.split(', ')
  return (dimension) => said.includes(`${dimension} yes`)
}

/** What a runtime reads of combination `has`: its settings — a new object each time, read again
 *  (`settingsWatch`) —, whether the bounce is on, and its view, lit or raw (`clusters`). Written into
 *  the oracle's runtime, and into one the occlusion's row reads (`occlusionWanted.test.ts`). */
export function combinationInto(
  rt: Pick<WebgpuPagesRuntime, 'context' | 'bounce' | 'run'>,
  has: Combination,
) {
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
}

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
      combinationInto(rt, has)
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
