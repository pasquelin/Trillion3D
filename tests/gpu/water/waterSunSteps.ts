// Steps of the page of the water's targets (`waterTargetSizePage.ts`): water that scatters, with a base material, under a sun a
// raised slab shades in part, its settings turned while the page runs. Each step's held image: its digest, how far it lies from
// the first step's, the water's passes and what the device said meanwhile.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { Material } from '../../../packages/sdk-core/src/world/material/material.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { ThinWaterOptions } from '../../../packages/sdk-core/src/contracts/thinWaterOptions.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { watchDevices } from '../../kit/device/deviceWatch.ts'
import { inTurn } from '../../kit/turns.ts'
import { flatWorld, frame, HELD_LIGHT, imageOf, settled, type World } from '../world/appendProof.ts'

/** Nothing gathered from one image to the next nor moved by the machine's load,: a world draws
 *  one image, but for a dozen pixels a display level apart. */
const PINNED: Parameters<typeof flatWorld>[1] = {
  ...HELD_LIGHT,
  bounce: false,
  quality: { preset: 'max' },
}
/** The dither's step under what the display holds: its pattern is new at each image. */
export const STEADY_FILM = { quantizationDitheringBits: 32 }
const LOOK = { eye: [0, 7, 7], at: [0, 1, 0] }
/** Every place of the refraction kept: its mask is drawn and changes nothing. */
const MASKED = { thinWaterRefractionCulling: true, thinWaterRefractionDistanceCulling: 1000 }
const UNMASKED = { thinWaterRefractionCulling: false, thinWaterRefractionDistanceCulling: 0 }

/** A world: what its water's programs hold when it opens, whether its sun casts a shadow, and the settings turned one after
 *  the other from there. */
interface SunWorld {
  opened: ThinWaterOptions
  shadow: boolean
  steps: Record<string, ThinWaterOptions>
}
const FILTERS: ThinWaterOptions = {
  thinWaterShadersSupportPagedShadowFiltering: true,
  thinWaterReflection: 'disabled',
}
export const SUN_WORLDS: Record<string, SunWorld> = {
  default: {
    opened: {},
    shadow: true,
    steps: {
      opened: {},
      fieldless: { thinWaterFieldShadow: false },
      masked: MASKED,
      back: { ...UNMASKED, thinWaterFieldShadow: true },
    },
  },
  filtered: {
    opened: FILTERS,
    shadow: true,
    steps: {
      opened: {},
      on: { thinWaterPagedShadowFiltering: true },
      back: { thinWaterPagedShadowFiltering: false },
    },
  },
  // The filter asked, and no shadow of the sun to lay: the water is the one with no filter.
  unshadowed: {
    opened: FILTERS,
    shadow: false,
    steps: { opened: {}, on: { thinWaterPagedShadowFiltering: true } },
  },
}

/** A water with a base material over a volume that scatters: every share of the sun's light is in its pixels. */
function litWater() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.2, 0.5, 0.6))
  g.output('opacity', g.constant(0.3))
  g.output('scatteringCoefficients', g.constant(0.002, 0.003, 0.004))
  g.output('absorptionCoefficients', g.constant(0.003, 0.0015, 0.001))
  g.output('roughness', g.constant(0.35))
  return material.meshStandard({ graph: g })
}

function flat(side: number, [x, y, z]: readonly number[], paint: Material) {
  const mesh = object.mesh(geometry.plane(side, side), paint)
  mesh.rotation.x = -HALF_PI
  mesh.position.set(x!, y!, z!)
  return mesh
}

function build(world: World, shadow: boolean) {
  const sun = light.directional({ intensity: 3, position: [4, 8, 2] })
  sun.castShadow = shadow
  const slab = object.mesh(geometry.box(2, 0.3, 2), material.meshBasic({ color: [0.7, 0.3, 0.2] }))
  slab.position.set(1, 4, 0)
  slab.castShadow = true
  world.scene.add(
    sun,
    slab,
    flat(60, [0, 0, 0], material.meshBasic({ color: [0.6, 0.5, 0.4] })),
    flat(30, [0, 1.5, 0], litWater()),
  )
}

export interface SunStep {
  world: string
  step: string
  digest: string
  /** The pixels that differ from the world's first step, and the most a channel does, in display levels. */
  pixels: number
  levels: number
  passes: string[]
  errors: string[]
}

async function stepsOf(name: string, watch: ReturnType<typeof watchDevices>) {
  const { opened, shadow, steps } = SUN_WORLDS[name]!
  const { world, canvas, ready } = flatWorld('#000000', PINNED)
  const read: SunStep[] = []
  world.thinWater = opened
  world.film = STEADY_FILM
  try {
    await ready
    build(world, shadow)
    let first: Uint8Array | undefined
    for (const [step, turned] of Object.entries(steps)) {
      world.thinWater = turned
      // The session opens on the first image, and the programs a setting asks land after the image that asked them.
      await frame(world, LOOK)
      await settled(world, sessionOf(world).gpuDevice!, '', LOOK)
      if (!first) watch.take()
      const digest = await settled(world, sessionOf(world).gpuDevice!, '', LOOK)
      const { body } = await imageOf(world)
      first ??= body
      const { differentPixels: pixels, maxChannelError: levels } = compareImages(first, body)
      const { passes, errors } = watch.take()
      read.push({
        ...{ world: name, step, digest, pixels, levels, errors },
        passes: passes.filter((label) => label.startsWith('Trillion3D water')),
      })
    }
    return read
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** Every world of `SUN_WORLDS`, one after the other. */
export const sunSteps = async (watch: ReturnType<typeof watchDevices>) =>
  (await inTurn(Object.keys(SUN_WORLDS), (name) => stepsOf(name, watch))).flat()
