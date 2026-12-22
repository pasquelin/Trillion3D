import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { wantsContractLighting } from '../../../../frame/prepare/lit.ts'
import { firstImageShown } from '../../../deferred/compileLedger.ts'
import { shadowsRun } from '../../../../modules/shadows/world/engine.ts'
import { drawsLit } from '../../../../visibility/shader/shadeMode.ts'

/** @internal Whether a light may take a shadow by the word of the session `rt`: the shadows module runs
 *  (`shadowsRun`, the world's word read live) and `shadowQuality` is above 0, the code's readiness
 *  aside. Allocation-free. */
export const shadowsWanted = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  shadowsRun(rt.context) && readShadowSetting(rt, 'shadowQuality') > 0

/** Whether the view of the session `rt` may draw a shadow: a light may take one (`shadowsWanted`)
 *  and the view draws the lit image (`drawsLit`: beauty or one of its views, the maps' debug views
 *  among them) — a raw view plans no map. What the row of the pass slots wants, a superset of what
 *  the code draws, what the preparation fetches the shadows' code for and what the code's ask makes
 *  the maps' programs for. Allocation-free. */
export const shadowsAsked = (rt: Pick<WebgpuPagesRuntime, 'context' | 'run'>) =>
  drawsLit(rt.run.diagnostic) && shadowsWanted(rt)

/** The sessions, by their lights' state, whose shadows' code made the maps' programs they draw with
 *  (`landShadows`): at the preparation, which waits for them, or by the code's ask after the first
 *  image; none after the module's stop (`unlandShadows`). Only the code lands a session, and a code
 *  once arrived stays held: a session landed holds the code. */
const landed = new WeakSet<object>()

/** The session of `lights` holds the maps' programs its shadows draw with. */
export const landShadows = (lights: object) => void landed.add(lights)

/** The session of `lights` holds the maps' programs no more: the shadows module stopped. */
export const unlandShadows = (lights: object) => void landed.delete(lights)

/** Whether the session of `lights` holds the maps' programs its shadows draw with (`landShadows`). */
export const shadowsLanded = (lights: object) => landed.has(lights)

/** Whether the session `rt` showed its first image: before it, its preparation waits for the
 *  shadows' code and the maps' programs, so the shadows' readiness is not asked. */
const shown = (rt: Pick<WebgpuPagesRuntime, 'gpu'>) =>
  !!rt.gpu.device && firstImageShown(rt.gpu.device)

/** Whether any light takes a shadow: the one gate of every light, the sun's included, the contact
 *  and body shadows with them. Before the first image, the word alone (`shadowsWanted`): the
 *  lit programs' key is chosen at the preparation's first step, and the preparation waits for the
 *  code and the maps' programs. After it, the word while the session is ready: the maps' programs
 *  it draws with landed (`shadowsLanded`), which only the shadows' code lands — a module turned on,
 *  a quality raised from 0 or a code refused at the preparation draws the image of
 *  `shadowQuality: 0`, no frame held, until the code's ask lands them, which tells it once. Off, the
 *  frame plans no map and the lit programs drop their shadow code (`planPagedShadowFrame`,
 *  `directLightResources`). Allocation-free. */
export const shadowsOn = (rt: Pick<WebgpuPagesRuntime, 'context' | 'gpu' | 'lights'>) =>
  shadowsWanted(rt) && (!shown(rt) || shadowsLanded(rt.lights))

/** Whether the shadowed local lights are projected in one pass into the packed mask (`shadowOnePassProjection`); else each is projected
 *  alone into a layer of the per-light mask. */
export const shadowsOnePass = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readShadowSetting(rt, 'shadowOnePassProjection')

/** Whether the shadowed local lights are lit in the one pass of the lights' grid, their shadows read in the packed mask
 *  (`shadowOnePassProjection`) and the pass shared by every light of a cell (`clusteredDeferredShading`); else each is lit by a draw of its own. */
export const shadowsBatched = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  shadowsOnePass(rt) && readShadowSetting(rt, 'clusteredDeferredShading')

/** Whether the nodes that switch the volumetric translucent shadow on cast it: the project switch, with the classic maps alone. */
export const volumetricShadowsOn = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  !readShadowSetting(rt, 'shadowVirtualEnable') && readShadowSetting(rt, 'translucentObjectShadows')

/** Whether the project traces the translucent surfaces' shadow (`shadowTranslucentQuality` above 0). */
export const tracesTranslucent = (rt: WebgpuPagesRuntime) => rt.setup.translucentShadow.quality > 0

/** Whether the nearest translucent layer's sun shadow is projected and denoised as the opaque surfaces' are: the project traces the
 *  translucent surfaces' shadow (`tracesTranslucent`) and a sun's pages are marked in this image (`marksSunPages`). The front pass then
 *  writes the layer's normals, which the projection's receiver and the denoise read. */
export const projectsFrontSuns = (rt: WebgpuPagesRuntime) =>
  tracesTranslucent(rt) && marksSunPages(rt)

/** Whether the view's shadow pages are marked in this image: a lit view, the shadow maps' plan of an
 *  earlier image in place. */
const marksPages = (rt: WebgpuPagesRuntime) => {
  const { lights, views } = rt
  return (
    wantsContractLighting(rt) &&
    views.active.overrides.lighting &&
    shadowsOn(rt) &&
    !!lights.pagedShadow &&
    !!lights.buffer
  )
}

/** Whether a sun's shadow pages are marked in this image: the view's are (`marksPages`), and a sun casts. */
const marksSunPages = (rt: WebgpuPagesRuntime) => marksPages(rt) && rt.lights.store.shadowedSuns > 0

/** Whether the translucent and water surfaces read a shadow of a local light: one casts, and the project's switch
 *  (`shadowTranslucentLocalLights`) or a surface of the scene (`translucentLocalLightShadow`) lets it reach them. */
export const readsTranslucentLocals = (rt: WebgpuPagesRuntime) =>
  rt.lights.store.shadowedLocals > 0 &&
  (rt.setup.translucentShadow.localShadows ||
    rt.vis.blendPipelines?.translucentShadow?.local === true)

/** Whether this image marks shadow pages the translucent and water surfaces read: a sun's, or a local light's that reaches them. */
export const marksTranslucentPages = (rt: WebgpuPagesRuntime) =>
  marksPages(rt) && (rt.lights.store.shadowedSuns > 0 || readsTranslucentLocals(rt))

/** Whether the front layer's surfaces are written for the marks of the pages its fragments read: some are marked (`marksTranslucentPages`),
 *  and the translucent surfaces' shadow is traced. */
export const marksFrontPages = (rt: WebgpuPagesRuntime) =>
  tracesTranslucent(rt) && marksTranslucentPages(rt)
