// The scene the reservoirs' proof opens (`reservoir-light.gpu.ts`), generated and compiled by the native compiler: a ground alone, forty
// metres a side in the plane `y = 0`, so that every ray a pixel at its middle casts over its hemisphere leaves the scene and meets the sky.
// Compiled, it holds the triangles the scene trace casts the reservoirs' rays through, which a world built at run time does not. Y is up, a
// unit is a metre.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { measureOutput } from '../../../bench/core/paths.ts'
import { compileFullCache } from '../../../scripts/native/native-compiler.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { colour, ground, sceneSource } from '../world/generatedShapes.ts'

/** Half the side of the ground. */
export const GROUND_HALF = 20

/** The glTF of the ground and its binary, written in `directory`. */
const writeSource = (directory: string) =>
  sceneSource(
    directory,
    [ground(GROUND_HALF)],
    [{ name: 'ground', mesh: 0 }],
    [colour([0.5, 0.5, 0.5])],
  )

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
