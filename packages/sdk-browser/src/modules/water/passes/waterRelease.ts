// What the water's code gives back when the water module stops (`PassSlotCode.release`), or once no water is left.
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { releaseEveryView } from '../../../frame/backend/state/view.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { holdIdle } from '../../../frame/scheduling.ts'
import { shadowsCode } from '../../shadows/engine.ts'
import { releaseWaterTargets, waterWanted } from '../waterTargets.ts'
import { releaseCaustics } from '../caustics/causticsPass.ts'
import { releaseRipples } from '../ripples/ripples.ts'
import { forgetWaterStandIn } from './waterGroups.ts'

/** A session's water: whether its last image had any, and the wait before what it held is given back. */
interface Life {
  wanted: boolean
  readonly idle: ReturnType<typeof holdIdle>
}
const lives = new WeakMap<WebgpuPagesRuntime, Life>()

/** The idle time over: all that is held goes, outside any frame, waiting for no later submit, which a view at rest never makes. A water
 *  back meanwhile, its image not drawn yet, keeps all: noted here, so that one gone again before that image starts the wait anew. */
function giveBack(rt: WebgpuPagesRuntime, life: Life) {
  if ((life.wanted = waterWanted(rt))) return
  releaseWater(rt)
  if (rt.gpu.device) destroyRetired(rt.gpu.device)
}

/** The record of the session's water, made at its first image with any. */
function lifeOf(rt: WebgpuPagesRuntime) {
  let life = lives.get(rt)
  if (!life) lives.set(rt, (life = { wanted: false, idle: holdIdle() }))
  return life
}

/**
 * Follows the session's water, read each image: whether the world holds any the settings draw (`waterWanted`). The image the last one
 * leaves in, or `thinWater` is turned off in, starts the engine's idle time (`holdIdle`, a second), at the end of which all that is
 * held is given back (`releaseWater`); a water back before stops it and finds everything in place, so that one that comes and goes
 * from an image to the next makes nothing again. A time and no count of images: a view at rest draws none.
 */
export function followWater(rt: WebgpuPagesRuntime) {
  const wanted = waterWanted(rt)
  if (!wanted && !lives.has(rt)) return false
  const life = lifeOf(rt)
  if (life.wanted !== wanted) {
    life.wanted = wanted
    if (wanted) life.idle.stop()
    else life.idle.restart(() => giveBack(rt, life))
  }
  return wanted
}

/**
 * The water module stopped, or its last water gone for a second (`followWater`): what the session holds of the water's passes given back at once — in
 * each of its views, the drawn one, the main one and those drawn beside it, the mask of the sun's
 * field shadow on the water and the caustics' map; the images of the fine ripples; the water's targets (its copies, depths, surface, separated
 * sun, tiles and uniform, with the groups made on them); the mask of the sun projected onto the
 * water; the separated sun's stand-in, made once on the session's handle of the device
 * (`waterGroups.ts`) —, each texture and buffer retired with the image that may still name it
 * (`retire`). Made again by the first image that draws the water once the module runs. Left: the
 * session's exclusion table, which the front layer and the object shadows cut the water surfaces
 * they draw by whatever the module says; the passes' own programs (`waterScenePipelines`), which
 * the device keeps for its life whatever drops them (`cachedBuild`) — forgotten, a start would
 * only make their modules and layouts again —, so a start draws with them at once; and the blend
 * program's water stage, the blend program's own. Whether it held any.
 */
export function releaseWater(rt: WebgpuPagesRuntime) {
  lives.get(rt)?.idle.stop()
  lives.delete(rt)
  // The masks of the sun's shadows are the shadows' code's, none held while it is absent.
  const shadows = shadowsCode()
  let held = !!shadows && releaseEveryView(rt, shadows.releaseFieldWaterMask)
  const device = rt.gpu.device
  if (!device) return held
  held = releaseEveryView(rt, releaseCaustics) || held
  held = releaseRipples(rt) || held
  held = releaseWaterTargets(rt.blendState, device) || held
  held = !!shadows?.releaseWaterSunProjection(rt.lights.pagedShadow?.res, device) || held
  return forgetWaterStandIn(device) || held
}
