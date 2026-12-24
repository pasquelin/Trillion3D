// The page of `still-shares.gpu.ts` and `still-shares-guided.gpu.ts`: the emitter world with its bounce on (`lampWorld`, a small bright lamp before a dim
// wall), the camera still, drawn with the probes' shares off, then each on. The probes' output (the history the lighting reads) is read on
// the far wall (`wallRegions`): each frame's mean light and its grain (`grainOf`), then the means of the first and the last half of the
// frames read, which a light that feeds on itself moves apart.
import { held, openWorld } from '../frame/referenceWorld.ts'
import { heldReading } from '../frame/heldReading.ts'
import { H, W } from '../frame/referenceReads.ts'
import { lampWorld, wallRegions } from '../frame/referenceTruth.ts'
import { computeReadback } from '../../kit/device/computeReadback.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { DRAWN, grainOf, KERNEL, pairsOf } from './stillBounceUnderJitterPage.ts'

const AMORTIZED = { viewProbeAmortizedTracing: true }
/** What each run is read beside: the exact mode — a thousand rays a probe, no importance nor filter —, no most a ray adds and sixteen directions
 *  a texel, so the light the same traces find when nothing cuts it; and the probes with both shares off. */
const BESIDE = {
  reference: {
    viewProbeExactMode: true,
    viewProbeMaxRayIntensity: 1000,
    viewProbeMaxRayDirections: 16,
  },
  off: {},
}
/** Frames drawn before any is read, several of the longest history here (twenty images, guided), then those read: each half a whole turn of the
 *  eight directions at the longest period, eighty images, so that the halves part by the light alone. */
const WARM = 80
const READ = 160

/** The world opened with the probes' settings `options` and drawn still. */
async function drawnWith(options: object) {
  const lit = await openWorld(undefined, lampWorld(true), options)
  const { steadyHeld, device, engine, pipeline } = await heldReading(lit, KERNEL)
  const { far } = wallRegions()
  const pairs = pairsOf(far)
  const reading = { inputs: [] as GPUTextureView[], words: 'u32' as const }
  const reader = await lit.world.diagnostic.time.open({ drawStill: true })
  const lights: number[] = [],
    grains: number[] = []
  for (let frame = 0, shown = 0; shown < WARM + READ && frame < 4 * (WARM + READ); frame++) {
    lit.world.render()
    await engine.flush({ image: false })
    if (!DRAWN.has(lit.frames.at(-1)!.shown ?? '') || ++shown <= WARM) continue
    const { viewProbes } = lit.runtime()!.gpu
    if (!viewProbes?.indirect) continue
    reading.inputs = [viewProbes.indirect]
    const words = (await computeReadback(
      device,
      pipeline,
      W * H * 4,
      [W / 8, H / 8],
      reading,
    )) as number[]
    lights.push(mean(far.map((p) => (words[p] ? mean(unpackLightWord(words[p]!)) : 0))))
    grains.push(grainOf(words, pairs))
  }
  reader.close()
  const stillHeld = await held(lit.world)
  lit.close()
  const half = lights.length >> 1
  return {
    held: steadyHeld && stillHeld,
    frames: lights.length,
    light: mean(lights),
    grain: mean(grains),
    halves: [mean(lights.slice(0, half)), mean(lights.slice(half))],
  }
}

async function drawn(shares: Record<string, object>) {
  const runs: Record<string, Awaited<ReturnType<typeof drawnWith>>> = {}
  for (const [name, options] of Object.entries({ ...BESIDE, ...shares }))
    runs[name] = await drawnWith(options)
  return { runs }
}
export type StillShares = Awaited<ReturnType<typeof drawn>>

/** The probes traced a share an image. */
export const amortized = () =>
  drawn({
    'period 4': AMORTIZED,
    'period 10': { ...AMORTIZED, viewProbeAmortizedTracingPeriod: 10 },
    // The longest a page may ask, held to the history's images: fifteen of them here, the most a pixel's count tells.
    'period 16': {
      ...AMORTIZED,
      viewProbeAmortizedTracingPeriod: 16,
      viewProbeMaxFramesAccumulated: 16,
    },
  })

/** The rays guided, alone and with that share. */
export const guided = () =>
  drawn({
    'guided, every ray': { viewProbeGuidedRays: true, viewProbeGuidedRayShare: 1 },
    guided: { viewProbeGuidedRays: true },
    both: { ...AMORTIZED, viewProbeGuidedRays: true },
  })
