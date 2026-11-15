/**
 * REFLECTIONS (#1598), the world of the mirror's chart and of the rough metal's
 * (`mirror-reflection.ts`, `rough-reflection.ts`). The reflections accumulate each pixel's
 * reflected light over the images (`packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts`):
 * two histories, one reprojected from the surface, one from the hit — where the reflection seems to
 * lie —, held to the box of the neighbourhood (the centre ± its extent for a rough lobe, the 3 × 3's
 * least and most for a mirror), up to `reflectionMaxFramesAccumulated` images, a settled mirror's up
 * to eight times as many (`REFLECTION_NOISE_TURNS`). What takes it away: a texel at another depth
 * is another surface; a history that reflected what moves by itself is dropped where the mover's
 * reflection left the pixel (`historyMover`: "no trail of it"); any clamp, any motion cuts the count
 * back to the setting's — whose history forgets a change under one display step within
 * `imagesToForget` of it.
 *
 * The world: a block that gives off a blue light of its own glides and stops 0.6 m above a metal
 * floor — a mirror, or brushed metal that blurs —, its reflection in the floor below it. A blue left
 * in the floor where the block's reflection no longer is is a history the reflections kept: a
 * trail. A grey pillar in the foreground, mirrored too, hides and uncovers the floor under the
 * strafing camera.
 *
 * Kept out, so that the reflections' history alone can leave a blue trail: the temporal
 * antialiasing is off — its history would keep the reflected block where it passed —, and so are
 * the indirect light and the short-range occlusion; the bloom, which keeps no history but spreads
 * the block's blue round where it and its reflection are now; the block and the pillar cast no
 * shadow. Those
 * are passes; the scene is never kept from the pass under test: the block gives the surface cache
 * its cards and stands in the distance fields as any surface does, because a mirror's ray the
 * screen cannot answer — the block's underside, which the eye above never sees, what lies past the
 * screen's edge — goes on into the scene, and a ray that meets nothing there in a room without a
 * sky comes back black (`reflectionEnvironment`, `lighting/reflections/field.ts`). The chart shows
 * what a page gets by default and sets no switch of the engine beyond the passes it keeps out: the
 * black patches a mirror shows where its rays leave the screen are the engine's, and its proof reads
 * them (`tests/gpu/ghost/mirrorBlack.ts`). The block's mark is its blue: hidden, a grey
 * (`colourMark`).
 */
import type { Chart, ChartBox, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { colourMark, GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { keepFrom, keepOut, room } from './room.ts'

const FOV = 40
/** Where everything stands once the motion stops: the block above the floor, the eye, its aim. */
const REST: ChartPose = { mover: [0, 0.6, 0], eye: [0.5, 1.6, 5.5], target: [0.5, 0.2, 0] }
const BLOCK_FROM: Vec3 = [2.2, 0.6, 0]
const STRAFE: Vec3 = [-2.2, 0, 0]
const SECONDS = 1.5
const BLOCK: Vec3 = [0.25, 0.25, 0.25]
/** The block's light. */
const BLUE = '#2050ff'
/** The metal floor, its top at `FLOOR[1]`; the pillar's place and half sizes. */
const FLOOR: Vec3 = [7, 0.02, 4]
const PILLAR_AT: Vec3 = [-0.4, 1.5, 2.2]
const PILLAR: Vec3 = [0.2, 1.5, 0.2]

/** A slab of the metal floor's top, `x0` to `x1` across and `z0` to `z1` deep. */
const slab = (x0: number, x1: number, z0: number, z1: number): ChartBox => ({
  centre: [(x0 + x1) / 2, FLOOR[1], (z0 + z1) / 2],
  half: [(x1 - x0) / 2, 0.001, (z1 - z0) / 2],
})

/** The places of the mirror where its rays leave the screen, by name, at rest — what the
 *  reflections' proofs read for black (`tests/gpu/ghost/mirrorBlack.ts`): the strip between the
 *  block and its reflection, which shows the block's underside; the floor at the pillar's foot,
 *  which shows its sides; the floor's near corners, which show what lies past the screen's edges. */
export const MIRROR_PLACES: Readonly<Record<string, ChartBox>> = {
  underBlock: {
    centre: [REST.mover[0], FLOOR[1], REST.mover[2]],
    half: [BLOCK[0], REST.mover[1] - FLOOR[1], BLOCK[2]],
  },
  pillarFoot: slab(PILLAR_AT[0] - 0.5, PILLAR_AT[0] + 0.5, 1.2, FLOOR[2] / 2),
  nearLeft: slab(-FLOOR[0] / 2, -1, 1.2, FLOOR[2] / 2),
  nearRight: slab(1.5, FLOOR[0] / 2, 1.2, FLOOR[2] / 2),
}

/** `box` mirrored by the floor's top, grown by `blur` metres each way across the floor. */
const mirrored = ({ centre, half }: ChartBox, blur: number): ChartBox => ({
  centre: [centre[0], 2 * FLOOR[1] - centre[1], centre[2]],
  half: [half[0] + blur, half[1], half[2] + blur],
})

/** What tells one reflection's chart from the other. */
interface Floor {
  id: string
  title: string
  shows: string
  right: string
  /** The floor's roughness, and how far round the block's image its blur reaches, metres. */
  roughness: number
  blur: number
}

/** The chart of the block over a metal floor of `roughness`. */
export function reflectionChart({ roughness, blur, ...words }: Floor): Chart<GhostDressed> {
  return {
    ...words,
    proof: `tests/gpu/ghost/${words.id}.gpu.ts`,
    controls: GHOST_CONTROLS,
    dress(world, engine) {
      const { geometry, material, object } = engine
      room(world, engine, { wallZ: -2.5 })
      keepOut(world, { temporal: true, indirect: true, occlusion: true, bloom: true })
      const metal = object.mesh(
        geometry.box(...FLOOR),
        material.meshStandard({ color: '#d4d4d4', metalness: 1, roughness }),
      )
      metal.position.y = FLOOR[1] / 2
      const glow = material.meshStandard({
        color: '#000000',
        emissive: BLUE,
        emissiveIntensity: 1.5,
      })
      const block = object.mesh(geometry.box(2 * BLOCK[0], 2 * BLOCK[1], 2 * BLOCK[2]), glow)
      keepFrom(block, { shadow: true })
      const pillar = object.mesh(
        geometry.box(2 * PILLAR[0], 2 * PILLAR[1], 2 * PILLAR[2]),
        material.meshStandard({ color: '#b4b4b4', roughness: 0.8 }),
      )
      keepFrom(pillar, { shadow: true })
      pillar.position.set(...PILLAR_AT)
      world.scene.add(metal, block, pillar)
      const standing: ChartBox = { centre: PILLAR_AT, half: PILLAR }
      return ghostDressed(world, block, {
        rest: REST,
        from: BLOCK_FROM,
        strafe: STRAFE,
        seconds: SECONDS,
        fov: FOV,
        signature: [-0.5, -0.5, 1],
        boxes: ({ mover }) => {
          const moving: ChartBox = { centre: mover, half: BLOCK }
          return [moving, mirrored(moving, blur), standing, mirrored(standing, blur)]
        },
        capture: engine.capture,
        isolates: {
          history: 'reflections',
          carrier: 'colour',
          mark: colourMark(glow, 'emissive', BLUE),
        },
      })
    },
  }
}
