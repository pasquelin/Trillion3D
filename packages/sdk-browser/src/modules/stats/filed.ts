import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsParts } from '../../../../sdk-core/src/modules/stats/report.ts'
import {
  fileImage,
  imageRecords,
  type ImageRecords,
} from '../../../../sdk-core/src/modules/stats/shownImage.ts'
import type { StatsSource } from './collect.ts'
import { frameSeries } from './frameSeries.ts'
import { startProfile, unprofiledOnFrame } from './profile.ts'
import { profileAsked } from '../../session/host/debugMode.ts'

/**
 * What the stats module files from the moment it starts, in the core: the frames its world draws
 * (`frameSeries`), how many drew an image, the latest frame's metrics, the last image shown,
 * drawn and timed on the GPU (`lastImages`, which the panel's header writes as each image is
 * shown: `onShown`), and the `?profile` clock, which times only the page hooks added after it starts. The report made of them
 * (`collect.ts`) loads with the panel: a world that holds its image sends no frame, so the frames
 * filed before the panel arrived are its first report's.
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
  /** The last image shown, drawn and timed on the GPU, rewritten in place each frame
   *  (`fileImage`). */
  readonly lastImages: ImageRecords
  /** Called as each image is shown, once it is filed: the panel's header and lines written with
   *  it; `null` with no panel to write. */
  onShown: (() => void) | null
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
    lastImages: imageRecords(),
    onShown: null,
    stop() {
      unhook()
      profile?.stop()
    },
  }
  const unhook = unprofiledOnFrame(world)(({ metrics }) => {
    const at = performance.now()
    filed.last = metrics
    if (filed.series.push(metrics, at)) filed.images++
    filed.series.trim(at)
    // O(1), nothing made (`fileImage`); the panel's write as an image is shown is its own cost.
    if (fileImage(filed.lastImages, metrics, at)) filed.onShown?.()
  })
  return filed
}
