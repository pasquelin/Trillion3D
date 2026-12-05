/**
 * SCREEN TRACE (#1676): the screen-space traces (`packages/sdk-browser/src/lighting/screenSpaceTracing/`)
 * answer the reflections and the indirect light from the image alone, each pixel read again in the
 * last image where it stood: a reflection's hit read in the last lit image (`ssReprojectHit`,
 * `rayCastWgsl.ts`), the reflections' history (`temporalWgsl.ts`), the indirect light's
 * accumulation (`denoise/accumulationWgsl.ts`), the last image reduced for the indirect rays
 * (`prevFrameWgsl.ts`). A point that stood behind the last image's eye stood nowhere in it
 * (`surfaceStood`, `lighting/bounce/screen/vectorsWgsl.ts`): its history and its last light are
 * none. Divided by a negative depth, it lands mirrored through the screen's centre, and reads
 * another surface's light there.
 *
 * The world: a polished metal floor, a gate of two glossy grey pillars a hand's breadth before the
 * eye at rest, a block that gives off a blue light of its own gliding and stopping 0.6 m above the
 * floor beyond them, its reflection in the floor below it. The camera backs out through the gate:
 * it starts 4 m ahead of its rest along the floor and stops 0.45 m behind the pillars' front faces.
 * Whatever lies ahead of the eye closer than one image's step was behind the eye an image before:
 * the pillars' faces, from a step of 0.45 m. What the eye backs, an image, at each speed and
 * cadence, metres:
 *
 *   speed      ×      120/s   60/s   30/s   12/s
 *   slow       0.25   0.006   0.011  0.022  0.056
 *   normal     1      0.022   0.044  0.089  0.22
 *   fast       4      0.089   0.18   0.36   0.89
 *   veryFast   16     0.36    0.71   1.4    3.6
 *
 * so a pillar's face stood behind the last eye at 12 images a second very fast and on a page at 60
 * very fast: the proof's plain and page regimes each play one such case (`ghostProof.ts`).
 *
 * The view's settings name the screen's method for both (`reflectionTraceKind`,
 * `globalIlluminationMethod`: `'screen'`), its reflections through their temporal filter even
 * under the temporal antialiasing (`screenReflectionTemporal`), the indirect light through its
 * denoiser and its accumulation, both on by default. The reflections' denoiser, which takes the
 * filter's place when asked (`screenReflectionDenoiser`), is not this chart's: its accumulation
 * reads the indirect light's code. No quality preset writes these settings.
 *
 * Its page shows the whole engine: every pass at the quality preset's value, the block and the
 * pillars casting their shadows. Its `isolated` control — on in its proof — keeps out, so that the
 * screen traces' histories alone can leave a trail: the temporal antialiasing, whose own history
 * would keep the block where it passed; the near occlusion; the bloom, which keeps no history but
 * spreads the block's blue round where it is now; the block and the pillars cast no shadow. The
 * view probes' level and the reflections' stay at the preset's value: the screen's method answers
 * in the place of both, and a level that casts the probes draws the vectors a mover's history is
 * found by (`readsVelocity`, `post/taa/velocityFrame.ts`), without which the block would be taken
 * as still. A ray the screen cannot answer takes the sky light, never black: the chart declares no
 * mirror's places. The block's mark is its blue: hidden, a grey (`colourMark`).
 */
import type {
  Chart,
  ChartBox,
  ChartEngine,
  ChartNode,
  ChartPose,
  GhostDressed,
  Vec3,
} from './chart.ts'
import { colourMark, GHOST_CONTROLS, ghostDressed } from './ghost.ts'
import { boxOfHalf, isolation, room } from './room.ts'

/** Where everything stands once the motion stops: the block above the floor, the eye behind the
 *  gate, its aim through it. */
