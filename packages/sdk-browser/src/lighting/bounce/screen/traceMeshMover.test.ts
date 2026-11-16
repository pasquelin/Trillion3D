// The meshes' fields stage of the screen probes run on one ray (`traceMeshes`, `traceMeshWgsl.ts`, the shipped program run in JavaScript by
// `shaderRun`, the mesh it meets standing in): a hit's word holds its distance, the meshes' bit and its mark — whether it met what moves,
// its mesh's placement's speed at the point against the probe's, as the field's march tells its hits (`spHitPlacementMotion`, #1598), and
// the images its light may be kept over: those over which it slides across its direction by half a texel at most. Unmarked, the rays of a
// wall behind a moving block, which the screen leaves where they pass behind it, kept the light the block hid for ten images.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { traceMeshShader } from './traceMeshWgsl.ts'

const PROGRAM = traceMeshShader(8, [4, 4], false, undefined)

const bitsOf = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]!
const floatOf = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!

/** The object of the grid the mesh met is, and the light its cards give. */
const INSTANCE = 7
const CARDS = [0.1, 0.2, 0.3]
/** The word the light is packed into, standing in. */
const PACKED = 77

/** A ray of a probe on a wall toward +z at the origin, cast straight out, which the screen left 20 cm on (the bias 5 cm: its start 10 cm
 *  out): the probe's surface's speed (still by default), how far the mesh's placement went since the last drawn frame (what `stHitVelocity`
 *  answers, none by default), whether a pose moved this image (`SP_FLAG_POSES_MOVING`, by default), the centimetres from its start the
 *  meshes of its cell meet it at (35: 45 cm from the probe; past the reach, 180, none), the probe's distance from the eye (5 m: no fade). */
interface MeshRay {
  /** What the image's light changes answer of the point a hit met (`spLightChanged`): unchanged by default. */
  changed?: boolean
  /** Whether the ray crossed the place a mover left (\`spCrossesLeft\`, asked from its start to its hit): not by default. */
  left?: boolean
  probeSpeed?: number
  placement?: number
  poses?: boolean
  meets?: number
  eye?: number
}

/** What the stage writes for the ray: its word's distance, the meshes' bit and the moving one, the light where it wrote one, and what
 *  `stHitVelocity` was asked. */
function meshRay(ray: MeshRay = {}) {
  const {
    changed = false,
    left = false,
    probeSpeed = 0,
    placement = 0,
    poses = true,
    meets = 35,
    eye = 5,
  } = ray
  const lit: number[][] = []
  const crossed: number[][][] = []
  const onMover: boolean[] = []
  const radianceOut = {},
    hitIo = {}
  const written: { light?: number[]; packed?: number; word?: number } = {}
  const asked: unknown[][] = []
  const probe = {
    P: [0, 0, 0],
    depth: eye,
    N: [0, 0, 1],
    speed: probeSpeed,
    foliage: false,
    hair: false,
  }
  shaderRun<{ traceMeshes: (id: number[], groups: number[]) => void }>(PROGRAM, ['traceMeshes'], {
    sp: {
      grid: [1, 1, 1, 0],
      counts: [0, 0, 0, 8],
      scene: [0.05, 0.01, 0, 0],
      motion: [0.005, 0, 0, 0.0001],
      eyeXY: [1, 2, 3, 4],
      eyeZ: [5, 6, 0, 0],
    },
    msdf: { distances: [4000, 180, 0, 0] },
    bounce: { eye: [0, 0, eye, 0] },
    view: { display: [0, 1, 2, 3] },
    SP_FLAG_POSES_MOVING: 2,
    spFlag: (bit: number) => bit === 2 && poses,
    stHitVelocity: (...args: unknown[]) => (asked.push(args), [placement, 0, 0]),
    spListedMesh: () => ({ ok: true, at: [3, 4], atlas: [0, 0], probe }),
    probePixels: [0],
    radianceOut,
    hitIo,
    textureLoad: () => [bitsOf(0.2), 0, 0, 0],
    textureStore: (texture: object, _: number[], value: number[]) => {
      if (texture === hitIo) written.word = value[0]
      else if (texture === radianceOut) written.packed = value[0]
    },
    spRayDirection: () => [0, 0, 1],
    spLocalReachBiased: () => 20,
    spCacheDither: () => 0.5,
    spRayNoiseTexel: () => [0, 0],
    msdfCellIndex: () => 0,
    msdfTraceCell: (traced: { maxTrace: number }) => ({
      distance: Math.min(traced.maxTrace, meets),
      object: 0,
    }),
    msdfTraceDerived: () => ({ normal: [0, 0, -1], instance: INSTANCE, reach: 1 }),
    cameraDistanceSq: (v: number[]) => v.reduce((sum, x) => sum + x * x, 0),
    interleavedGradientNoise: () => 0.5,
    scMeshHit: () => ({ radiance: CARDS, valid: true }),
    spLightChanged: (point: number[], mover: boolean) => (
      lit.push(point),
      onMover.push(mover),
      changed
    ),
    spCrossesLeft: (a: number[], b: number[], mover: boolean) => (
      crossed.push([a, b]),
      onMover.push(mover),
      left
    ),
    scConeTangent: () => 0,
    spRayCone: () => 8,
    spSkyLeak: () => [0, 0, 0],
    // The light packed stands in as the word `PACKED`, the light it was given kept.
    spTraceLight: (light: number[]) => ((written.light = [...light]), PACKED),
  }).traceMeshes([0, 0, 0], [1, 1, 1])
  const word = written.word!
  return {
    distance: floatOf(word & 0x7ffffff0),
    mesh: word >>> 31 === 1,
    moving: (word & 1) === 1,
    images: (word >>> 1) & 7,
    onMover,
    light: written.packed === PACKED ? written.light : undefined,
    asked: JSON.parse(JSON.stringify(asked)) as unknown[][],
    lit,
    crossed,
  }
}

