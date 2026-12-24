// Page of the proof of the water out of view (`water-out-of-view.gpu.ts`): an unlit floor under a sun, thin water over the part of it
// a camera sees one way and none the other. `turn`: the world opened with its back to the water, the camera then turned to it, the
// first image drawn read before any other, with the one held after it; then away and back. `longTurn`: the return after a long look away,
// under a bounced light the water scatters. `cost`: the passes of the view without the
// water and the GPU's time of them, the water in the scene and taken out of it, round after round.
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { TRANSLUCENT_BOUNCE_PASS } from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { watchDevices } from '../../kit/device/deviceWatch.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { flatWorld, frame, settled, type World } from '../world/appendProof.ts'
import { settleBy } from '../world/proofWorld.ts'
import { flat, waterMaterial } from './waterTargetSizePage.ts'

const EYE = [0, 8, 0]
const TO_WATER = { eye: EYE, at: [14, 0, 0] },
  AWAY = { eye: EYE, at: [-14, 0, 0] }
const STILL = { thinWaterReflection: 'disabled' } as const

/** The floor, a bar each way, and the water one way. */
function furnish(world: World) {
  const water = flat(12, 12, [14, 2, 0], waterMaterial([0.002, 0.001, 0.0005], 1.33))
  const bar = () => material.meshBasic({ color: [0.05, 0.05, 0.05] })
  world.scene.add(
    light.directional({ intensity: 2, position: [6, 6, 0] }),
    flat(80, 80, [0, 0, 0], material.meshBasic({ color: [0.6, 0.5, 0.4] })),
    flat(0.5, 80, [14, 0.01, 0], bar()),
    flat(0.5, 80, [-14, 0.01, 0], bar()),
    water,
  )
  world.camera.up.set(0, 1, 0)
  return water
}

