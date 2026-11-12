// Two glass panes facing each other at an angle, over a floor, each with an opaque base at its foot
// (`glass.gpu.ts`): the real WebGPU engine on a built scene (`sharedSceneProof.ts`), the panes
// polished half-transparent metals, the floor and the bases unlit colours. Pane A stands on the left
// and looks to the right, pane B on the right, farther, and looks back at it. A ray reflected by A
// leaves toward B: it meets B's pane above its foot and B's base at it. The page renders the scene
// whole, with B's pane glowing, with B's base another colour, with B alone and with neither pane —
// the whole scene and B alone twice each, what two opens of one scene differ by —, and tells where on
// the image the exact mirror rays of the panes' pixels meet what they meet.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { batisseur } from '../../kit/device/sharedSceneProof.ts'
import { sunlitEngine, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { flipRows } from '../../kit/device/patternImage.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import {
  EYE,
  FOV_DEGREES,
  HEIGHT,
  NEAR,
  TARGET,
  WIDTH,
  crossing,
  mirror,
  pixelOf,
  rayOf,
} from './glassView.ts'
import type { Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { followFront, frontOf, type FrontReading } from './glassTraced.ts'
import { dumpOf, followDump, sceneDump, type SceneCapture, type SceneDump } from './glassDump.ts'

/** Pane A: its centre, its half-side and its yaw (its normal is `(sin yaw, 0, cos yaw)`). */
const A = { at: [-1.3, 0.7, -2.8] as Vec3, half: 0.7, yaw: 1.1 }
/** Pane B: standing where A's mirror rays go, turned back toward A. */
const B = { at: [2.6, 0.7, -4.6] as Vec3, half: 0.7, yaw: -1.15 }
/** The bases, flat squares at the feet of the panes, as wide as the panes. */
const BASE_A = { at: [-1.3, 0.01, -2.8] as Vec3, half: 1.4, color: 0xe08020 }
const BASE_B = { at: [2.6, 0.01, -4.6] as Vec3, half: 1.6, color: 0x20c040 }
const FLOOR = 0x808890
/** The colour of B's pane; A's is white. */
const PANE_B = 0xffc0c0
/** What B's pane emits in the scene that changes it (`glowing`): the same on every pixel of the pane and far above the noise of two
 *  opens, as the base's new colour is, its three channels apart. Its colour would not do: B, a mirror whose side A sees the sun does
 *  not light, changes by it only what it reflects — the unlit floor behind A where the screen holds it, the environment (no sky light
 *  here: black) where A's pane hides that floor —, a change some twentieth of the base's and patchy, which a ray's footprint a pixel
 *  off loses. */
const GLOW = 0xff8000
/** The metalness of a transmissive pane: a metal transmits nothing (`layerCover`, glTF's rule), so a metal transmissive pane is
 *  an opaque mirror — nothing behind it shown, its volume never crossed. Three tenths: it shows what lies behind it at seven
 *  tenths of its tint and reflects at three tenths of its colour. */
const TRANSMISSIVE_METAL = 0.3

/** What stands in a scene: B's pane and whether it glows, B's base and its colour, and pane A. */
type Parts = { pane: boolean; base: boolean; a?: boolean; glow?: boolean; baseColor?: number }

/** The kinds of transparent surface the chain meets: a blended pane, a transmissive one, and the
 *  engine's water (a transmissive one that carries a volume). Each is a half-transparent polished
 *  surface that mirrors, so that what it reflects is what the proof reads: the blended one a metal at half
 *  opacity, the transmissive ones part metal (`TRANSMISSIVE_METAL`). A material made in code is lit as a
 *  medium by default, which reflects nothing (`DEFAULT_TRANSLUCENCY_LIGHTING`): the blended pane
 *  names the forward lighting, as a page's glass does; the transmissive ones keep the default, which
 *  their own stage does not read (`ownLayerText`). */
export type GlassKind = 'blend' | 'transmission' | 'water'

const glass = (color: number, kind: GlassKind, glow: boolean) => {
  const surface = {
    ...{ color, roughness: 0.04, transparent: true },
    ...(glow ? { emissive: GLOW } : {}),
    side: G.DOUBLE_SIDE,
  }
  if (kind === 'blend')
    return G.standardSurface({
      ...surface,
      ...{ metalness: 1, opacity: 0.5, translucencyLighting: 'forward' },
    })
  const water = kind === 'water'
  return G.physicalSurface({
    ...surface,
    ...{ metalness: TRANSMISSIVE_METAL, transmission: 1, ior: 1 },
    ...{ thickness: water ? 2 : 0, opacity: 1 },
    ...(water ? { attenuationColor: 0xb0d8d0, attenuationDistance: 20 } : {}),
  })
}

function scene(
  { pane, base, a = true, glow = false, baseColor = BASE_B.color }: Parts,
  kind: GlassKind,
) {
  const builder = batisseur()
  const flat = (color: number) => G.basicSurface({ color, side: G.DOUBLE_SIDE })
  builder.place(flat(FLOOR), 'exact-clusters', 90, [0, 0, -4], { x: -HALF_PI })
  builder.place(flat(BASE_A.color), 'exact-clusters', BASE_A.half, BASE_A.at, { x: -HALF_PI })
  if (base)
    builder.place(flat(baseColor), 'exact-clusters', BASE_B.half, BASE_B.at, { x: -HALF_PI })
  if (a) builder.place(glass(0xffffff, kind, false), 'clustered-blend', A.half, A.at, { y: A.yaw })
  if (pane) builder.place(glass(PANE_B, kind, glow), 'clustered-blend', B.half, B.at, { y: B.yaw })
  return builder.fini()
}

function cameraOf() {
  const camera = G.perspectiveCamera(FOV_DEGREES, WIDTH / HEIGHT, NEAR, 100)
  camera.position.set(...EYE)
  camera.lookAt(...TARGET)
  camera.updateMatrixWorld(true)
  return camera
}

/** The held image of `parts`: RGBA bytes, the top row first, what the front layer held then (`frontOf`), and where `dumped`, what
 *  the device held for the replay on the CPU (`dumpOf`). */
async function imageOf(
  device: GPUDevice,
  events: unknown[],
  parts: Parts,
  kind: GlassKind,
  dumped: boolean,
) {
  const camera = cameraOf()
  followFront(device)
  followDump(device)
  const { backend, release } = await sunlitEngine(scene(parts, kind), device, events, {
    viewport: [WIDTH, HEIGHT],
    // An exposure of one and neutral local contrasts, as the glass-over-opaque proof's (`../blend/glassOverOpaquePage.ts`): the
    // proof reads light, and the scenes it compares differ — the automatic exposure would show each at its own mean, and the local
    // one would spread B's change over the pixels around it.
    environment: { exposure: 1 },
    localExposureHighlightContrast: 1,
    localExposureShadowContrast: 1,
    // A transparent surface reads the environment alone unless its front layer is traced (`forward.ts`): `reflectionFrontLayer` (on by default, named here), at a level that allows
    // it (`ultra`, named so that no quality preset lowers it), and a ray meets a pane only where the trace layers hold the nearest transparent surface (`hizFoldTransparents`, off
    // by default): the chain this proof asks for needs all three.
    reflectionQuality: 'ultra',
    reflectionFrontLayer: true,
    hizFoldTransparents: true,
    // The reflections' counters (`census.ts`): of the rays the last traced image cast, those the screen answered and those it left to
    // the scene stage — the floor and the bases are unlit, so they are the panes' rays alone. The image is the same.
    reflectionStatistics: true,
  })
  try {
    let census: FrontReading['census'] = null
    const { settled: held, rendered } = await untilHeld(backend, camera, ({ metrics }) => {
      census = metrics.reflections ?? null
    })
    const pixels = flipRows(Uint8Array.from(held ?? rendered ?? []), WIDTH)
    const front = await frontOf(device)
    const capture = dumped ? await dumpOf(device) : undefined
    return {
      ...{ held: held !== null, pixels: Array.from(pixels) },
      ...{ front: front && { ...front, census }, capture },
    }
  } finally {
    await release()
  }
}

/** The scenes the page draws (`run`): both of B's parts, B's pane glowing, its base another colour, B alone, no pane; the first
 *  and B alone opened again (`again`, `aloneAgain`), whose difference from the first open is the noise each claim is read against. */
type ImageName = 'full' | 'glowing' | 'rebased' | 'alone' | 'bare' | 'again' | 'aloneAgain'

/** What the page reports: the held images, and for the pixels of a pane that see something (pairs
 *  of the pixel and the pixel where its exact mirror ray meets what it sees, in the open): A's
 *  pixels that see B's pane (`seesPane`) and B's base (`seesBase`), B's pixels that see the floor or
 *  a base (`alone`, over the images of B without A), and the pixels of B's base that B's pane covers. */
export type GlassReading = {
  size: [number, number]
  held: boolean[]
  images: Record<ImageName, number[]>
  /** What the reflections' front layer held for each image (`glassTraced.ts`), none where the engine made it not. */
  front: Partial<Record<ImageName, FrontReading>>
  seesPane: [number, number][]
  seesBase: [number, number][]
  seesFloor: [number, number][]
  behindPane: number[]
  /** What the whole scene's device and B alone's held, for the replay on the CPU (`glassDump.ts`, `glassReplay.test.ts`). */
  dump: Partial<Record<Dumped, SceneDump>>
}

/** The scenes whose devices are dumped: the whole one (A's rays at B) and B alone (B's at the floor). */
type Dumped = 'full' | 'alone'

const SCENES: Record<ImageName, Parts> = {
  full: { pane: true, base: true },
  glowing: { pane: true, base: true, glow: true },
  rebased: { pane: true, base: true, baseColor: 0xc03030 },
  alone: { pane: true, base: true, a: false },
  bare: { pane: false, base: true, a: false },
  again: { pane: true, base: true },
  aloneAgain: { pane: true, base: true, a: false },
}

/** Every scene of `kind` drawn into `result`'s held flags, images and front readings; what the dumped scenes' devices held. */
async function imagesOf(
  device: GPUDevice,
  events: unknown[],
  kind: GlassKind,
  result: Partial<GlassReading>,
) {
  result.size = [WIDTH, HEIGHT]
  result.held = []
  result.images = {} as GlassReading['images']
  result.front = {}
  const captures: Partial<Record<Dumped, SceneCapture>> = {}
  for (const [name, parts] of Object.entries(SCENES) as [ImageName, Parts][]) {
    const dumped = name === 'full' || name === 'alone'
    const { held, pixels, front, capture } = await imageOf(device, events, parts, kind, dumped)
    result.held.push(held)
    result.images[name] = pixels
    result.front[name] = front
    if (capture) captures[name as Dumped] = capture
  }
  return captures
}

/** The dumps of the whole scene, over A's pixels that see B, and of B alone, over B's that see the floor (`sceneDump`). */
function dumpsOf(result: GlassReading, captures: Partial<Record<Dumped, SceneCapture>>) {
  const pairs = { full: [...result.seesPane, ...result.seesBase], alone: result.seesFloor }
  const dump: GlassReading['dump'] = {}
  for (const name of ['full', 'alone'] as const) {
    const capture = captures[name]
    const rgb = result.front[name]?.rgb ?? []
    const traced = (p: number) => [rgb[3 * p], rgb[3 * p + 1], rgb[3 * p + 2]]
    if (capture) dump[name] = sceneDump(capture, result.size, pairs[name], traced)
  }
  return dump
}

export const run = (kind: GlassKind) =>
  runOnDevice<GlassReading>(async (device, events, result) => {
    const captures = await imagesOf(device, events, kind, result)
    result.seesPane = []
    result.seesBase = []
    result.seesFloor = []
    result.behindPane = []
    const onBase = (p: Vec3) =>
      Math.abs(p[0] - BASE_B.at[0]) < BASE_B.half && Math.abs(p[2] - BASE_B.at[2]) < BASE_B.half
    for (let y = 0; y < HEIGHT; y++)
      for (let x = 0; x < WIDTH; x++) {
        const d = rayOf(x, y)
        const ground = d[1] < 0 ? -EYE[1] / d[1] : Infinity
        const hitB = crossing(EYE, d, B)
        if (onBase([EYE[0] + d[0] * ground, 0, EYE[2] + d[2] * ground]) && hitB && hitB.t < ground)
          result.behindPane.push(y * WIDTH + x)
        for (const [pane, other, list] of [
          [A, B, 'A'],
          [B, A, 'B'],
        ] as const) {
          const own = crossing(EYE, d, pane),
            other_ = crossing(EYE, d, other)
          if (!own || (other_ && other_.t < own.t)) continue
          const r = mirror(d, pane.yaw)
          const floorT = r[1] < 0 ? -own.p[1] / r[1] : Infinity
          const point = (t: number): Vec3 => [
            own.p[0] + r[0] * t,
            own.p[1] + r[1] * t,
            own.p[2] + r[2] * t,
          ]
          const at = y * WIDTH + x
          if (list === 'A') {
            const paneHit = crossing(own.p, r, B)
            if (paneHit && paneHit.t < floorT) {
              const h = pixelOf(paneHit.p)
              if (h >= 0) result.seesPane.push([at, h])
            } else if (floorT < Infinity && onBase(point(floorT))) {
              const h = pixelOf(point(floorT))
              if (h >= 0) result.seesBase.push([at, h])
            }
          } else if (floorT < Infinity) {
            const h = pixelOf(point(floorT))
            if (h >= 0) result.seesFloor.push([at, h])
          }
        }
      }
    // Every field is filled by now.
    result.dump = dumpsOf(result as GlassReading, captures)
  })
