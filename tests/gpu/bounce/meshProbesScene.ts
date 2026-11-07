// The scene the meshes' fields proof opens (`mesh-probes.gpu.ts`), generated and compiled by the native compiler: a ground and, over it, a
// block that overhangs it, a metre above the ground and a metre thick. The block is large (its bounding sphere is metres wide, well
// over the 30 cm under which a mesh is left out of the meshes' trace) and thick enough for its distance field to hold its faces. The
// ground under it sees the sun not at all, and the sky through the gap between the two: what the screen probes' rays find there is the block.
// `fields` false compiles the same scene with no distance field for its meshes, the third world of the proof. Y is up, a unit is a metre.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { measureOutput } from '../../../bench/core/paths.ts'
import { compileFullCache } from '../../../scripts/native/native-compiler.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { box, colour, packShapes, quad, type Vec } from '../world/generatedShapes.ts'

/** Half the side of the ground, which lies in the plane `y = 0`. */
const GROUND_HALF = 20
/** The overhanging block: its corners. */
const BLOCK = { low: [-2.5, 1, -2.5] as Vec, high: [2.5, 2, 2.5] as Vec }

/** The glTF of the ground and the block, and its binary, written in `directory`. */
function writeSource(directory: string) {
  const g = GROUND_HALF
  const ground = quad(
    [
      [-g, 0, -g],
      [-g, 0, g],
      [g, 0, g],
      [g, 0, -g],
    ],
    [0, 1, 0],
    { positions: [], normals: [], indices: [] },
  )
  const shapes = [ground, box(BLOCK.low, BLOCK.high)]
  const { views, accessors, chunks, byteLength, meshes } = packShapes(shapes)
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'ground', mesh: 0 },
      { name: 'block', mesh: 1 },
    ],
    meshes,
    materials: [colour([0.6, 0.6, 0.6]), colour([0.8, 0.3, 0.2])],
    buffers: [{ uri: 'scene.bin', byteLength: byteLength() }],
    bufferViews: views,
    accessors,
  }
  mkdirSync(directory, { recursive: true })
  writeFileSync(resolve(directory, 'scene.bin'), Buffer.concat(chunks))
  writeFileSync(resolve(directory, 'scene.gltf'), JSON.stringify(gltf))
}

/** The scene compiled once a file and a kind of build (`fields`: the meshes' distance fields built, or not) into the proof's own area, and the
 *  address of its full manifest. */
const compiled = new Map<boolean, string>()
export function meshProbesManifest(fields: boolean) {
  const kept = compiled.get(fields)
  if (kept) return kept
  const out = measureOutput('gpu-proofs', fields ? 'mesh-probes' : 'mesh-probes-plain')
  const source = resolve(out, 'source')
  writeSource(source)
  compileFullCache({
    cwd: REPOSITORY_ROOT,
    source,
    cache: resolve(out, 'cache'),
    resourceBase: `${pathToFileURL(source).href}/`,
    simplification: 'none',
    meshBuild: { distanceField: fields },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  const manifest = pathToFileURL(resolve(out, 'cache/native/full/manifest.json')).href
  compiled.set(fields, manifest)
  return manifest
}
