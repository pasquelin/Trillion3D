/**
 * What the bays of the many lights' hall share (`many-lights.ts`): the families and the world, a
 * paint for each colour and finish made once, a node placed in one call, a lamp given a bead or a
 * panel that shows its source, the seeded scatter, and the one switch of every shadow the hall's
 * lamps cast — the fixed lamps that cast, and the crowd's share, which its load decides.
 */
import { WORD_RANGE } from '../../../packages/math/src/constants.ts'
import { mixWord } from '../../../packages/math/src/scalar/integers.ts'
import type { ChartEngine, ChartNode, ChartWorld, Vec3 } from './chart.ts'

/** A light of the hall. */
export type ManyLightsLamp = ReturnType<ChartEngine['light']['point']>
/** A node of the hall a bay places: a mesh, a group or a light. */
type Placed = Parameters<ChartWorld['scene']['add']>[0]
/** A shape of the hall. */
type Shape = ReturnType<ChartEngine['geometry']['box']>
/** A matter of the hall. */
export type ManyLightsPaint = ReturnType<ChartEngine['material']['meshStandard']>

/** A number in `[0, 1)` for `k` and `salt`, the same at every call: the hall's scatter. */
export const manyLightsScatter = (k: number, salt: number) =>
  mixWord((k + 1) ^ mixWord(salt + 0x51ed)) / WORD_RANGE

/** The kit the bays build with. */
export interface ManyLightsKit {
  readonly engine: ChartEngine
  readonly world: ChartWorld
  /** The fixed lamps that cast a shadow while the `shadows` switch is on. */
  readonly casters: ManyLightsLamp[]
  /** The matte or glossy matter of `colour`, sRGB, made once for each finish. */
  paint(colour: string, roughness: number, metalness?: number): ManyLightsPaint
  /** A matter that gives light, black under it, of `colour` at `strength`. */
  glow(colour: string, strength: number): ManyLightsPaint
  /** A mesh of `shape` and `paint` at `at`, added to `parent`, the scene by default. */
  put(
    shape: Shape,
    paint: ManyLightsPaint,
    at: Vec3,
    parent?: { add(node: Placed): unknown },
  ): ChartNode
  /** A box of `paint` from corner to corner — `[x0, x1, y0, y1, z0, z1]` —, in the scene. */
  slab(corners: readonly number[], paint: ManyLightsPaint): ChartNode
  /** `lamp` added to the scene, among the casters where `casts`; handed back. */
  hang<L extends ManyLightsLamp>(lamp: L, casts: boolean): L
  /** A bead of `radius` glowing in `colour` round `lamp`, which it does not shadow. */
  bead(lamp: ManyLightsLamp, radius: number, colour: string): ChartNode
  /** A face of `width` by `height` glowing in `colour` just behind `panel`, a rectangle light,
   *  which it does not shadow: the panel seen. */
  face(panel: ManyLightsLamp, colour: string, strength: number): ChartNode
}

/** The kit of `world`, built with `engine`. */
export function manyLightsKit(world: ChartWorld, engine: ChartEngine): ManyLightsKit {
  const { geometry, material, object } = engine
  const paints = new Map<string, ManyLightsPaint>()
  const made = (key: string, make: () => ManyLightsPaint) => {
    if (!paints.has(key)) paints.set(key, make())
    return paints.get(key)!
  }
  const ball = geometry.sphere(1, 16, 8)
  const slab = geometry.box(1, 1, 1)
  const kit: ManyLightsKit = {
    engine,
    world,
    casters: [],
    paint: (color, roughness, metalness = 0) =>
      made(`${color}/${roughness}/${metalness}`, () =>
        material.meshStandard({ color, roughness, metalness }),
      ),
    glow: (emissive, emissiveIntensity) =>
      made(`glow ${emissive}/${emissiveIntensity}`, () =>
        material.meshStandard({ color: '#000000', emissive, emissiveIntensity, roughness: 1 }),
      ),
    put(shape, paint, at, parent = world.scene) {
      const node = object.mesh(shape, paint)
      node.position.set(...at)
      parent.add(node)
      return node
    },
    slab([x0, x1, y0, y1, z0, z1], paint) {
      return kit.put(geometry.box(x1! - x0!, y1! - y0!, z1! - z0!), paint, [
        (x0! + x1!) / 2,
        (y0! + y1!) / 2,
        (z0! + z1!) / 2,
      ])
    },
    hang(lamp, casts) {
      lamp.castShadow = false
      if (casts) kit.casters.push(lamp)
      world.scene.add(lamp)
      return lamp
    },
    bead(lamp, radius, colour) {
      const node = kit.put(ball, kit.glow(colour, 6), [0, 0, 0], lamp)
      node.scale.setScalar(radius)
      node.castShadow = false
      return node
    },
    face(panel, colour, strength) {
      const node = kit.put(slab, kit.glow(colour, strength), [0, 0, 0.012], panel)
      node.scale.set(panel.width, panel.height, 0.02)
      node.castShadow = false
      return node
    },
  }
  return kit
}

/** The one switch of the hall's shadows (`Built.lights`): told on, every fixed caster casts and the
 *  crowd lays its own share (`apply`); told off, none does. */
export function manyLightsShadowSwitch(kit: ManyLightsKit, apply: (on: boolean) => void) {
  let on = true
  return {
    get castShadow() {
      return on
    },
    set castShadow(value: boolean) {
      on = value
      for (const lamp of kit.casters) lamp.castShadow = on
      apply(on)
    },
  }
}
