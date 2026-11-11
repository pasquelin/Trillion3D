// The page of `reflection-under-jitter.gpu.ts`: the reference proof's lamp world (a small bright lamp before a dim wall,
// `lampWorld`, its bounce off) and bulbs as bright, two pixels across, over a polished floor, which reflects them and the wall:
// an opaque metal mirror, whose reflection the trace answers (`reflectionPast`), or a half-transparent pane over nothing, whose
// reflection the march of the last lit image answers (`translucentScreen`, its front layer not traced). The lit image (before any
// antialiasing, what the next image's reflections read) is read over 64 drawn frames held steady, then over 64 drawn with the
// temporal antialiasing's own sub-pixel jitter; the mean light of the floor where it shows the lamp, the bulbs and the wall
// (`floorRegions`), each.
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { minOf } from '../../../packages/math/src/sequence/lists.ts'
import { autoKernel, computeReadback } from '../../kit/device/computeReadback.ts'
import { flat, held, LAMP, openWorld, pixelOf } from '../frame/referenceWorld.ts'
import { box, H, W } from '../frame/referenceReads.ts'
import { lampWorld } from '../frame/referenceTruth.ts'

type World = ReturnType<typeof createWorld>

/** The frames each run reads, after as many drawn and not read. */
const FRAMES = 64
/** The height of the floor's top, under the lamp. */
const FLOOR = -0.5
/** Bulbs before the wall above the lamp, as bright: cubes of `side`, two pixels across, their centres at `xs`, `y` and `z`. */
const BULBS = { xs: [-2.4, -1.2, 1.2, 2.4], y: 0.6, z: 0.3, side: 0.12 }

/** The lamp world over a polished floor at `FLOOR`, the bulbs (`BULBS`) above its lamp: an opaque metal mirror, or, `pane`, a
 *  half-transparent polished pane over nothing, its front layer not traced and the march of the last lit image on, so that its
 *  reflection is that march's. */
const floorWorld = (pane: boolean) => (world: World) => {
  lampWorld(false)(world)
  world.screenSpaceTracing = { reflectionMethod: 'scene' }
  if (pane)
    world.reflections = { reflectionFrontLayer: false, reflectionTranslucencyScreenQuality: 1 }
  const glow = material.meshStandard({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 60 })
  for (const x of BULBS.xs) {
    const bulb = object.mesh(geometry.box(BULBS.side, BULBS.side, BULBS.side), glow)
    bulb.position.set(x, BULBS.y, BULBS.z)
    world.scene.add(bulb)
  }
  const polished = { color: 0xffffff, metalness: 1, roughness: 0 }
  const floor = object.mesh(
    geometry.box(20, 0.02, 20),
    material.meshStandard(pane ? { ...polished, transparent: true, opacity: 0.5 } : polished),
  )
  floor.position.set(0, FLOOR - 0.01, 0)
  world.scene.add(floor)
}

/** The rectangle of pixels (`x0, y0` to `x1, y1` excluded) the mirror image under the floor of a square front face of `half` a
 *  side each way, centred at `x, y` and at the depth `z`, covers, three pixels wider each way. */
function mirroredBox(x: number, y: number, z: number, half: number) {
  const [left, top] = pixelOf(x - half, 2 * FLOOR - y + half, z)
  const [right, bottom] = pixelOf(x + half, 2 * FLOOR - y - half, z)
  return [left - 3, top - 3, right + 3, bottom + 3].map(Math.round) as [
    number,
    number,
    number,
    number,
  ]
}

/** The floor's pixels that show the lamp's front face and the bulbs' (`mirroredBox`), and those that show the wall alone (from
 *  three rows under the floor's far edge to two above the bulbs', eight pixels clear of the lamp's and four of the image's sides). */
function floorRegions() {
  const [x0, y0, x1, y1] = mirroredBox(0, 0, LAMP.z + LAMP.depth / 2, LAMP.half)
  const bulbs = BULBS.xs.map((x) =>
    mirroredBox(x, BULBS.y, BULBS.z + BULBS.side / 2, BULBS.side / 2),
  )
  const edge = Math.ceil(pixelOf(0, FLOOR, 0)[1]) + 3
  const under = minOf(bulbs.map((b) => b[1])) - 2
  return {
    lamp: box(x0, y0, x1, y1),
    bulbs: bulbs.flatMap((b) => box(...b)),
    wall: [...box(4, edge, x0 - 8, under), ...box(x1 + 8, edge, W - 4, under)],
  }
}

/** Each pixel's light in the lit image: its three channels' mean. */
const KERNEL = `@group(0) @binding(0) var lit:texture_2d<f32>;
@group(0) @binding(1) var<storage,read_write> out:array<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=${W}u||id.y>=${H}u){return;}
 let c=textureLoad(lit,vec2i(id.xy),0).rgb;
 out[id.y*${W}u+id.x]=(c.r+c.g+c.b)/3.0;
}`

/** The floor's mean light, steady and jittered, in the world `pane` names. */
async function site(pane: boolean) {
  const lit = await openWorld(undefined, floorWorld(pane))
  flat(lit.world)
  const steadyHeld = await held(lit.world)
  const rt = lit.runtime()!
  const { gpuDevice, engine } = sessionOf(lit.world)
  const device = gpuDevice as GPUDevice
  const pipeline = device.createComputePipeline(
    autoKernel(device.createShaderModule({ code: KERNEL })),
  )
  const regions = floorRegions()
  const frames = async (keep: boolean) => {
    const reader = await lit.world.diagnostic.time.open({ drawStill: true })
    const light = { lamp: [] as number[], bulbs: [] as number[], wall: [] as number[] }
    const jitters = new Set<string>()
    let drawn = 0
    for (let frame = 0; drawn < FRAMES && frame < 4 * FRAMES; frame++) {
      lit.world.render()
      await engine.flush({ image: false })
      const { verdict } = lit.frames.at(-1)!
      if (verdict !== 'drawn' && verdict !== 'noiseFinal') continue
      drawn++
      if (!keep) continue
      const kept = rt.gpu.reflection?.lit
      if (!kept?.held.valid) continue
      if (kept.held.jitter.some((offset) => offset !== 0)) jitters.add(kept.held.jitter.join())
      const pixels = (await computeReadback(device, pipeline, W * H * 4, [W / 8, H / 8], {
        inputs: [kept.image.view],
      })) as number[]
      for (const name of ['lamp', 'bulbs', 'wall'] as const)
        light[name].push(mean(regions[name].map((p) => pixels[p]!)))
    }
    reader.close()
    return {
      frames: light.lamp.length,
      jitters: jitters.size,
      lamp: mean(light.lamp),
      bulbs: mean(light.bulbs),
      wall: mean(light.wall),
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

export async function run() {
  return { floor: await site(false), pane: await site(true) }
}