const REST: ChartPose = { mover: [0.5, 0.6, -0.6], eye: [0, 1.2, 4.4], target: [0, 0.3, -1.5] }
/** Where the block starts, hidden behind the right pillar from the rest. */
const BLOCK_FROM: Vec3 = [2.4, 0.6, -0.6]
const BLOCK: Vec3 = [0.25, 0.25, 0.25]
/** Where the backing camera starts, off its rest: 4 m ahead along the floor, past the gate. */
const AHEAD: Vec3 = [0, 0, -4]
/** The block's light. */
const BLUE = '#2050ff'
/** The gate's pillars: their centres, 0.3 m from the eye's line on each side, and half sizes. */
const GATE_AT: readonly Vec3[] = [
  [-0.55, 1.5, 3.75],
  [0.55, 1.5, 3.75],
]
const GATE: Vec3 = [0.25, 1.5, 0.2]
/** The polished floor: its top, and its span from the back wall to behind the eye. */
const FLOOR_TOP = 0.02
const FLOOR: ChartBox = { centre: [0, FLOOR_TOP / 2, 1.8], half: [4, FLOOR_TOP / 2, 4.2] }
/** How far round the block's image the floor's roughness blurs it, metres. */
const BLUR = 0.05

/** `box` mirrored by the floor's top, grown by `BLUR` each way across the floor. */
const mirrored = ({ centre, half }: ChartBox): ChartBox => ({
  centre: [centre[0], 2 * FLOOR_TOP - centre[1], centre[2]],
  half: [half[0] + BLUR, half[1], half[2] + BLUR],
})

/** A node of `half` sizes at `at`, painted `paint`. */
function boxNode(
  { geometry, material, object }: ChartEngine,
  { centre, half }: ChartBox,
  paint: Parameters<ChartEngine['material']['meshStandard']>[0],
) {
  const node = object.mesh(boxOfHalf(geometry, half), material.meshStandard(paint))
  node.position.set(...centre)
  return node
}

export const screenTrace: Chart<GhostDressed> = {
  id: 'screen-trace',
  title: 'Screen traces: the camera backs out through a gate',
  shows:
    'The camera backs out through a gate of glossy pillars over a polished floor, or a glowing blue block slides and stops, its reflection and its bounced light traced from the screen. The reflections go through their temporal filter, not their denoiser, and the isolated switch keeps the other histories out.',
  right:
    'While the camera backs past the pillars, they and the floor show only their own reflections and light, never a patch copied from elsewhere on the screen. Once all stops, nothing is left where the block or the pillars passed.',
  proof: 'tests/gpu/ghost/screen-trace.gpu.ts',
  controls: GHOST_CONTROLS,
  dress(world, engine) {
    const { material, object, geometry } = engine
    room(world, engine, { wallZ: -2.5 })
    world.screenSpaceTracing = {
      reflectionTraceKind: 'screen',
      globalIlluminationMethod: 'screen',
      screenReflectionTemporal: true,
    }
    const floor = boxNode(engine, FLOOR, { color: '#d4d4d4', metalness: 1, roughness: 0.1 })
    const gate = GATE_AT.map((at) => ({ centre: at, half: GATE }))
    const [left, right] = gate.map((box) =>
      boxNode(engine, box, { color: '#b4b4b4', roughness: 0.1 }),
    ) as [ChartNode, ChartNode]
    const pillars = [left, right]
    const glow = material.meshStandard({ color: '#000000', emissive: BLUE, emissiveIntensity: 1.5 })
    const block = object.mesh(boxOfHalf(geometry, BLOCK), glow)
    world.scene.add(floor, block, left, right)
    // The gate and its image in the floor, which no motion moves.
    const still = [...gate, ...gate.map(mirrored)]
    const at = (mover: Vec3): ChartBox => ({ centre: mover, half: BLOCK })
    const walked = ghostDressed(world, block, {
      rest: REST,
      from: BLOCK_FROM,
      strafe: AHEAD,
      signature: [-0.5, -0.5, 1],
      boxes: ({ mover }) => [at(mover), mirrored(at(mover)), ...still],
      isolates: {
        history: 'screenTraces',
        carrier: 'colour',
        mark: colourMark(glow, 'emissive', BLUE),
        isolate: isolation(world, {
          passes: ['temporal', 'occlusion', 'bloom'],
          nodes: [block, ...pillars].map((node) => [node, { shadow: true }] as const),
        }),
      },
    })
    // The blue shows on the block and its reflection, not over the grey gate the boxes hold too.
    return { ...walked, showsAt: [at(REST.mover), mirrored(at(REST.mover))] }
  },
}
