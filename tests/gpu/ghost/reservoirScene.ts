// The scene the reservoirs' proof opens (`reservoir-light.gpu.ts`), generated and compiled by the native compiler: a ground alone, forty
// metres a side in the plane `y = 0`, so that every ray a pixel at its middle casts over its hemisphere leaves the scene and meets the sky.
// Compiled, it holds the triangles the scene trace casts the reservoirs' rays through, which a world built at run time does not. Y is up, a
// unit is a metre.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { measureOutput } from '../../../bench/core/paths.ts'
import { compileFullCache } from '../../../scripts/native/native-compiler.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { colour, packShapes, quad } from '../world/generatedShapes.ts'

/** Half the side of the ground. */
export const GROUND_HALF = 20

/** The glTF of the ground and its binary, written in `directory`. */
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
  const { views, accessors, chunks, byteLength, meshes } = packShapes([ground])
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'ground', mesh: 0 }],
    meshes,
    materials: [colour([0.5, 0.5, 0.5])],
    buffers: [{ uri: 'scene.bin', byteLength: byteLength() }],
    bufferViews: views,
    accessors,
  }
  mkdirSync(directory, { recursive: true })
  writeFileSync(resolve(directory, 'scene.bin'), Buffer.concat(chunks))
  writeFileSync(resolve(directory, 'scene.gltf'), JSON.stringify(gltf))
}

/** The scene compiled once into the proof's own area, and the address of its full manifest. */
let compiled: string | undefined
export function reservoirGroundManifest() {
  if (compiled) return compiled
  const out = measureOutput('gpu-proofs', 'reservoir-light')
  const source = resolve(out, 'source')
  writeSource(source)
  compileFullCache({
    cwd: REPOSITORY_ROOT,
    source,
    cache: resolve(out, 'cache'),
    resourceBase: `${pathToFileURL(source).href}/`,
    simplification: 'none',
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  compiled = pathToFileURL(resolve(out, 'cache/native/full/manifest.json')).href
  return compiled
}
