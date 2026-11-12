// What decides the cut a world of the raster track rests on, read from its engine's runtime (`keepWorldRuntime`): the streaming
// quality scale the pool's pressure moves (`../../../packages/sdk-browser/src/geometry/residency/poolPressure.ts`), followed at
// each update of the streaming and read at rest beside the lowest scale and the marks the update reads; the threshold the
// selection was last given and the one the adopted cut was made with; the pool's slots and what the image asks of them; the page
// budget's verdicts; the catalogue.
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { pressureSlots } from '../../../packages/sdk-browser/src/geometry/residency/poolPressure.ts'
import { readSetting } from '../../../packages/sdk-core/src/contracts/settingRules.ts'
import {
  STREAMING_RULES,
  type StreamingField,
} from '../../../packages/sdk-core/src/contracts/streamingOptions.ts'
import { keepWorldRuntime } from '../../kit/device/pagesRuntime.ts'

/** What the streaming's updates saw since the last reading (`restTerms`): the runtimes made, the updates, the scale's falls and
 *  rises, the updates of its first and last fall, its lowest, the lowest scale the first update read, and the most pages an image
 *  asked of the pool (its root cover's included). */
const fresh = () => ({
  runtimes: 0,
  updates: 0,
  falls: 0,
  rises: 0,
  firstFall: -1,
  lastFall: -1,
  lowest: 1,
  firstMinScale: NaN,
  mostRequested: 0,
})
let seen = fresh()

const read = (rt: WebgpuPagesRuntime, field: StreamingField) =>
  readSetting(STREAMING_RULES, rt.context, field)

/** Each update of `rt`'s streaming followed: the scale before and after it. */
function follow(rt: WebgpuPagesRuntime) {
  seen.runtimes++
  const queue = rt.services.residency,
    update = queue.queueCuts
  queue.queueCuts = (readbacks) => {
    const before = queue.qualityScale
    update(readbacks)
    const scale = queue.qualityScale
    seen.updates++
    if (Number.isNaN(seen.firstMinScale)) seen.firstMinScale = read(rt, 'streamingQualityMinScale')
    if (scale < before) {
      seen.falls++
      if (seen.firstFall < 0) seen.firstFall = seen.updates
      seen.lastFall = seen.updates
    } else if (scale > before) seen.rises++
    seen.lowest = Math.min(seen.lowest, scale)
    seen.mostRequested = Math.max(seen.mostRequested, rt.services.residencySets.requestedCount)
  }
}

const runtime = keepWorldRuntime(follow)

/** The terms of the cut the world opened last rests on, and what its streaming's updates saw since the last reading. */
export function restTerms() {
  const rt = runtime()
  if (!rt) throw new Error('no engine runtime was kept')
  const { services, run, setup, layout } = rt,
    { residencySets: sets } = services,
    pool = setup.geometryPool,
    adopted = run.gpuSelection?.peek()
  const terms = {
    ...seen,
    scale: services.residency.qualityScale,
    minScale: read(rt, 'streamingQualityMinScale'),
    marks: [read(rt, 'streamingQualityMinPoolPercent'), read(rt, 'streamingQualityMaxPoolPercent')],
    threshold: run.selectionUniforms.pixelError,
    adoptedThreshold: adopted?.uniforms.pixelError ?? null,
    pool: {
      slots: pool.slots,
      budgetSlots: pool.budgetSlots,
      roots: pool.roots.slots,
      clamp: pool.clamp,
      pressureSlots: pressureSlots(pool, sets.coverSlots),
    },
    asked: {
      requested: sets.requestedCount,
      keep: sets.keepCount,
      cover: sets.coverSlots,
      drawnCoarse: sets.drawnCoarse,
      adoptedPages: adopted?.result.pageCount ?? null,
      truncated: adopted?.result.truncated ?? false,
    },
    budget: {
      limited: run.coverageBudgetLimited,
      over: run.overBudget,
      busy: services.residency.busy,
    },
    catalogue: layout.packedPages.length,
  }
  seen = fresh()
  return terms
}

/** What `restTerms` reads. */
export type RestTerms = ReturnType<typeof restTerms>