test('a still mesh’s hit whose direct light changed since the last image (a mover’s shadow, a light moved) is a mover’s, asked at the hit’s point', () => {
  const hit = meshRay({ changed: true })
  assert.ok(hit.mesh && hit.moving)
  assert.equal(hit.lit.length, 1)
  assert.ok(
    [0, 0, 0.45].every((x, i) => Math.abs(hit.lit[0]![i]! - x) < 1e-6),
    `${hit.lit[0]}`,
  )
  assert.ok(!meshRay().moving, 'unchanged: still')
})

test('a still mesh’s hit whose ray crossed the place a mover left is a mover’s, asked from the ray’s start to its hit', () => {
  const hit = meshRay({ left: true })
  assert.ok(hit.mesh && hit.moving)
  const [start, end] = hit.crossed[0]!
  assert.ok(
    [0, 0, 0.1].every((x, i) => Math.abs(start![i]! - x) < 1e-6) &&
      [0, 0, 0.45].every((x, i) => Math.abs(end![i]! - x) < 1e-6),
    `${hit.crossed[0]}`,
  )
})

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

test('a still probe’s ray that meets a mesh its placement carried 15 cm since the last image (6 m/s at 40 images a second) is a mover’s, asked at the hit’s point from the eye', () => {
  const hit = meshRay({ placement: 0.15 })
  assert.ok(hit.mesh && hit.moving, 'the meshes’ bit and the mark')
  assert.equal(hit.images, 0, 'past half a texel an image at 45 cm: kept over none')
  assert.deepEqual(
    hit.onMover,
    [true, true],
    'its light’s changes and the places left asked of a mover’s hit',
  )
  assert.ok(near(hit.distance, 0.45), `its distance from the probe: ${hit.distance}`)
  assert.deepEqual(hit.light, CARDS, 'its cards’ light, written')
  assert.equal(hit.asked.length, 1)
  const [instance, point, eyeXY, eyeZ] = hit.asked[0] as [number, number[], number[], number[]]
  assert.equal(instance, INSTANCE, 'the mesh’s own placement')
  assert.ok(
    [-1, -2, -2.55].every((x, i) => near(point[i]!, x)),
    `the hit 45 cm out, from the eye (1, 2, 3): ${point}`,
  )
  assert.deepEqual(
    [eyeXY, eyeZ],
    [
      [1, 2, 3, 4],
      [5, 6, 0, 0],
    ],
  )
})

test('a mover’s hit keeps its light over the images it slides across its direction by half a texel at most, seven at most; one whose light changed, none', () => {
  // Half a texel of an octahedron of eight a side, 0.2216 of an angle, at 45 cm: 10 cm.
  assert.equal(meshRay({ placement: 0.04 }).images, 2, '4 cm an image: two')
  assert.equal(meshRay({ placement: 0.01 }).images, 7, '1 cm an image: seven')
  // A probe on a mover, a still mesh: their speeds' sum, 3 cm an image: three.
  assert.equal(meshRay({ probeSpeed: 0.03 }).images, 3)
  const changed = meshRay({ placement: 0.01, changed: true })
  assert.ok(changed.moving && changed.images === 0)
  assert.deepEqual(meshRay().onMover, [false, false], 'a still hit')
})

test('a mesh whose placement did not move is no mover’s, nor one met where no pose moved this image, which asks no speed', () => {
  const still = meshRay({ placement: 0 })
  assert.ok(still.mesh && !still.moving, 'a still placement')
  const posesStill = meshRay({ placement: 0.15, poses: false })
  assert.ok(posesStill.mesh && !posesStill.moving, 'no pose moved')
  assert.deepEqual(posesStill.asked, [], 'no speed asked')
})

test('a probe on a mover meets a still mesh moving against it, past the share of its depth; one on the mesh’s placement, going as it goes, does not', () => {
  // 3 cm an image over a depth of 5 m is past 0.005 of it.
  assert.ok(meshRay({ probeSpeed: 0.03, placement: 0 }).moving)
  assert.ok(!meshRay({ probeSpeed: 0.15, placement: 0.15 }).moving)
  // 2 cm is under it, and the probe's own surface moves: no mark from the speed alone.
  assert.ok(!meshRay({ probeSpeed: 0.02, placement: 0 }).moving)
})

test('a ray the meshes leave, and a hit the camera distance fades out, go on to the scene stage unmarked, without the meshes’ bit, their light unwritten', () => {
  const missed = meshRay({ meets: 1000, placement: 0.15 })
  assert.ok(!missed.mesh && !missed.moving && missed.light === undefined)
  assert.ok(near(missed.distance, 1.8), `the reach it was marched to: ${missed.distance}`)
  // 40 m from the eye, the farthest a mesh is traced at: the fade whole, over the noise.
  const faded = meshRay({ eye: 40, placement: 0.15 })
  assert.ok(!faded.mesh && !faded.moving && faded.light === undefined)
  assert.ok(near(faded.distance, 0.35), `where it hit, from its start: ${faded.distance}`)
})
