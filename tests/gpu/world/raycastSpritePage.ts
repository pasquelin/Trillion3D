// Page of the sprite ray proof (`raycast-sprite.gpu.ts`): a world draws three sprites — one turned an
// eighth that shrinks with distance, one that keeps its size on screen, and one stretched to
// `scale(10, 10, 1)` whose plane the camera sees edge-on, its quad turned past the box of its own
// plane —, then rays from the eye are cast with `world.raycast` through each sprite's centre,
// through a point near each corner of its quad and through a point beyond each corner, and each
// answer is read beside the oracle's: the quad turned to the world's camera by the rasters' own
// arithmetic on the CPU (`spriteAt`), met by the engine's two-sided test in doubles
// (`nearestTriangle`). The first sprite's rotation is then written at run time, an image drawn, and
// its rays cast again: they meet its quad as it turns now. A generated scene: no file of the site.
import { HALF_PI, QUARTER_PI } from '../../../packages/math/src/constants.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import type { Sprite } from '../../../packages/sdk-core/src/world/object/sprite.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { Ray } from '../../../packages/sdk-core/src/world/math/volumes.ts'
import { spriteAt } from '../../../packages/sdk-browser/src/visibility/shader/spriteAt.fixture.ts'
import { nearestTriangle, type OracleTriangle } from './raycastOracle.ts'
import { frame, open, type World } from './appendProof.ts'

/** The quad's corners in its plane, a unit square about its origin, in turn round it. */
const CORNERS = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0.5],
  [-0.5, 0.5],
]

/** The sprites, each named at its place. The stretched one stands high and far, its plane turned a
 *  quarter about y — the plane of the camera's view, which looks down −z from (0, 6, 9) —, so that
 *  no ray at another sprite passes it. */
function build(world: World) {
  const turned = object.sprite(material.sprite({ color: 0xb04a3a, rotation: QUARTER_PI }))
  turned.name = 'turned'
  turned.position.set(-2, 0, 0)
  const kept = object.sprite(material.sprite({ color: 0x3a70b0, sizeAttenuation: false }))
  kept.name = 'kept'
  kept.position.set(2, 0, 0)
  kept.scale.set(0.05, 0.05, 1)
  const stretched = object.sprite(material.sprite({ color: 0x70b03a }))
  stretched.name = 'stretched'
  stretched.position.set(0, 20, -40)
  stretched.rotation.y = HALF_PI
  stretched.scale.set(10, 10, 1)
  world.scene.add(turned, kept, stretched)
  return [turned, kept, stretched] as const
}

/** The world corners of `sprite`'s quad as the world's camera draws it (`spriteAt`, the CPU twin
 *  of the rasters' `SPRITE_WGSL`), and its two triangles for the oracle. */
function drawnQuad(world: World, sprite: Sprite) {
  const camera = world.camera
  camera.updateWorldMatrix(true, false)
  sprite.updateWorldMatrix(true, false)
  const toClip = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const { rotation, sizeAttenuation } = sprite.material as unknown as {
    rotation: number
    sizeAttenuation: boolean
  }
  const corners = CORNERS.map(([x, y]) =>
    Array.from(
      spriteAt(new Float64Array(4), toClip.elements, sprite.matrixWorld.elements, x!, y!, {
        rotation,
        sizeAttenuation,
      }).subarray(0, 3),
    ),
  )
  const mesh = sprite as unknown as Mesh
  const triangles: OracleTriangle[] = [
    { corners: [corners[0]!, corners[1]!, corners[2]!], mesh, rank: 0 },
    { corners: [corners[0]!, corners[2]!, corners[3]!], mesh, rank: 1 },
  ]
  return { corners, triangles }
}

/** The points each sprite is aimed at: its centre, then near and beyond each corner. */
function targets(centre: number[], corners: number[][]) {
  const along = (corner: number[], share: number) =>
    corner.map((c, k) => centre[k]! + (c - centre[k]!) * share)
  return [
    { name: 'centre', at: centre },
    ...corners.map((corner, k) => ({ name: `near corner ${k}`, at: along(corner, 0.9) })),
    ...corners.map((corner, k) => ({ name: `beyond corner ${k}`, at: along(corner, 1.2) })),
  ]
}

/** The rays at `sprite` from the eye, each answer beside the oracle's, labelled `label`. */
async function readSprite(world: World, sprite: Sprite, label: string) {
  const eye = world.camera.position.toArray()
  const { corners, triangles } = drawnQuad(world, sprite)
  const readings = []
  for (const { name, at } of targets(sprite.position.toArray(), corners)) {
    const direction = new Vector3(at[0]! - eye[0]!, at[1]! - eye[1]!, at[2]! - eye[2]!).normalize()
    const expected = nearestTriangle(triangles, eye, direction.toArray())
    const hit = await world.raycast(new Ray(new Vector3(...eye), direction))
    readings.push({
      name: `${label}, ${name}`,
      got: hit && { object: hit.object.name, distance: hit.distance },
      expected: expected && { object: sprite.name, distance: expected.distance },
    })
  }
  return readings
}

/** Each ray's answer beside the oracle's: the object's name and the distance. */
export async function run() {
  const { world, close } = open()
  try {
    await world.ready
    const sprites = build(world)
    await frame(world)
    const readings: Awaited<ReturnType<typeof readSprite>> = []
    for (const sprite of sprites) appendAll(readings, await readSprite(world, sprite, sprite.name))
    // Unturned at run time, a repaint in place: near its square's corners lies past the eighth's
    // diamond, which a record left as it was would still hold.
    const [turned] = sprites
    ;(turned.material as unknown as { rotation: number }).rotation = 0
    await frame(world)
    appendAll(readings, await readSprite(world, turned, 'turned, unturned at run time'))
    return { readings, errors: [] }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error) }
  } finally {
    close()
  }
}
