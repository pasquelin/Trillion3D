// Page of the sprite ray proof (`raycast-sprite.gpu.ts`): a world draws two sprites — one turned an
// eighth that shrinks with distance, one that keeps its size on screen —, then rays from the eye are
// cast with `world.raycast` through each sprite's centre, through a point near each corner of its
// quad and through a point beyond each corner, and each answer is read beside the oracle's: the
// quad turned to the world's camera by the rasters' own arithmetic on the CPU (`spriteAt`), met by
// the engine's two-sided test in doubles (`nearestTriangle`). A generated scene: no file of the site.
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

/** The sprites, each named at its place. */
function build(world: World) {
  const turned = object.sprite(material.sprite({ color: 0xb04a3a, rotation: Math.PI / 4 }))
  turned.name = 'turned'
  turned.position.set(-2, 0, 0)
  const kept = object.sprite(material.sprite({ color: 0x3a70b0, sizeAttenuation: false }))
  kept.name = 'kept'
  kept.position.set(2, 0, 0)
  kept.scale.set(0.05, 0.05, 1)
  world.scene.add(turned, kept)
  return [turned, kept] as const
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

/** Each ray's answer beside the oracle's: the object's name and the distance. */
export async function run() {
  const { world, close } = open()
  try {
    await world.ready
    const sprites = build(world)
    await frame(world)
    const eye = world.camera.position.toArray()
    const readings = []
    for (const sprite of sprites) {
      const { corners, triangles } = drawnQuad(world, sprite)
      for (const { name, at } of targets(sprite.position.toArray(), corners)) {
        const direction = new Vector3(
          at[0]! - eye[0]!,
          at[1]! - eye[1]!,
          at[2]! - eye[2]!,
        ).normalize()
        const expected = nearestTriangle(triangles, eye, direction.toArray())
        const hit = await world.raycast(new Ray(new Vector3(...eye), direction))
        readings.push({
          name: `${sprite.name}, ${name}`,
          got: hit && { object: hit.object.name, distance: hit.distance },
          expected: expected && { object: sprite.name, distance: expected.distance },
        })
      }
    }
    return { readings, errors: [] }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error) }
  } finally {
    close()
  }
}
