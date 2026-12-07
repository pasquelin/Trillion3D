// Bench reference scenes, and the cache that carries them. The engine names no scene: the harness
// infers the name from the cache, and the campaign plays these when none is given.
import { existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

// Bench assets, read-only: `<scene>/` (sources) and `<scene>-derived/` (compiled cache, see
// `README.md` § Assets) under `.mesure/assets/` of the repo, off git. `TRILLION3D_ASSETS` points
// at another folder — a frozen copy, or that of another worktree.
export const ASSETS = process.env.TRILLION3D_ASSETS
  ? resolve(process.env.TRILLION3D_ASSETS)
  : resolve(import.meta.dirname, '../../../.mesure/assets')

/** Harness fallback when no named cache gives it a scene. */
export const DEFAULT_SCENE = 'sponza'

/** The fluids scene (`fluids/fluids.ts`): built in the page through the public API, it has no cache. */
export const FLUIDS_SCENE = 'fluids'
/** Whether a scene reads a compiled cache. */
export const readsCache = (scene: string) => scene !== FLUIDS_SCENE

/** The scenes the engine's reference images are drawn on, in this order. */
export const REFERENCE_SCENES = ['sponza', 'normal-tangent-mirror-test']

/** What the report must say of a scene, and that a reading does not carry. */
const SCENE_NOTES: Record<string, string> = {
  sponza:
    'Khronos glTF-Sample-Assets, public: an interior of 262 k triangles and 69 images, the big cut and the lighting of the bench (`bench/runner/assets/assets.ts`).',
  'normal-tangent-mirror-test':
    'Khronos glTF-Sample-Assets, public: a plane whose texture coordinates are mirrored halves — a fold the weld must not split, and that must cost the simplification nothing. Small on purpose: it proves a rule, it measures no frame.',
  [FLUIDS_SCENE]:
    'Fluids spike: one ocean, 100 floating bodies, 20 fires and 5 smoke volumes, built through the public API; the drawn ocean, the fires and the smoke are throwaway stand-ins.',
}

export const sceneNote = (scene: string) => SCENE_NOTES[scene] ?? null

export const sceneDerived = (scene: string, assets: string = ASSETS) =>
  join(assets, `${scene}-derived`)

/** The compiled manifest of `scene`'s cache. */
export const sceneManifest = (scene: string, assets: string = ASSETS) =>
  join(sceneDerived(scene, assets), 'native/full/manifest.json')

const cachePret = (scene: string, assets: string) => existsSync(sceneManifest(scene, assets))

/** What a reader of `scene`'s missing cache says: where it was looked for and the command that
 *  writes it — the models are fetched over the network and compiled by every core, a step run
 *  once before the proofs and the bench, never inside them (`README.md` § Assets). */
export const missingCache = (scene: string, assets: string = ASSETS) =>
  `no cache for ${scene} (${sceneManifest(scene, assets)}): run ` +
  `\`pnpm run build && pnpm run build:native && node bench/runner/assets/assets.ts --only ${scene}\`` +
  ' (or set TRILLION3D_ASSETS to a folder that holds it)'

/** `--scene nom` sets the assets cache on each side that does not have its own. */
export function applySceneFlag(flags: Map<string, string>, assets: string = ASSETS) {
  const scene = flags.get('scene')
  if (!scene || scene === 'true' || !readsCache(scene)) return
  const derived = sceneDerived(scene, assets)
  if (!flags.has('cache-after')) flags.set('cache-after', derived)
  if (flags.has('before') && !flags.has('cache-before')) flags.set('cache-before', derived)
}

/** Scene name of a side, inferred from the cache: the "derived" folder carries `<name>-derived`.
 *  `named`, the `--scene` flag, names a scene that reads no cache. */
export function sceneOf(cache: string | undefined, named?: string) {
  if (named && !readsCache(named)) return named
  if (!cache) return DEFAULT_SCENE
  const name = basename(resolve(cache))
  return name.endsWith('-derived') ? name.slice(0, -'-derived'.length) : name
}

/** Manifest URL of an assets scene cache. Required only if a side reads it. */
export function assetsManifest(scene: string, needed: boolean) {
  if (needed && !cachePret(scene, ASSETS)) throw new Error(missingCache(scene))
  return `/benchmark-assets/${scene}-derived/native/full/manifest.json`
}
