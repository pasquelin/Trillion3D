// How the visible law stages its scene in the engine (#1618): the shared unlit materials and the
// meshes of the boxes, the view made an object-ID view by the engine's own switches, and the page
// hidden long enough for the session to open again. `play.ts` plays the path on it.
import type { World } from '../../../../packages/sdk-browser/src/session/world/world.ts'
import { HIDDEN_RELEASE_MS } from '../../../../packages/sdk-browser/src/session/world/pageLeave.ts'
import { MATERIALS, boxMesh, centreOf, type SceneBox } from './scene.ts'

/** The engine's module as the law uses it: its world and its object API. */
export type Engine = typeof import('../../../../packages/sdk-browser/src/index.ts')

/** The camera's field, in degrees, and its near plane: the CPU image draws with the same. */
export const FOV = 60,
  NEAR = 0.1
/** The materials the objects share: unlit, white, each object's colour its vertices'. */
export const paintsOf = ({ material }: Engine) =>
  Array.from({ length: MATERIALS }, (_, k) =>
    material.meshBasic({
      color: '#ffffff',
      vertexColors: true,
      side: k === 1 ? 'double' : 'front',
      name: `visible-law-${k}`,
    }),
  )

export type Paints = ReturnType<typeof paintsOf>

/** The meshes of `boxes` made in `world` wearing `paints`, each placed at its box's centre, by
 *  identifier. */
export function build(engine: Engine, world: World, boxes: readonly SceneBox[], paints: Paints) {
  const { buffer, geometry, object } = engine
  const meshes = new Map<number, { position: { x: number; set(...v: number[]): void } }>()
  for (const box of boxes) {
    const data = boxMesh(box)
    const shape = geometry.createBuffer({
      position: buffer.float32(data.positions, 3),
      normal: buffer.float32(data.normals, 3),
      color: buffer.float32(data.colors, 3),
      index: buffer.uint32(data.indices),
    })
    const mesh = object.mesh(shape, paints[box.material])
    mesh.position.set(...centreOf(box))
    world.scene.add(mesh)
    meshes.set(box.id, mesh)
  }
  return meshes
}

/**
 * The view as an object-ID view: every step between a surface's colour and the image that would
 * move it taken off by the engine's own switches — no display curve nor film curve, an exposure of
 * 1, no vignette, sharpening, local exposure, bloom, ambient occlusion, grain or fringe, no pass of
 * the effect chain (the motion blur and the bloom every world starts with: the blur gathers a
 * moving thin object's pixels with the background's, so no pixel shows its identifier) — and the
 * temporal accumulation bypassed (`no-temporal-aa`): each image is its own frame's, a hole the
 * history would hide for a few frames shows. The camera takes the canvas's shape and the field and
 * near plane the CPU image draws with.
 */
export function neutralView(world: World, canvas: { width: number; height: number }) {
  // At the display's resolution: one image pixel a canvas pixel, no resample blending two objects.
  world.renderScale = 1
  world.toneMapping = 'none'
  world.exposure = 1
  world.vignette = 0
  world.sharpness = 0
  world.exposureSettings = {
    localExposureHighlightContrast: 1,
    localExposureShadowContrast: 1,
    localExposureDetailStrength: 1,
  }
  world.bloom = { bloomQuality: 'off' }
  world.effects.clear()
  world.ambientOcclusion = { ambientOcclusion: false }
  world.film = { filmGrainIntensity: 0, chromaticAberration: 0 }
  world.colorGrading = { toneCurveAmount: 0, expandGamut: 0, blueCorrection: 0 }
  world.diagnostic.mode = 'no-temporal-aa'
  if (world.diagnostic.mode !== 'no-temporal-aa')
    throw new Error(
      `VISIBLE_LAW: the engine draws no view no-temporal-aa (${world.diagnostic.mode})`,
    )
  Object.assign(world.camera, {
    fov: FOV,
    near: NEAR,
    far: 500,
    aspect: canvas.width / canvas.height,
  })
}

/** The page hidden past `HIDDEN_RELEASE_MS` and shown again: its session given back and opened
 *  anew, every merged cell waiting again on its mesh (`assemblies.ts`, `reopen`). */
export async function hideAndShow() {
  const document = globalThis.document as unknown as Record<string, unknown> & EventTarget
  const show = (hidden: boolean) => {
    Object.assign(document, { hidden, visibilityState: hidden ? 'hidden' : 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  show(true)
  await new Promise((done) => setTimeout(done, HIDDEN_RELEASE_MS + 1000))
  show(false)
}
