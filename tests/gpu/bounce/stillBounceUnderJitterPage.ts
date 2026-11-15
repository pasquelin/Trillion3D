// The page of `still-bounce-under-jitter.gpu.ts`: the reference proof's emitter world with its bounce on (`lampWorld`, a small bright
// lamp before a dim wall), its screen probes at their own settings, their probes filtered in time too (`screenProbeTemporalFilterProbes`),
// so that every history they read is read: the pixels' (`spReproject`), the probes' light the directions are drawn by
// (`spHistoryLighting`) and the probes' own (`spHistoryRadiance`). Its rays meet the lamp a few at a time: the probes' output (the
// history the lighting reads, before any antialiasing) holds a grain, which the history smooths over the images and a still view keeps
// in place. That output is read on the far wall (`wallRegions`) over `BATCHES` batches of drawn frames held steady, then as many drawn
// with the temporal antialiasing's own sub-pixel jitter: each frame's grain, the mean step of light between a pixel and its right and
// lower neighbours over their mean light, and each batch's mean.
import { openWorld, flat, held } from '../frame/referenceWorld.ts'
import { H, W } from '../frame/referenceReads.ts'
import { lampWorld, wallRegions } from '../frame/referenceTruth.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { SCREEN_PROBE_CONSTANTS } from '../../../packages/sdk-core/src/bounce/screenProbeLevels.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { alignUp } from '../../../packages/math/src/scalar/integers.ts'

/** The frames of a batch: two of the longest history a pixel holds (`maxFramesAccumulated`), so that two batches share little of
 *  it, in whole turns of the probes' tile jitter (`tileJitters`); and the batches each run reads. */
const { maxFramesAccumulated: LONGEST, tileJitters: TURN } = SCREEN_PROBE_CONSTANTS
const BATCH = alignUp(2 * LONGEST, TURN)
const BATCHES = 12
/** The verdicts of a frame drawn and shown. */
const DRAWN = new Set(['drawn', 'noiseFinal'])

/** Each pixel's light word where it holds light, none (zero) where it holds none. */
const KERNEL = `@group(0) @binding(0) var probes:texture_2d<u32>;
@group(0) @binding(1) var<storage,read_write> out:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=${W}u||id.y>=${H}u){return;}
 let words=textureLoad(probes,vec2i(id.xy),0);
 out[id.y*${W}u+id.x]=select(0u,words.x,words.w!=0u);
}`

/** The pairs of pixels of `region` side by side, a pixel and its right neighbour, a pixel and its lower one. */
function pairsOf(region: number[]) {
  const inside = new Set(region)
  const pairs: [number, number][] = []
  for (const p of region) {
    if (p % W < W - 1 && inside.has(p + 1)) pairs.push([p, p + 1])
    if (inside.has(p + W)) pairs.push([p, p + W])
  }
  return pairs
}

/** The grain of a frame of light words `words` over `pairs`: the mean step of light between the two pixels of a pair over their mean
 *  light, a pair one of whose pixels holds none left out. */
function grainOf(words: number[], pairs: readonly [number, number][]) {
  const light = words.map((word) => (word ? mean(unpackLightWord(word)) : 0))
  let step = 0,
    both = 0
  for (const [a, b] of pairs) {
    if (!light[a] || !light[b]) continue
    step += Math.abs(light[a]! - light[b]!)
    both += light[a]! + light[b]!
  }
  return (2 * step) / both
}

export async function run() {
  const lit = await openWorld(undefined, lampWorld(true), { screenProbeTemporalFilterProbes: true })
  flat(lit.world)
  const steadyHeld = await held(lit.world)
  const { gpuDevice, engine } = sessionOf(lit.world)
  const device = gpuDevice as GPUDevice
  const kernel = device.createComputePipeline(
    autoKernel(device.createShaderModule({ code: KERNEL })),
  )
  const pairs = pairsOf(wallRegions().far)
  /** `batches` batches of drawn frames, each frame's grain read where `read`: the batches' means and theirs, the frames read and the
   *  jitters they were drawn with. */
  const drawFrames = async (batches: number, read: boolean) => {
    const reader = await lit.world.diagnostic.time.open({ drawStill: true })
    const grains: number[] = []
    const jitters = new Set<string>()
    const count = batches * BATCH
    for (let frame = 0, drawn = 0; drawn < count && frame < 4 * count; frame++) {
      lit.world.render()
      await engine.flush({ image: false })
      if (!DRAWN.has(lit.frames.at(-1)!.verdict ?? '')) continue
      drawn++
      const { screenProbes, temporal } = lit.runtime()!.gpu
      if (!read || !screenProbes?.indirect) continue
      if (temporal?.frame.active) jitters.add(temporal.frame.jitter.join())
      const words = await computeReadback(device, kernel, W * H * 4, [W / 8, H / 8], {
        inputs: [screenProbes.indirect],
        words: 'u32',
      })
      grains.push(grainOf(words as number[], pairs))
    }
    reader.close()
    const means = Array.from({ length: Math.floor(grains.length / BATCH) }, (_, i) =>
      mean(grains.slice(i * BATCH, (i + 1) * BATCH)),
    )
    return { frames: grains.length, jitters: jitters.size, grain: mean(means), batches: means }
  }
  await drawFrames(2, false)
  const steady = await drawFrames(BATCHES, true)
  lit.world.temporalAntialiasing = 'high'
  await drawFrames(2, false)
  const jittered = await drawFrames(BATCHES, true)
  const jitteredHeld = await held(lit.world)
  lit.close()
  return { held: steadyHeld && jitteredHeld, frames: BATCHES * BATCH, steady, jittered }
}
