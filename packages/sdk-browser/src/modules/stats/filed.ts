import {
  SHOWN_FRAME_VERDICTS,
  type FrameMetrics,
} from '../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsParts } from '../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsSource } from './collect.ts'
import { frameSeries } from './frameSeries.ts'
import { startProfile, unprofiledOnFrame } from './profile.ts'
import { profileAsked } from '../../session/host/debugMode.ts'

/**
 * What the stats module files from the moment it starts, in the core: the frames its world draws
 * (`frameSeries`), how many drew an image, the latest frame's metrics, the interval of the last
 * frame that showed an image, and the `?profile` clock, which times only the page hooks added after
 * it starts. The report made of them (`collect.ts`) loads with the panel: a world that holds its
 * image sends no frame, so the frames filed before the panel arrived are its first report's.
 */
export interface StatsFiled {
  readonly world: StatsSource
  readonly series: ReturnType<typeof frameSeries>
  /** The images drawn since the module started: what the scene's count waits for
   *  (`sceneCounter`). */
  images: number
  /** The `?profile` rows' clock, started with the module; `null` without the flag or the CPU part. */
  readonly profile: ReturnType<typeof startProfile> | null
  /** The latest frame's metrics; `null` before a frame. */
  last: FrameMetrics | null
  /** The interval of the last frame that showed an image (`rafIntervalMs`), ms; `null` before one.
   *  A world that stopped drawing files a held frame after its last image (`frameHeld`, `still`),
   *  so `last` shows none: the panel's header starts from this one (`collect.ts`). A number, not
   *  the frame's metrics, which the world rewrites in place each frame. */
  lastShownMs: number | null
  /** Called with each frame's metrics once it is filed: what the collector files of it, the image
   *  shown that the panel's header writes (`collect.ts`); `null` with no collector, which the core
   *  then neither holds nor calls. */
  onFiled: ((metrics: FrameMetrics) => void) | null
  /** Takes the frame hook off and ends the profile. */
  stop(): void
}

/** Starts filing `world`'s frames for the stats module's `parts`. Its hook goes through the
 *  unwrapped hook list: it is no page hook, and the profile times none of it. */
export function fileStats(world: StatsSource, parts: StatsParts): StatsFiled {
  const profile = profileAsked() && parts.cpu ? startProfile(world) : null
  const filed: StatsFiled = {
    world,
    series: frameSeries(),
    images: 0,
    profile,
    last: null,
    lastShownMs: null,
    onFiled: null,
    stop() {
      unhook()
      profile?.stop()
    },
  }
  const unhook = unprofiledOnFrame(world)(({ metrics }) => {
    const at = performance.now()
    filed.last = metrics
    const verdict = metrics.frameVerdict
    if (!metrics.frameHeld && (!verdict || SHOWN_FRAME_VERDICTS.has(verdict)))
      filed.lastShownMs = metrics.rafIntervalMs
    if (filed.series.push(metrics, at)) filed.images++
    filed.series.trim(at)
    filed.onFiled?.(metrics)
  })
  return filed
}
