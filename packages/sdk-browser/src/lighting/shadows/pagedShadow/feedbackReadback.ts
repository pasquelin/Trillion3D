/** THE GPU → CPU PATH OF THE SHADOW MAPS' STATUS FEEDBACK (`cacheManager.ts`, `readPoolFeedback`). */
import { createReadbackRing, type ReadbackRing } from '../../../gpu/core/readbackRing.ts'
import {
  FEEDBACK_MESSAGE_BYTES,
  PAGED_SHADOW_COUNTERS,
  PAGED_SHADOW_FEEDBACK_POOL,
  PAGED_SHADOW_OVERFLOW_PAGE_POOL,
  PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
} from './constants.ts'
import { noteCastersFound, type PagedShadowCasterPeak } from '../casters/casterRoom.ts'
import type {
  PagedShadowCacheManager,
  PagedShadowOverflowLog,
} from '../../../modules/shadows/engine.ts'
import type { PagedShadowViewSettles } from '../../../frame/backend/state/pagedShadowSettle.ts'

/** Bytes of one readback: the 3-word message, then the overflow flags word of the frame and the
 *  casters it found (`PAGED_SHADOW_CASTERS_FOUND`, the word after the flags in the stats). */
const READBACK_BYTES = FEEDBACK_MESSAGE_BYTES + 8
/** The words of the message: the pressure bias is the last, the flags word follows it, then the
 *  casters found. */
const PRESSURE_WORD = FEEDBACK_MESSAGE_BYTES / 4 - 1
const FLAGS_WORD = FEEDBACK_MESSAGE_BYTES / 4
const FOUND_WORD = FLAGS_WORD + 1

/** Bytes the readback holds at most: `maxInFlight` copies of the message, the flags word and the
 *  casters found. */
export const pagedShadowFeedbackReadbackBytes = (maxInFlight = 3) => maxInFlight * READBACK_BYTES

/** @internal A readback `mapped` of a frame of `view` (`WebgpuView.id`) landed at `now`: the pool's
 *  free pages, that view's plan's asks, move the resolution bias
 *  (`PagedShadowCacheManager.readPoolFeedback`), a cause of every view's settle (`settles`) where it is not
 *  the bias that view's last plan used (`notePagedShadowBias`): the bias is every view's. The casters
 *  the frame found raise the mark the casters' room follows (`casters`, `noteCastersFound`); the
 *  overflow log takes the frame's flags, the casters' list's only where the room cannot grow to hold
 *  what was found — a room that grows to it is no overflow, as the cut's own lists' growth is none. */
export function landPoolFeedback(
  mapped: ArrayBuffer,
  now: number,
  cache: PagedShadowCacheManager,
  overflow: PagedShadowOverflowLog,
  settles: PagedShadowViewSettles,
  view = '',
  casters?: PagedShadowCasterPeak,
) {
  const words = new Uint32Array(mapped)
  let pagesShort = 0
  if (words[0] === (PAGED_SHADOW_FEEDBACK_POOL as number)) {
    const freePages = words[1] | 0
    const lastBias = new Float32Array(mapped, PRESSURE_WORD * 4, 1)[0]
    settles.noteBias(cache.readPoolFeedback(freePages, lastBias, view))
    // The pool is short of the pages asked when its free count goes negative.
    pagesShort = Math.max(0, -freePages)
    if (pagesShort === 0) overflow.poolServed()
  }
  const held = casters ? noteCastersFound(casters, words[FOUND_WORD] ?? 0) : false
  const flags = held
    ? words[FLAGS_WORD] & ~PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES
    : words[FLAGS_WORD]
  overflow.note(flags | (pagesShort > 0 ? PAGED_SHADOW_OVERFLOW_PAGE_POOL : 0), now, pagesShort)
}

/**
 * The GPU → CPU path of the status feedback message (the status feedback kernel): copies the 3-word
 * message of the `feedback` buffer ([message id, free pages, pressure bias bits]) and the overflow flags
 * and casters found words of the `stats` buffer into a mappable buffer and, when it maps, feeds
 * `PagedShadowCacheManager.readPoolFeedback`, the maps' settle, the casters' room (`casters`) and the
 * overflow log (`landPoolFeedback`). The words ride the message's copy, so they are read back whatever
 * the counters say, with no ring of their own. Each copy is tagged with the view whose frame it
 * measures. A few frames in flight, never stalls.
 */
export class PagedShadowFeedbackReadback {
  private readonly ring: ReadbackRing<string>

  constructor(
    device: GPUDevice,
    cache: PagedShadowCacheManager,
    overflow: PagedShadowOverflowLog,
    settles: PagedShadowViewSettles,
    casters?: PagedShadowCasterPeak,
    maxInFlight = 3,
  ) {
    this.ring = createReadbackRing<string>(
      device,
      { label: 'pagedShadow.feedbackReadback', bytes: READBACK_BYTES, count: maxInFlight },
      (mapped, _staging, view) =>
        landPoolFeedback(mapped, performance.now(), cache, overflow, settles, view, casters),
    )
  }

  /** Records the copy of the `feedback` message and the flags and casters found words of `stats` of a frame of `view`
   *  (`WebgpuView.id`); returns false when every staging buffer is still in flight (skipped). */
  encode(encoder: GPUCommandEncoder, feedback: GPUBuffer, stats: GPUBuffer, view: string) {
    const staging = this.ring.take(view)
    if (!staging) return false
    encoder.copyBufferToBuffer(feedback, 0, staging, 0, FEEDBACK_MESSAGE_BYTES)
    encoder.copyBufferToBuffer(stats, PAGED_SHADOW_COUNTERS * 4, staging, FEEDBACK_MESSAGE_BYTES, 8)
    return true
  }

  /** Call after `queue.submit` of the encoder given to `encode`. */
  afterSubmit() {
    this.ring.submitted()
  }

  destroy() {
    this.ring.destroy()
  }
}
