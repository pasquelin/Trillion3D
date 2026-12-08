// What the render proofs that open a compiled scene on Dawn share: the `three-stack` golden some of
// them compile, and the test scene others open — both read from disk, as the bench reads them.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MIB } from '../../../packages/math/src/constants.ts'
import { compileFullCache } from '../../../scripts/native/native-compiler.ts'
import type { MeasuredWorld } from '../../../packages/sdk-browser/src/session/explorer.ts'
import type { MeasuredWorldOptions } from '../../../packages/sdk-browser/src/session/options.ts'
import type { MeasuredWorldTarget } from '../../../packages/sdk-browser/src/session/target.ts'
import { manifestUrlOf } from '../scenes/caches.ts'
import { installProofGpu } from './onDawn.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import type { HlodOptions } from '../../../packages/sdk-core/src/contracts/hlodOptions.ts'

/** The measurement SDK the proofs open their worlds with, imported once Dawn is installed: its
 *  modules read the WebGPU globals as they load. */
export async function measurementSdk() {
  installProofGpu()
  return import('../../../bench/witnesses/measurement.ts')
}

/** A measured world opened on `canvas` with `options`, drawn by the engine's WebGPU page raster. */
export async function openEngineWorld(
  canvas: MeasuredWorldTarget,
  options: Omit<MeasuredWorldOptions, 'engine'>,
): Promise<MeasuredWorld> {
  const { openMeasuredWorld, webgpuPagesEngine } = await measurementSdk()
  return openMeasuredWorld(canvas, { ...options, engine: webgpuPagesEngine })
}

/** A canvas of the page's document, `width` × `height` CSS pixels, under `id`. */
export function proofCanvas(id: string) {
  installProofGpu()
  const canvas = document.createElement('canvas')
  canvas.id = id
  document.body.append(canvas)
  return canvas
}

/** The page shown or hidden, as a browser tells it: the document's `hidden` and
 *  `visibilityState`, then its `visibilitychange`. */
export function showPage(visible: boolean) {
  const page = globalThis.document as unknown as Record<string, unknown> & EventTarget
  Object.assign(page, { hidden: !visible, visibilityState: visible ? 'visible' : 'hidden' })
  page.dispatchEvent(new Event('visibilitychange'))
}

/** Compiles the `three-stack` coplanar golden into `<out>/cache` with the native compiler, and
 *  returns the addresses of its full manifest and of its objects folder. */
export const threeStackCache = (out: string) => coplanarCache(out, 'three-stack')

/** How a model is compiled: its simplification, the HLOD it names, its meshes' build. */
export type CompileOptions = {
  simplification?: 'none' | 'qem-endpoints'
  hlod?: HlodOptions
  meshBuild?: { distanceField: boolean }
}

/** Compiles `source` into `<out>/cache` as `options` say, and gives the address of its manifest. */
export function compileModel(out: string, source: string, options: CompileOptions = {}) {
  compileFullCache({
    cwd: REPOSITORY_ROOT,
    source,
    cache: resolve(out, 'cache'),
    resourceBase: `${pathToFileURL(source).href}/`,
    ...options,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  return pathToFileURL(resolve(out, 'cache/native/full/manifest.json')).href
}

/** Compiles the coplanar golden `name` (`tests/fixtures/formats/coplanar/`) into `<out>/cache`
 *  with the native compiler, and returns the addresses of its full manifest and objects folder. */
export function coplanarCache(out: string, name: string) {
  return {
    manifestUrl: compileModel(
      out,
      resolve(REPOSITORY_ROOT, 'tests/fixtures/formats/coplanar', name),
    ),
    objectsUrl: `${pathToFileURL(resolve(out, 'cache/native/objects')).href}/`,
  }
}

/** A test scene opened on the pages backend, full scope and imported lights, in a canvas of
 *  its own at `pixelRatio`, then posed. */
export interface TestScene {
  id: string
  width: number
  height: number
  pixelRatio: number
  /** The scene folder, relative to the repository root, under a scene root. */
  folder: string
  texturePoolBytes: number
  position: [number, number, number]
  target: [number, number, number]
  /** Options added to the scene's own (a fixed exposure, for a proof whose subject is not the meter's adaptation). */
  options?: Partial<Omit<MeasuredWorldOptions, 'engine'>>
}

export async function openTestScene(scene: TestScene): Promise<MeasuredWorld> {
  proofCanvas(scene.id)
  const world = await openEngineWorld(scene.id, {
    manifestUrl: pathToFileURL(resolve(REPOSITORY_ROOT, manifestUrlOf(scene.folder).slice(1))).href,
    scope: 'full',
    importedLights: true,
    interactive: false,
    width: scene.width,
    height: scene.height,
    pixelRatio: scene.pixelRatio,
    temporalAntialiasing: false,
    geometryPoolBytes: 16 * MIB,
    texturePoolBytes: scene.texturePoolBytes,
    ...scene.options,
  })
  await world.awaitPages()
  world.setPose({ ...world.homePose(), position: scene.position, target: scene.target })
  return world
}
