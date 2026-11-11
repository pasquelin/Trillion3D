// The page of `bounce-under-jitter.gpu.ts`: the reference proof's emitter world (a small bright lamp before a dim wall), its screen
// probes in their own reference mode (`screenProbeReferenceMode`: a thousand rays a probe, no importance sampling, every pixel integrated
// numerically), so that a probe's light is its rays' mean, not the luck of the one ray that meets the lamp. The probes' output (the
// history the lighting reads, before any antialiasing) is read over 64 drawn frames held steady, then over 64 drawn with the
// temporal antialiasing's own sub-pixel jitter; the mean light of the far wall and of the halo round the lamp, each.
import { openWorld, emitter, flat, held } from '../frame/referenceWorld.ts'
import { box, H, W } from '../frame/referenceReads.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { runtimeKeepingEngine } from '../../kit/device/pagesRuntime.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { unpackLightWord } from '../../../packages/sdk-browser/src/gpu/core/smallFloat.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'

type World = Awaited<ReturnType<typeof openWorld>>['world']

/** The frames each run reads, after as many drawn and not read. */
const FRAMES = 64

const scene = (world: World) => {
  emitter(world)
  world.bounce = true
  world.exposure = 1.8
  world.screenSpaceTracing = { reflectionMethod: 'off', globalIlluminationMethod: 'off' }
  world.ambientOcclusion = { ambientOcclusion: false }
  world.film = { quantizationDitheringBits: 32 }
}

const away = (p: number) => length2((p % W) + 0.5 - W / 2, Math.floor(p / W) + 0.5 - H / 2)
const REGIONS = {
  far: box(0, 0, W, H).filter((p) => away(p) > 24),
  halo: box(0, 0, W, H).filter((p) => away(p) > 5 && away(p) < 12),
}

/** Each pixel's history: its light word and whether it holds one. */
const KERNEL = `@group(0) @binding(0) var history:texture_2d<u32>;
@group(0) @binding(1) var<storage,read_write> out:array<u32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=${W}u||id.y>=${H}u){return;}
 let words=textureLoad(history,vec2i(id.xy),0);
 let i=(id.y*${W}u+id.x)*2u;
 out[i]=words.x;
 out[i+1u]=words.w;
}`

export async function run() {
  const { factory, runtime } = runtimeKeepingEngine()
  const lit = await openWorld({ factor: 4 }, scene, {
    engine: factory,
    screenProbeReferenceMode: true,
  } as never)
  flat(lit.world)
  const steadyHeld = await held(lit.world)
  const rt = runtime()!
  const device = sessionOf(lit.world).gpuDevice as GPUDevice
  const pipeline = device.createComputePipeline(
    autoKernel(device.createShaderModule({ code: KERNEL })),
  )
  const frames = async (keep: boolean) => {
    const reader = await lit.world.diagnostic.time.open({ drawStill: true })
    const light = { far: [] as number[], halo: [] as number[] }
    const jitters = new Set<string>()
    let drawn = 0
    for (let frame = 0; drawn < FRAMES && frame < 4 * FRAMES; frame++) {
      lit.world.render()
      await sessionOf(lit.world).engine.flush({ image: false })
      const verdict = sessionOf(lit.world).engine.metrics().frameVerdict
      if (verdict !== 'drawn' && verdict !== 'noiseFinal') continue
      drawn++
      if (!keep) continue
      const temporal = rt.gpu.temporal?.frame
      if (temporal?.active) jitters.add(temporal.jitter.join())
      const history = rt.gpu.screenProbes?.indirect
      if (!history) continue
      const words = (await computeReadback(device, pipeline, W * H * 8, [W / 8, H / 8], {
        inputs: [history],
        words: 'u32',
      })) as number[]
      for (const [name, pixels] of Object.entries(REGIONS)) {
        const kept = pixels.filter((p) => words[p * 2 + 1] !== 0)
        light[name as keyof typeof light].push(
          mean(kept.map((p) => mean(unpackLightWord(words[p * 2]!)))),
        )
      }
    }
    reader.close()
    return {
      frames: light.far.length,
      jitters: jitters.size,
      far: mean(light.far),
      halo: mean(light.halo),
    }
  }
  await frames(false)
  const steady = await frames(true)
  lit.world.temporalAntialiasing = 'high'
  await frames(false)
  const jittered = await frames(true)
  const jitteredHeld = await held(lit.world)
  lit.close()
  return { held: steadyHeld && jitteredHeld, steady, jittered }
}
