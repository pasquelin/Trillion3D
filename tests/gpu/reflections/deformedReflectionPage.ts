// The page of the deformed reflection proof (`deformed-reflection.gpu.ts`): a subject that deforms over a smooth metal floor, in one of
// three worlds — deformed on the GPU (the deformation stage and the scene trace moving it), its rigid twin made on the CPU where the
// deformation puts each vertex, or the rigid subject at rest —, each drawn until it holds and its reflection target read back at the
// family's grid. The subjects: a grid of emitting tiles at a water surface's level, carried by its waves (`Mesh.waves`; the twin by
// `WaterSurface.point`; the surface's clock is set once and never advanced: no world steps a surface that is not its water), and a
// post skinned by two joints and swollen by one target (`../rays/deformedPost.ts`).
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { WaterSurface } from '../../../packages/sdk-core/src/fluids/waterSurface.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import { deformedPost } from '../rays/deformedPost.ts'
import { PROOF_QUALITY } from '../../kit/device/proofQuality.ts'
import { readReflection, type ReflectionReading } from './reflectionRead.ts'

type World = ReturnType<typeof createWorld>

/** The subject: as the GPU deforms it, its rigid twin where the deformation puts it, or at rest. */
export type ReflectedKind = 'deformed' | 'twin' | 'rest'

/** The surface's level, metres above the floor, and its waves: a crest half a tile high, leaning, clocked at `TIME`. */
const LEVEL = 1.6
const TIME = 0.8
const water = () =>
  new WaterSurface({
    level: LEVEL,
    waves: [
      { direction: [1, 0.3], wavelength: 2.4, amplitude: 0.3, steepness: 0.6 },
      { direction: [-0.4, 1], wavelength: 3.1, amplitude: 0.15, steepness: 0.3 },
    ],
  }).setTime(TIME)

/** The tiles' grid: `COUNT` a side, `SIDE` metres each, `PITCH` apart, centred on `CENTRE` (x, z). */
const COUNT = 5,
  SIDE = 0.5,
  PITCH = 0.9,
  CENTRE = [0, -1.2]
/** The colours the tiles emit, in turn. */
const GLOWS: [number, number, number][] = [
  [3, 0.6, 0.2],
  [0.2, 3, 0.6],
  [0.6, 0.2, 3],
]

/** The tile at grid cell `(i, j)`, made in the world's frame at the level (its node at the origin), lit by itself alone, seen
 *  from either side: the floor reflects its underside. Its vertices moved to where `surface` carries them for the twin. */
function tile(i: number, j: number, kind: ReflectedKind, surface: WaterSurface) {
  const x = CENTRE[0] + (i - (COUNT - 1) / 2) * PITCH,
    z = CENTRE[1] + (j - (COUNT - 1) / 2) * PITCH
  const g = geometry.plane(SIDE, SIDE, 6, 6).rotateX(-HALF_PI).translate(x, LEVEL, z)
  if (kind === 'twin') {
    const at = g.getAttribute('position')!,
      moved = new Float64Array(3)
    for (let k = 0; k < at.count; k++) {
      surface.point(at.getX(k), at.getZ(k), moved)
      at.setXYZ(k, moved[0], moved[1], moved[2])
    }
  }
  const glow = GLOWS[(i + j) % GLOWS.length]
  const peak = maxOf(glow)
  const mesh = object.mesh(
    g,
    material.meshStandard({
      color: [0.2, 0.2, 0.2],
      emissive: glow.map((v) => v / peak) as [number, number, number],
      emissiveIntensity: peak,
      side: 'double',
    }),
  )
  mesh.waves = kind === 'deformed' ? surface : null
  return mesh
}

/** The post of `kind` (`deformedPost.ts`), posed but at rest, lit by itself alone. */
const POSTS = { deformed: 'deformed-posed', twin: 'twin-posed', rest: 'twin-rest' } as const
const post = (world: World, kind: ReflectedKind) =>
  deformedPost(
    world,
    POSTS[kind],
    material.meshStandard({
      color: [0.2, 0.2, 0.2],
      emissive: [1, 0.4, 0.1],
      emissiveIntensity: 2,
    }),
  )

/** What each subject's world shows over the floor. */
const SUBJECTS = {
  tiles(world: World, kind: ReflectedKind) {
    const surface = water()
    for (let i = 0; i < COUNT; i++)
      for (let j = 0; j < COUNT; j++) world.scene.add(tile(i, j, kind, surface))
  },
  post: (world: World, kind: ReflectedKind) => void world.scene.add(post(world, kind)),
}
export type Subject = keyof typeof SUBJECTS

/** The world of `subject` in `kind` on `canvas`: over a smooth metal floor, lit by nothing but what it emits. */
export function reflectedWorld(canvas: HTMLCanvasElement, subject: Subject, kind: ReflectedKind) {
  const world = createWorld(canvas, { quality: PROOF_QUALITY })
  world.worldField = { runtimeMeshFields: true }
  world.scene.background = math.color('#000000')
  const floor = object.mesh(
    geometry.box(60, 0.2, 60),
    material.meshStandard({ color: [1, 1, 1], metalness: 1, roughness: 0.02 }),
  )
  floor.position.y = -0.1
  world.scene.add(floor)
  SUBJECTS[subject](world, kind)
  world.scene.add(light.hemisphere({ color: '#ffffff', groundColor: '#ffffff', intensity: 0 }))
  world.camera.set({ position: [0, 0.9, 7], target: [0, 0, -1.2], fov: 50 })
  world.temporalAntialiasing = false
  return { world }
}

type Asked = { subject: Subject; kind: ReflectedKind; limit: number }

export const run = ({ subject, kind, limit }: Asked) =>
  runOnDevice<ReflectionReading>(async (_device, _events, result) => {
    const make = (canvas: HTMLCanvasElement) => reflectedWorld(canvas, subject, kind)
    Object.assign(result, await readReflection(`${subject}-${kind}`, make, limit))
  })
