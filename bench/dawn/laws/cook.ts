// The scale laws' generated scenes, cooked by this checkout's native compiler as a published scene
// is: their glTF written under `.mesure/out/law-scenes/<key>/source/`, compiled with simplification
// into `cache/` beside it, once — a cache already there is reused. Delete the folder once the laws'
// numbers are reported, as every measurement output.
//   node bench/dawn/laws/cook.ts world <count> | world-hlod <count> | object
// `world`: the open world of `count` objects (`scatter.ts`) on a ground as wide; `world-hlod`: the
// same world with HLOD layers sized to it (`layers.ts`), so its cache holds a world graph;
// `object`: one finely tessellated sphere, for the distance law. Prints the manifest's path.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_RAM_BUDGET_MB } from '../../../packages/sdk-core/src/contracts/compilerAbi.ts'
import { compileFullCache } from '../../../scripts/native/native-compiler.ts'
import { measureOutput } from '../../core/paths.ts'
import { LAW_HLOD } from './layers.ts'
import { sceneGltf, type SceneNode } from './gltf.ts'
import { lawObject, lawWorld } from './world.ts'

/** The folder of a law's scene. */
const lawScene = (key: string) => measureOutput('law-scenes', key)
/** Where a cooked scene's manifest lies. */
export const manifestOf = (key: string) =>
  join(lawScene(key), 'cache', 'native', 'full', 'manifest.json')

/** The open world of `count` objects (`world.ts`): the ground, then each kind instanced. */
function worldScene(count: number) {
  const { meshes, placed } = lawWorld(count)
  const nodes: SceneNode[] = [
    { mesh: 0 },
    ...placed.map((instances, k) => ({ mesh: k + 1, instances })),
  ]
  return { meshes, nodes }
}

/** The distance law's sphere, its centre a metre up. */
const objectScene = () => ({
  meshes: [lawObject()],
  nodes: [{ mesh: 0, translation: [0, 1, 0] }] as SceneNode[],
})

/** What the scene `key` is made of, and the HLOD job it is compiled with (`layers.ts`), none but for
 *  a `world-hlod` one: the other laws' scenes stay as they are. */
export function lawJob(key: string) {
  if (key === 'object') return { build: objectScene, hlod: {} }
  const [, family, count] = /^(world|world-hlod)-(\d+)$/.exec(key) ?? []
  if (!family) throw new Error(`LAW_SCENE: ${key}; world-<count>, world-hlod-<count> or object`)
  return { build: () => worldScene(Number(count)), hlod: family === 'world' ? {} : LAW_HLOD }
}

/** The scene `key` a law's point reads, written and compiled once; returns its manifest. */
export function cookPoint(key: string) {
  const { build, hlod } = lawJob(key)
  const manifest = manifestOf(key)
  if (existsSync(manifest)) return manifest
  const folder = lawScene(key)
  mkdirSync(join(folder, 'source'), { recursive: true })
  const { meshes, nodes } = build()
  const { json, bytes } = sceneGltf(meshes, nodes, 'scene.bin')
  writeFileSync(join(folder, 'source', 'scene.bin'), bytes)
  writeFileSync(join(folder, 'source', 'scene.gltf'), JSON.stringify(json))
  compileFullCache({
    cwd: folder,
    source: 'source/scene.gltf',
    threads: 4,
    ramMb: DEFAULT_RAM_BUDGET_MB,
    simplification: 'qem-endpoints',
    ...hlod,
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  return manifest
}

if (import.meta.main) {
  const [what, count] = process.argv.slice(2)
  if (!what)
    throw new Error(
      'usage: node bench/dawn/laws/cook.ts world <count> | world-hlod <count> | object',
    )
  console.log(cookPoint(count ? `${what}-${count}` : what))
}