export async function turn() {
  const watch = watchDevices(() => false)
  const { world, canvas, ready } = flatWorld('#000000', { renderScale: 1 }, [320, 240])
  ;(canvas as unknown as { readable: boolean }).readable = true
  /** The passes of the water encoded since they were last read. */
  const passes = () =>
    watch.take().passes.filter((name) => name.startsWith('Trillion3D water')).length
  const seen = async () => [...(await canvasImage(world))]
  /** One image from `look`, read as it is drawn. */
  const once = async (look: typeof AWAY) => {
    world.camera.position.set(look.eye[0]!, look.eye[1]!, look.eye[2]!)
    world.camera.lookAt(look.at[0]!, look.at[1]!, look.at[2]!)
    world.camera.updateMatrixWorld(true)
    const before = lastFrameOf(world)?.frame
    world.render()
    return { pixels: await seen(), images: Number(lastFrameOf(world)?.frame) - Number(before) }
  }
  try {
    await ready
    world.thinWater = STILL
    furnish(world)
    await frame(world, AWAY)
    await settled(world, sessionOf(world).gpuDevice!, '', AWAY)
    const errors = watch.take().errors
    // A step aside: the view at rest would draw no image.
    await once({ eye: [0, 8, 0.01], at: AWAY.at })
    const away = passes()
    const first = await once(TO_WATER)
    const entered = passes()
    await settled(world, sessionOf(world).gpuDevice!, '', TO_WATER)
    const held = await seen()
    await frame(world, AWAY)
    const back = await once(TO_WATER)
    world.thinWater = { ...STILL, thinWater: false }
    await settled(world, sessionOf(world).gpuDevice!, '', TO_WATER)
    const without = await seen()
    return { first, held, back, without, away, entered, errors: errors.concat(watch.take().errors) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The images drawn away from the water before a return: more than the light volume's probes are kept unread (8). */
const LONG = 12

/** The channels of `pixels` in the middle quarter of a 320 × 240 image, which the water fills. */
const middleOf = (pixels: readonly number[]) =>
  pixels.filter((_, at) => {
    const x = (at >> 2) % 320,
      y = Math.floor((at >> 2) / 320)
    return (at & 3) < 3 && x >= 80 && x < 240 && y >= 60 && y < 180
  })

/** Returns to a water that scatters the bounced light of a bright panel over it, each after `LONG` drawn images away: the first image
 *  and the one held after it. `kept`: a pane out of both views keeps the light volume made all along, as were the water in view. */
async function returnsAfterLong(kept: boolean) {
  const watch = watchDevices(() => false)
  const { world, canvas, ready } = flatWorld('#000000', { renderScale: 1 }, [320, 240])
  ;(canvas as unknown as { readable: boolean }).readable = true
  const place = (look: typeof AWAY, aside = 0) => {
    world.camera.position.set(look.eye[0]!, look.eye[1]!, look.eye[2]! + aside)
    world.camera.lookAt(look.at[0]!, look.at[1]!, look.at[2]!)
    world.camera.updateMatrixWorld(true)
  }
  const seen = async () => middleOf([...(await canvasImage(world))])
  try {
    await ready
    world.thinWater = STILL
    world.bounce = true
    const water = flat(12, 12, [14, 2, 0], waterMaterial([0.0005, 0.0005, 0.0005], 1.33, 0.02))
    const floor = object.mesh(
      geometry.box(80, 0.2, 80),
      material.meshStandard({ color: 0x9a9a9a, roughness: 1 }),
    )
    const panel = object.mesh(
      geometry.box(10, 0.2, 10),
      material.meshStandard({ color: 0x000000, emissive: 0xffffff, emissiveIntensity: 8 }),
    )
    floor.position.set(0, -0.1, 0)
    // Over the water, past the top of the image: no lamp nor sun, all the water shows comes by the bounce.
    panel.position.set(14, 11, 0)
    world.scene.add(floor, panel, water)
    if (kept)
      world.scene.add(
        flat(1, 1, [0, 60, 0], material.meshStandard({ transparent: true, opacity: 0.5 })),
      )
    world.camera.up.set(0, 1, 0)
    const device = () => sessionOf(world).gpuDevice!
    await frame(world, TO_WATER)
    await settled(world, device(), '', TO_WATER)
    const errors = watch.take().errors
    const returns: { first: number[]; held: number[]; away: number; volume: number }[] = []
    const time = await world.diagnostic.time.open({ every: 1 })
    /** The passes of the volume in the newest image the GPU's timer told, none where it told none since image `from`. */
    const volumePasses = (from: number) => {
      const sample = lastFrameOf(world)?.gpuPassMs
      return sample && sample.frame > from
        ? sample.passes.filter(({ name }) => name === TRANSLUCENT_BOUNCE_PASS).length
        : NaN
    }
    for (let round = 0; round < 3; round++) {
      const from = Number(lastFrameOf(world)?.frame)
      // Each a step aside: a view at rest draws no image.
      for (let k = 0; k < LONG; k++) {
        place(AWAY, (k + 1) * 0.01)
        world.render()
        await device().queue.onSubmittedWorkDone()
      }
      const away = Number(lastFrameOf(world)?.frame) - from,
        volume = volumePasses(from)
      place(TO_WATER)
      world.render()
      const first = await seen()
      await settled(world, device(), '', TO_WATER)
      for (let k = 0; k < 40; k++) {
        place(TO_WATER, (k & 1) * 1e-4)
        world.render()
        await device().queue.onSubmittedWorkDone()
      }
      place(TO_WATER)
      world.render()
      returns.push({ first, held: await seen(), away, volume })
    }
    time.close()
    world.translucentBounce = { translucentBounce: false }
    await settled(world, device(), '', TO_WATER)
    return { returns, unlit: await seen(), errors: errors.concat(watch.take().errors) }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The volume at rest while the camera looks away; and made all along. */
export const longTurn = () => returnsAfterLong(false)
export const longTurnKept = () => returnsAfterLong(true)

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1] ?? NaN

/** The passes of an image, `label x times`, where `images` holds each image's: the times a label runs in the middle one, so that a pass
 *  that waits for work now and then (a stream, a feedback) reads the same whatever images it skipped. */
function passList(images: Map<string, number>[]) {
  const labels = new Set(images.flatMap((image) => [...image.keys()]))
  return [...labels]
    .map((label) => `${label} x ${median(images.map((image) => image.get(label) ?? 0))}`)
    .filter((line) => !line.endsWith(' x 0'))
    .sort()
}

export async function cost(rounds = 25, frames = 60) {
  const { world, canvas, ready } = flatWorld('#000000', { renderScale: 1 }, [1920, 1080])
  try {
    await ready
    const water = furnish(world)
    await frame(world, AWAY)
    const time = await world.diagnostic.time.open({ every: 1 }),
      device = sessionOf(world).gpuDevice!
    const measured = { withWater: [] as number[], without: [] as number[] },
      encoded = { withWater: [] as Map<string, number>[], without: [] as Map<string, number>[] }
    for (let round = 0; round < rounds; round++)
      // The order turns over from one round to the next: neither is always the one measured first.
      for (const wet of round & 1 ? [false, true] : [true, false]) {
        const name = wet ? 'withWater' : 'without'
        if (wet) world.scene.add(water)
        else world.scene.remove(water)
        await settled(world, device, '', AWAY)
        const image: number[] = []
        let last = -1
        for (let k = 0; k < frames; k++) {
          // A hair's move an image: every image is drawn, none held.
          world.camera.position.set(EYE[0]! + (k & 1) * 1e-4, EYE[1]!, EYE[2]!)
          world.camera.updateMatrixWorld(true)
          const metrics = await settleBy(device, () => (world.render(), lastFrameOf(world)), 0)
          const sample = metrics?.gpuPassMs
          if (!sample || sample.frame === last || k < 8) continue
          last = sample.frame
          const passes = new Map<string, number>()
          for (const { name: label } of sample.passes)
            passes.set(label, (passes.get(label) ?? 0) + 1)
          encoded[name].push(passes)
          if (typeof metrics.gpuFrameMs === 'number') image.push(metrics.gpuFrameMs)
        }
        measured[name].push(median(image))
      }
    // The grid the browser rounds the GPU's timestamps to: a hundred microseconds where none came back to tell it.
    const step = (time.read()?.quantumNs ?? 100_000) / 1e6
    time.close()
    return {
      ...measured,
      step,
      passes: { withWater: passList(encoded.withWater), without: passList(encoded.without) },
    }
  } finally {
    world.dispose()
    canvas.remove()
  }
}
