// The scene the meshes' fields proof opens (`mesh-probes.gpu.ts`), generated and compiled by the native compiler: a ground and, over it, a
// block that overhangs it, a metre above the ground and a metre thick. The block is large (its bounding sphere is metres wide, well
// over the 30 cm under which a mesh is left out of the meshes' trace) and thick enough for its distance field to hold its faces. The
// ground under it sees the sun not at all, and the sky through the gap between the two: what the view probes' rays find there is the block.
// `fields` false compiles the same scene with no distance field for its meshes, the third world of the proof. Y is up, a unit is a metre.
import {
  box,
  colour,
  generatedModel,
  ground,
  sceneSource,
  type Vec,
} from '../world/generatedShapes.ts'

/** Half the side of the ground, which lies in the plane `y = 0`. */
const GROUND_HALF = 20
/** The overhanging block: its corners. */
const BLOCK = { low: [-2.5, 1, -2.5] as Vec, high: [2.5, 2, 2.5] as Vec }

/** The glTF of the ground and the block, and its binary, written in `directory`. */
const writeSource = (directory: string) =>
  sceneSource(
    directory,
    [ground(GROUND_HALF), box(BLOCK.low, BLOCK.high)],
    [
      { name: 'ground', mesh: 0 },
      { name: 'block', mesh: 1 },
    ],
    [colour([0.6, 0.6, 0.6]), colour([0.8, 0.3, 0.2])],
  )

/** The scene compiled once a file and a kind of build (`fields`: the meshes' distance fields built, or not) into the proof's own area, and the
 *  address of its full manifest. */
const compiled = new Map<boolean, string>()
export function meshProbesManifest(fields: boolean) {
  const kept = compiled.get(fields)
  if (kept) return kept
  const manifest = generatedModel(fields ? 'mesh-probes' : 'mesh-probes-plain', writeSource, {
    simplification: 'none',
    meshBuild: { distanceField: fields },
  })
  compiled.set(fields, manifest)
  return manifest
}
