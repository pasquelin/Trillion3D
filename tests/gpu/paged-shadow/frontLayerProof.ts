// What the proofs of the nearest translucent layer's sun shadow share (#1679, `thin-back-shadow.gpu.ts`, `lit-layer-shadow.gpu.ts`,
// `sun-lit-front-pass.gpu.ts`): an engine whose two opens of one scene draw the same image, the receivers they shade, a grating of
// slats over a receiver under a wide sun from above or from below, and the count of the pixels the slats shade.
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import type { PageSurface } from '../../../packages/sdk-browser/src/geometry/pages/surface.ts'
import type { EngineContext } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../packages/sdk-core/src/contracts/shadowMapOptions.ts'
import {
  batisseur,
  engine,
  release,
  square,
  type ScenePreparee,
} from '../../kit/device/sharedSceneProof.ts'
import { untilHeld } from '../../kit/device/sceneImageProof.ts'
import { SHADOW_PAGES_LIGHT, pixelLuminance } from './shadowScene.ts'
import { penumbraCamera } from './penumbraScene.ts'

/** A held image: whether it held, and its RGBA bytes. */
export type Shot = { held: boolean; pixels: number[] }

/** The sun of the proofs: a disk of 0.1 radian, from above (`below` false) or from below, its shadow cast where `casts`. */
export const sunOf = (below: boolean, casts = true): SceneLight => ({
  id: 'front-sun',
  kind: 'directional',
  direction: [0.05, 0.02, below ? 1 : -1],
  color: [1, 1, 1],
  intensity: 3,
  angularRadius: 0.1,
  castsShadow: casts,
})

/**
 * An engine over `scene` lit by `sun` alone, the translucent surfaces' shadow traced (`shadowTranslucentQuality` 1) by the rays
 * a blended fragment takes: two opens of one scene draw the same image — one phase of the noise, no temporal antialiasing, no
 * occlusion, no bounced light, no reflection unless `more` asks it —, one exposure for every image. Its light store comes with it.
 */
export function frontEngine(
  device: GPUDevice,
  events: unknown[],
  scene: ScenePreparee,
  sun: SceneLight,
  more: Partial<EngineContext> = {},
) {
  const sceneLights = createSceneLightStore()
  sceneLights.add(sun)
  const { backend, canvas } = engine(scene, device, (e) => events.push(e), {
    sceneLights,
    pixelError: 1,
    shadowTranslucentQuality: 1,
    shadowRayCountDirectional: PAGED_SHADOW_UNFILTERED_RAYS,
    translucentBounce: false,
    freezeTemporalSequences: true,
    temporalAntialiasing: false,
    ambientOcclusionIntensity: 0,
    reflectionQuality: 'off',
    ...SHADOW_PAGES_LIGHT,
    ...more,
  })
  return { backend, canvas, sceneLights, done: () => release(backend, canvas, scene) }
}

/** The held image of `scene` under `sun`, looked at straight down (`penumbraCamera`), with `more`; `kept` run once it is held,
 *  before the engine gives its targets back. */
export async function shotOf(
  device: GPUDevice,
  events: unknown[],
  scene: ScenePreparee,
  sun: SceneLight,
  more: Partial<EngineContext> = {},
  kept?: () => Promise<void>,
): Promise<Shot> {
  const { backend, done } = frontEngine(device, events, scene, sun, more)
  try {
    await backend.prepare()
    const { settled: held, rendered } = await untilHeld(backend, penumbraCamera())
    // What the caller reads of the engine's targets while it still holds them.
    await kept?.()
    return { held: held !== null, pixels: held ?? rendered ?? [] }
  } finally {
    await done()
  }
}

/** A thin translucent receiver (`thinSurface`: a subsurface colour), blended and lit by the forward lights. */
export const thinReceiver = () =>
  G.standardSurface({
    ...{ color: 0x606060, subsurfaceColor: 0xe0e0e0, roughness: 0.8 },
    ...{ transparent: true, opacity: 1, side: G.DOUBLE_SIDE, litFrom: 'lights' },
  })

/**
 * The receiver `receiver`, a 4 × 4 square at height 0.2 under the camera drawn by `pass` (a blend's unless given), and, unless `open`, a grating of opaque slats 0.1 wide
 * and 0.3 apart 2.8 from it on the sun's side (`below`: under it, no ground between; else over it, above a ground).
 */
export function gratingScene(
  receiver: PageSurface,
  below: boolean,
  open = false,
  pass = 'clustered-blend',
) {
  const builder = batisseur()
  const add = (z: number, x: number, sx: number, sy: number, s: PageSurface, pass: string) => {
    const mesh = G.mesh(square(1), s)
    mesh.position.set(x, 0, z)
    mesh.scale.set(sx, sy, 1)
    builder.source.add(mesh)
    builder.add(mesh, pass, 1)
  }
  const grey = () => G.standardSurface({ color: 0xbbbbbb, roughness: 0.8, side: G.DOUBLE_SIDE })
  if (!below) add(0, 0, 8, 8, grey(), 'exact-clusters')
  const slats = below ? -2.6 : 3
  if (!open) for (let x = -4.5; x <= 4.5; x += 0.3) add(slats, x, 0.05, 8, grey(), 'exact-clusters')
  add(0.2, 0, 2, 2, receiver, pass)
  return builder.fini()
}

/** The pixels `slats` shades past `open` by more than four steps, and their count. */
export function shadedPixels(slats: number[], open: number[]) {
  const [a, b] = [Uint8Array.from(slats), Uint8Array.from(open)]
  let shaded = 0
  for (let i = 0; i < a.length / 4; i++)
    if (pixelLuminance(b, i) - pixelLuminance(a, i) > 4) shaded++
  return { shaded, pixels: a.length / 4 }
}
