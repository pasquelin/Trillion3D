// Page of the glass-without-UV proof: a row of opaque meshes and a glass whose geometry carries no
// texture coordinates — a mesh the page made, the same wearing a picture, a compiled model's cubes
// (KHR transmission) —, opened together or the glass joining the running session. Generated scenes:
// no file of the site.
//
// Each glass is opened twice, fresh and joined, with the bounced light and the reflections' front
// layer off (`world.bounce`, `reflectionFrontLayer`): the proof's subject is the glass, and the
// settled image of either accumulation follows the join and the world's clock, which their own
// proofs bound. The pair is compared pixel by pixel (`Readings`).
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { Texture } from '../../../packages/sdk-core/src/world/texture/texture.ts'
import { changed, imageOf, open, row, type Image, type World } from '../world/appendProof.ts'
import { crowdModel } from '../world/generatedModels.ts'
import { texelsWhere } from '../../kit/device/patternImage.ts'

const opaque = material.meshStandard({ color: 0xb04a3a, roughness: 0.7 })
const glass = () =>
  material.meshPhysical({
    color: 0xd8e8ff,
    roughness: 0.1,
    transmission: 1,
    thickness: 0.5,
    ior: 1.5,
  })

/** Whether the pixel at byte `i` is not the background's colour (the first pixel's). */
const coveredAt = (pixels: Uint8Array, i: number) =>
  Math.abs(pixels[i] - pixels[0]) + Math.abs(pixels[i + 1] - pixels[1]) > 8

/** The share of the captured pixels that are not the background's colour (`coveredAt`). */
const covered = (pixels: Uint8Array) =>
  texelsWhere(pixels.length, (i) => coveredAt(pixels, i)) / (pixels.length / 4)

/** The largest channel step between the pixels at byte `i` of `a` and `b`. */
function stepAt(a: Uint8Array, b: Uint8Array, i: number) {
  let step = 0
  for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(a[i + c] - b[i + c]))
  return step
}

/** How image `b` lies from image `a`: the pixels whose colour differs at all, and how many by a
 *  largest channel step of 1, of 2 and of more (`bySteps`: a display dither drawn on another
 *  pattern moves nearly every pixel by one or two), the largest step, the pixels `covered` counts
 *  in one and not the other (`flips`), the differing pixels where the glass's arrival changed a
 *  world's image (`onGlass`, of `footprint`), the step of the first pixel — the background
 *  `covered` compares with — and the first flip, else the worst pixel, with both colours. */
function apart(a: Image, b: Image, footprint: Uint8Array) {
  const [x, y] = [a.body, b.body]
  const bySteps = [0, 0, 0]
  let pixels = 0,
    most = 0,
    flips = 0,
    onGlass = 0,
    worst = -1,
    flip = -1
  for (let p = 0; p < a.w * a.h; p++) {
    const step = stepAt(x, y, 4 * p)
    if (!step) continue
    pixels++
    bySteps[Math.min(step, 3) - 1]++
    if (footprint[p]) onGlass++
    if (step > most) [most, worst] = [step, p]
    if (coveredAt(x, 4 * p) === coveredAt(y, 4 * p)) continue
    if (flips === 0) flip = p
    flips++
  }
  const p = flip < 0 ? worst : flip
  const at =
    p < 0
      ? null
      : {
          x: p % a.w,
          y: Math.floor(p / a.w),
          a: [...x.subarray(4 * p, 4 * p + 4)],
          b: [...y.subarray(4 * p, 4 * p + 4)],
        }
  return { pixels, bySteps, most, flips, onGlass, background: stepAt(x, y, 0), at }
}

/** The pixels the glass's arrival changed by more than the step `covered` reads: a joined world's
 *  image before the glass, `alone`, against its image after. */
function footprintOf(alone: Image, after: Image) {
  const footprint = new Uint8Array(alone.w * alone.h)
  for (let p = 0; p < footprint.length; p++)
    footprint[p] = stepAt(alone.body, after.body, 4 * p) > 8 ? 1 : 0
  return footprint
}

/** The glasses: a ball the page made, the same wearing a picture — the first the session's scene
 *  wears, so its texture feedback is turned on as the glass joins —, a compiled crowd of cubes. */
export const GLASSES = ['ball', 'pictured ball', 'model'] as const
type Glass = (typeof GLASSES)[number]

/** Adds the glass `kind` to `world`, none of its vertices with texture coordinates. */
async function addGlass(world: World, kind: Glass) {
  if (kind === 'model') {
    const transmission = { KHR_materials_transmission: { transmissionFactor: 1 } }
    const url = crowdModel('glass-crowd', 3, 2, [0.85, 0.9, 1, 1], undefined, {
      extensions: transmission,
    })
    const model = await world.scene.load(url)
    model.position.set(0, 0, 1)
    return
  }
  const shape = geometry.sphere(0.8, 24, 16)
  shape.deleteAttribute('uv')
  const paint = glass()
  if (kind === 'pictured ball')
    paint.map = new Texture({ data: new Uint8Array(8 * 8 * 4).fill(200), width: 8, height: 8 })
  const mesh = object.mesh(shape, paint)
  mesh.position.set(0, 0.8, 1)
  world.scene.add(mesh)
}

/** The image a world holds drawing the opaque row and the glass `kind`, opened on both
 *  (`together`) or the glass joining it; a joined world also gives its image before the glass
 *  (`alone`). The bounced light and the front layer's trace are off: their settled images follow the join and the world's clock,
 *  and their own proofs bound that, so the glass's path is what the two worlds compare. */
async function read(kind: Glass, together: boolean) {
  const { world, close } = open()
  try {
    // Off before the first image, so no probe is rigged.
    world.bounce = false
    // The front layer's trace off too: a glass it answers (the balls, roughness 0.1, traced since a transmissive layer is never a
    // medium) holds the accumulation of the images since it appeared, which a join and a fresh open reach by other histories.
    world.reflections = { reflectionFrontLayer: false }
    await world.ready
    // The coverage is a threshold on the colours: an automatic exposure, converged to a few
    // thousandths of a stop apart in two worlds, moves pixels across it.
    world.exposure = 1
    row(world, geometry.box(0.9, 0.9, 0.9), opaque, -1)
    if (together) await addGlass(world, kind)
    const before = await changed(world, '')
    const alone = together ? undefined : await imageOf(world)
    if (!together) {
      await addGlass(world, kind)
      await changed(world, before)
    }
    return { image: await imageOf(world), alone }
  } finally {
    close()
  }
}

/** Where the joined image of a glass lies from the fresh open's (`apart`): `joined`, the proof's
 *  pair; `shares`, the covered share of the fresh world then of the joined one. */
export type Readings = { joined: ReturnType<typeof apart>; shares: number[] }

/** The two worlds of glass `kind` and their reading. */
async function readingsOf(kind: Glass): Promise<Readings> {
  const fresh = await read(kind, true),
    joined = await read(kind, false)
  return {
    joined: apart(fresh.image, joined.image, footprintOf(joined.alone!, joined.image)),
    shares: [fresh.image, joined.image].map((image) => covered(image.body)),
  }
}

export async function run() {
  const errors: string[] = []
  try {
    const shares: Record<string, number> = {},
      readings: Record<string, Readings> = {}
    for (const kind of GLASSES) {
      const found = (readings[kind] = await readingsOf(kind))
      shares[kind] = found.shares[0]
      shares[`${kind} joined`] = found.shares[1]
    }
    return { shares, readings, errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  }
}
