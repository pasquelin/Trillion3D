// The page of `still-shares.gpu.ts`: the emitter world with its bounce on (`lampWorld`, a small bright lamp before a dim
// wall), the camera still, drawn with every probe traced, then a share of them an image. The probes' output (the history the lighting reads) is read on
// the far wall (`wallRegions`): each frame's mean light and its grain (`grainOf`), then the means of the first and the last half of the
// frames read, which a light that feeds on itself moves apart.
import { held, openWorld } from '../frame/referenceWorld.ts'
import { heldReading } from '../frame/heldReading.ts'
import { H, W } from '../frame/referenceReads.ts'
import { lampWorld, wallRegions } from '../frame/referenceTruth.ts'
import { computeReadback } from '../../kit/device/computeReadback.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import type { WebgpuPagesRuntime as Runtime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { DRAWN, grainOf, KERNEL, pairsOf } from './stillBounceUnderJitterPage.ts'

const AMORTIZED = { viewProbeAmortizedTracing: true }
/** What each run is read beside: the exact mode — a thousand rays a probe, no importance nor filter —, no most a ray adds and sixteen directions
 *  a texel, so the light the same traces find when nothing cuts it; and the probes, every one traced. */
const BESIDE = {
  reference: {
    viewProbeExactMode: true,
    viewProbeMaxRayIntensity: 1000,
    viewProbeMaxRayDirections: 16,
  },
  off: {},
}
/** The probes traced a share an image. */
const SHARES = {
  'period 4': AMORTIZED,
  'period 10': { ...AMORTIZED, viewProbeAmortizedTracingPeriod: 10 },
  // The longest a page may ask, with a history as long: the period is held to it.
  'period 16': {
    ...AMORTIZED,
    viewProbeAmortizedTracingPeriod: 16,
    viewProbeMaxFramesAccumulated: 16,
  },
}
/** The images of a whole turn of the eight directions at the longest period here: sixteen images each. */
const TURN = 8 * 16
/** Frames drawn before any is read, a whole turn, several of the longest history here (sixteen images), then those read: each half a
 *  whole turn, so that the halves part by the light alone. */
const WARM = TURN
const READ = 2 * TURN

/** The world opened with the probes' settings `options` and drawn still: `warm` images, then `read` of them, each given to `seen` once its
 *  probes hold a light. Whether the view was held, before the images and after. */
export async function drawnStill(
  options: object,
  { warm, read }: { warm: number; read: number },
  seen: (reading: Awaited<ReturnType<typeof heldReading>>, runtime: Runtime) => Promise<unknown>,
) {
  const lit = await openWorld(undefined, lampWorld(true), options)
  const reading = await heldReading(lit, KERNEL)
  const reader = await lit.world.diagnostic.time.open({ drawStill: true })
  for (let frame = 0, shown = 0; shown < warm + read && frame < 4 * (warm + read); frame++) {
    lit.world.render()
    await reading.engine.flush({ image: false })
    if (!DRAWN.has(lit.frames.at(-1)!.shown ?? '') || ++shown <= warm) continue
    const runtime = lit.runtime()!
    if (runtime.gpu.viewProbes?.indirect) await seen(reading, runtime)
  }
  reader.close()
  const stillHeld = await held(lit.world)
  lit.close()
  return reading.steadyHeld && stillHeld
}

/** The light and the grain of the far wall over the frames read of the probes under `options`. */
async function drawnWith(options: object) {
  const { far } = wallRegions()
  const pairs = pairsOf(far)
  const lights: number[] = [],
    grains: number[] = []
  const still = await drawnStill(options, { warm: WARM, read: READ }, async (reading, rt) => {
    const { device, pipeline } = reading
    const words = (await computeReadback(device, pipeline, W * H * 4, [W / 8, H / 8], {
      inputs: [rt.gpu.viewProbes!.indirect!],
      words: 'u32',
    })) as number[]
    lights.push(mean(far.map((p) => (words[p] ? mean(unpackLightWord(words[p]!)) : 0))))
    grains.push(grainOf(words, pairs))
  })
  const half = lights.length >> 1
  return {
    held: still,
    frames: lights.length,
    light: mean(lights),
    grain: mean(grains),
    halves: [mean(lights.slice(0, half)), mean(lights.slice(half))],
  }
}

export async function run() {
  const runs: Record<string, Awaited<ReturnType<typeof drawnWith>>> = {}
  for (const [name, options] of Object.entries({ ...BESIDE, ...SHARES }))
    runs[name] = await drawnWith(options)
  return { runs }
}
