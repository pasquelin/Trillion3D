// Page of the append-deform proof: a world draws a row of still meshes, then meshes a skeleton, morph
// weights or waves move, and meshes whose vertices the host rewrites, are added to the scene while
// its session runs (`append/webgpuAppend.ts`, `deformation/growth.ts`), and the image is the one of
// a world opened on all of them at once. A generated scene: no file of the site.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { apartOfImages, joined, row, type Image, type World } from './appendProof.ts'
import {
  ball,
  cloth,
  coloured,
  glass,
  twoSets,
  vividPaint,
  coatedPaint,
  morphed,
  paint,
  rewritten,
  sea,
  short,
  skinned,
  swell,
  tall,
} from './appendDeformScenes.ts'

const held =
  (...contents: Array<(world: World) => void>) =>
  (world: World) => {
    row(world, ball, paint, 2)
    for (const content of contents) content(world)
  }

/** A skinned geometry in a session that moves nothing: the stage is made for it. */
export const runSkinnedFirst = () => joined(held(), (world) => skinned(world, tall, -1))

/** Skinned meshes joining a session that moves skinned meshes already. */
export const runSkinned = () =>
  joined(
    held((world) => skinned(world, tall, -1)),
    (world) => skinned(world, short, -3),
  )

/** More meshes of the batch the session holds: its rows grow, a record each. */
export const runSkinnedRows = () =>
  joined(
    held((world) => skinned(world, tall, -1, 1)),
    (world) => skinned(world, tall, -3, 5),
  )

/** Morphed meshes in a session that moves nothing. */
export const runMorphFirst = () => joined(held(), (world) => morphed(world, -1))

/** Morphed meshes, then another batch of them. */
export const runMorph = () =>
  joined(
    held((world) => morphed(world, -1, 1)),
    (world) => morphed(world, -3, 4),
  )

/** A sea in a session that moves nothing. */
export const runWavedFirst = () => joined(held(), (world) => sea(world, -2))

/** A sea beside one the session holds, and more sheets of the held one. */
export const runWavedRows = () =>
  joined(
    held((world) => sea(world, -2)),
    (world) => sea(world, -5, cloth, 3),
  )

/** A translucent sea: a blended copy the waves move. */
export const runWavedBlended = () => joined(held(), (world) => sea(world, -2, glass))

/** Meshes whose vertices are read as floats, in a session that reads none. */
export const runFloats = () => joined(held(), (world) => row(world, rewritten, cloth, -1))

/** More translucent sheets the waves carry than the batch's rows hold: the blended copies and the
 *  records that name them by their world follow the larger buffer. */
export const runWavedBlendedRows = () =>
  joined(
    held((world) => sea(world, -2, glass)),
    (world) => sea(world, -6, glass, 3),
  )

/** Meshes whose vertices are read as floats and carry colours, joining a session whose float pool
 *  was laid out without any: held float meshes beside. */
export const runColours = () =>
  joined(
    held((world) => row(world, rewritten, cloth, -1)),
    (world) => row(world, coloured, vividPaint, -3),
  )

/** The same in a session that reads no float geometry at all. */
export const runColoursFirst = () => joined(held(), (world) => row(world, coloured, vividPaint, -3))

/** Meshes whose vertices are read as floats and carry a second UV set. */
export const runSecondUv = () =>
  joined(
    held((world) => row(world, rewritten, cloth, -1)),
    (world) => row(world, twoSets, coatedPaint, -3),
  )

/** Both lists, one after the other, then more meshes of the first. */
export const runColoursAndSecondUv = () =>
  joined(
    held((world) => row(world, rewritten, cloth, -1)),
    (world) => {
      row(world, coloured, vividPaint, -3)
      row(world, twoSets, coatedPaint, -5)
      row(world, coloured, vividPaint, -7, 5)
    },
  )

/** Everything at once, one after the other. */
export const runAll = () =>
  joined(held(), (world) => {
    skinned(world, tall, -1)
    morphed(world, -3)
    sea(world, -5)
    row(world, rewritten, cloth, -7)
  })
/** Two meshes of one batch posed by `weights`, one morph weight each. */
function posedMorphs(world: World, weights: number[]) {
  weights.forEach((weight, i) => {
    const mesh = object.mesh(swell, paint)
    mesh.position.set((i - (weights.length - 1) / 2) * 1.6, 0.6, -1)
    mesh.morphTargetInfluences![0] = weight
    world.scene.add(mesh)
  })
}

/** The images of two rows of one batch posed differently, in either order, and alike: each row
 *  draws its own pose, so the three differ, and each is stable (a fresh open and a grown world
 *  agree on it). */
export async function runPoses() {
  const results = [],
    fresh: Image[] = []
  for (const weights of [
    [0.2, 0.9],
    [0.9, 0.2],
    [0.2, 0.2],
  ]) {
    const result = await joined(
      held((world) => posedMorphs(world, weights)),
      (world) => row(world, ball, paint, -9, 1),
      (_, opened) => void fresh.push(opened),
    )
    results.push(result)
  }
  return {
    // Each joined image is its fresh open's, within the noise its feedback leaves; and each pose's
    // image lies beyond those bounds from the others', what a row drawn in another's pose would show.
    apart: results.map((result) => result.apart),
    poses: [
      apartOfImages(fresh[0], fresh[1]),
      apartOfImages(fresh[0], fresh[2]),
      apartOfImages(fresh[1], fresh[2]),
    ],
    sessions: results.map((result) => result.sessions),
  }
}
