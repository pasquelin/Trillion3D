import { environmentCurve } from '../../../../sdk-core/src/scene/core/environment.ts'
import { wantsContractLighting } from '../../frame/prepare/lit.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { WebgpuView } from '../../frame/backend/state/view.ts'
import { commitOnSubmit } from '../../gpu/core/frameRetire.ts'
import { askToneBake } from '../../lighting/toneLut.ts'
import { showsRaw } from '../../visibility/shader/shadeMode.ts'
import { colorGradingSettings } from './settings.ts'
import { readingDiffers } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  COLOR_GRADING_RULES,
  type ColorGradingValues,
} from '../../../../sdk-core/src/contracts/colorGradingOptions.ts'

/** Whether the view's lit colour goes through the tone table: lit by declared lamps, and not shown
 *  in raw values. */
const tableWanted = (rt: WebgpuPagesRuntime) =>
  wantsContractLighting(rt) && !showsRaw(rt.run.diagnostic)

/** The table's baking program of `device`, known ahead once the lighting that composes a lit image
 *  is made, lit by lamps or not yet, the host's unlit view too (`askToneBake`): the first image
 *  waits for it, so a view lit after it — a lamp added, the unlit view left — finds it compiled and
 *  never composes a table no bake wrote; after it swapped in under the session's frame gate, no
 *  frame held (`../../frame/loop/framePipelines.ts`). */
export function askToneTable(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.gpu.deferred) askToneBake(device, rt.run.gate)
}

/** What a view's image was graded with (`WebgpuView.toneDrawn`). */
type ToneDrawn = NonNullable<WebgpuView['toneDrawn']>

/** Whether `drawn` is another grade than `values` and the display curve's rank `rank`. */
const drawnMoved = (drawn: ToneDrawn, values: ColorGradingValues, rank: number) =>
  drawn.rank !== rank || readingDiffers(COLOR_GRADING_RULES, drawn.values, values)

/** Whether the drawn view's last lit image was graded otherwise than its settings and the display
 *  curve ask now (`WebgpuView.toneDrawn`), whatever table another view of another grade
 *  (`Camera.postProcessSettings`) baked since; a view that drew none asks the table itself. */
function gradeMoved(rt: WebgpuPagesRuntime, values: ColorGradingValues, rank: number) {
  const drawn = rt.views.active.toneDrawn
  return drawn ? drawnMoved(drawn, values, rank) : rt.gpu.deferred!.toneLut.moving(values, rank)
}

/** The grade a view's image being encoded is drawn with, and the commit that makes it the view's
 *  (`toneDrawn`) once that image is submitted (`commitOnSubmit`): one a view, made at its first
 *  image of a grade it had not drawn. A view's images are encoded and settled one at a time. */
type DrawnStage = ToneDrawn & { commit: () => void }
const stages = new WeakMap<WebgpuView, DrawnStage>()

/** The stage of `view`'s grade (`DrawnStage`). */
function stageOf(view: WebgpuView) {
  const held = stages.get(view)
  if (held) return held
  const stage: DrawnStage = {
    values: {} as ColorGradingValues,
    rank: -1,
    commit() {
      const drawn = (view.toneDrawn ??= { values: {} as ColorGradingValues, rank: -1 })
      Object.assign(drawn.values, stage.values)
      drawn.rank = stage.rank
    },
  }
  stages.set(view, stage)
  return stage
}

/** Whether the tone table, once baked, grades the drawn view otherwise than its settings and the
 *  scene's display curve ask now, so a view that rests is drawn again
 *  (`../../frame/loop/unsettled.ts`): what the view's own last image was graded with
 *  (`gradeMoved`). A table never baked — a view whose passes after the lighting are off — has
 *  nothing to be drawn again for. */
export function toneMoving(rt: WebgpuPagesRuntime) {
  const lut = rt.gpu.deferred?.toneLut
  if (!lut?.baked || !tableWanted(rt)) return false
  return gradeMoved(rt, colorGradingSettings(rt), environmentCurve(rt.lights.store.environment))
}

/**
 * Bakes the tone table again into the frame's encoder when its settings or the scene's display
 * curve changed since the last baking, before anything reads it: the composition, and the
 * transparents drawn on display values, which copy its words (`createToneLut`). Nothing for a view
 * the lighting does not light: no pass reads a table there. A view shown in raw values bakes too —
 * the composition reads none, but its layers do and the bake is made only where a setting moved.
 * The table as the view's image reads it is the view's own grade (`WebgpuView.toneDrawn`): the
 * session's one table is baked again where two views grade differently. Both records — what the
 * table holds, what the view's image was graded with — are the image's once `encoder` is submitted
 * (`commitOnSubmit`): a frame dropped after its bake leaves the view drawn again in its grade, the
 * table baked again.
 */
export function encodeToneTable(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const lut = rt.gpu.deferred?.toneLut
  if (!lut || !wantsContractLighting(rt)) return
  const values = colorGradingSettings(rt),
    rank = environmentCurve(rt.lights.store.environment)
  lut.encode(encoder, values, rank)
  // Its program compiling, the table holds another grade: the image is not drawn in this one.
  if (lut.moving(values, rank)) return
  const view = rt.views.active
  if (view.toneDrawn && !drawnMoved(view.toneDrawn, values, rank)) return
  const stage = stageOf(view)
  Object.assign(stage.values, values)
  stage.rank = rank
  commitOnSubmit(encoder, stage.commit)
}
