import {
  ANY_NUMBER as ANY,
  countSetting as count,
  INT32_RANGE,
  integerSetting as integer,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
  type SettingRange,
} from './settingRules.ts'

/**
 * The run-time settings of the geometry streaming
 * (`packages/sdk-browser/src/geometry/residency/queue.ts`), by STREAMING PAGE — the 128 KiB page the
 * compiler packs a mesh's clusters in, read, installed and given up whole —: how many it keeps
 * started at once, how many a frame installs, how the streaming pool's load scales the cut's
 * screen error (`packages/sdk-browser/src/geometry/residency/poolPressure.ts`), how many times a
 * failed read is tried again before its object is given up, how many requests the readout of
 * the camera's cut holds, and the bandwidth the reads are simulated to have. Run-time settings, as
 * `./settingRules.ts` says, read again at each update of the streaming.
 */

/** The pending pages' default, 128: the reference's own. */
export const DEFAULT_STREAMING_MAX_PENDING_PAGES = 128
/** The installs' default, 128: the reference's own. */
export const DEFAULT_STREAMING_MAX_INSTALLS_PER_FRAME = 128
/** The low mark's default, 70 %: the reference's own. */
export const DEFAULT_STREAMING_QUALITY_MIN_POOL_PERCENT = 70
/** The high mark's default, 85 %: the reference's own. */
export const DEFAULT_STREAMING_QUALITY_MAX_POOL_PERCENT = 85
/** The lowest scale's default, 0.3: the reference's own. */
export const DEFAULT_STREAMING_QUALITY_MIN_SCALE = 0.3
/** The tries again of a failed read of a streaming page, 3 by default: the reference's own. */
export const DEFAULT_STREAMING_NUM_RETRIES = 3
/** The least requests the readout holds, 65 536 by default: the reference's own. */
export const DEFAULT_STREAMING_MIN_REQUESTS = 65_536
/** The most requests the readout holds, 1 048 576 by default: the reference's own. */
export const DEFAULT_STREAMING_MAX_REQUESTS = 1_048_576
/** The simulated bandwidth's default, −1: none — a negative limit is no limit; the reference's own. */
export const DEFAULT_STREAMING_BANDWIDTH_LIMIT = -1

/** How many times a failed read of a streaming page is tried again: a whole number a 32-bit
 *  counter holds; negative tries without end. A texture level is not counted: it is asked again,
 *  whatever the failure, by each frame that wants it. */
const NUM_RETRIES: SettingRange = INT32_RANGE
/** The requests the readout holds, from 4 096 to 1 048 576: the reference's own limits. */
const REQUESTS_RANGE: SettingRange = [4096, 1_048_576]

/** The streaming's settings by field, in the order the streaming reads them: the 128 KiB streaming
 *  pages kept started at once — each update starts the new ones the views ask for while fewer are
 *  pending —, those a frame installs at most — never more than may be pending —, the pool's load
 *  in percent of the slots its budget pays for under which the quality rises again and over which
 *  it falls — read no lower than the low mark —, the lowest scale of the screen error the pool's
 *  load falls to, the
 *  tries again of a failed read — after the last, its object is given up, no page of it asked for
 *  again; negative, never —, and the least and the most requests the camera cut's readout holds —
 *  a request is a leaf the cut keeps: it starts at the least, grows to a quarter over what the cut
 *  asks of it and gives a fiftieth back each readback after thirty under half
 *  (`packages/sdk-browser/src/geometry/dag/lists/requestSize.ts`), read no higher than the most —,
 *  and the bandwidth limit, in megabytes a second — a streaming page whose bytes are in takes them,
 *  before its install, at that rate: each frame gives it what the time since the frame before
 *  allows, and the pages behind it wait —, negative for none. */
export const STREAMING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Streaming pages of 128 KiB the streaming keeps started at once, read and not yet installed
     *  (default 128). Takes a whole number of at least 1. @defaultValue 128 */
    streamingMaxPendingPages: count(
      'streamingMaxPendingPages',
      DEFAULT_STREAMING_MAX_PENDING_PAGES,
      1,
    ),
    /** Streaming pages of 128 KiB a frame installs at most, in the order they were started (default
     *  128, never more than streamingMaxPendingPages). Takes a whole number of at least 1.
     *  @defaultValue 128 */
    streamingMaxInstallsPerFrame: count(
      'streamingMaxInstallsPerFrame',
      DEFAULT_STREAMING_MAX_INSTALLS_PER_FRAME,
      1,
    ),
    /** Streaming pool load: the unique pages requested, in percent of the slots the geometry budget
     *  pays for (a 128 KiB streaming page each), however few the scene takes, under which the
     *  quality rises again: after 30 updates under it, the screen error scale grows by 1 % an
     *  update (default 70). Takes a number from 10 to 100. @defaultValue 70 */
    streamingQualityMinPoolPercent: number(
      'streamingQualityMinPoolPercent',
      DEFAULT_STREAMING_QUALITY_MIN_POOL_PERCENT,
      [10, 100],
    ),
    /** Streaming pool load: the unique pages requested, in percent of the slots the geometry budget
     *  pays for (a 128 KiB streaming page each), however few the scene takes, over which the
     *  quality falls: after 2 updates over it, the screen error scale shrinks by 3 % an update
     *  (default 85, read no lower than streamingQualityMinPoolPercent). Takes a number from 10 to
     *  100. @defaultValue 85 */
    streamingQualityMaxPoolPercent: number(
      'streamingQualityMaxPoolPercent',
      DEFAULT_STREAMING_QUALITY_MAX_POOL_PERCENT,
      [10, 100],
    ),
    /** Lowest scale of the screen error the pool pressure falls to (default 0.3); 1 never scales:
     *  an overcommitted pool then draws the coarser parents of what does not fit. Takes a number
     *  from 0.1 to 1. @defaultValue 0.3 */
    streamingQualityMinScale: number(
      'streamingQualityMinScale',
      DEFAULT_STREAMING_QUALITY_MIN_SCALE,
      [0.1, 1],
    ),
    /** Times a failed read of a streaming page is tried again, whatever the failure, at once, with
     *  no wait unless the server asks one (Retry-After) (default 3); after the last, the object the
     *  page belongs to is given up: no page of it is asked for again. Takes a whole number from
     *  -2147483648 to 2147483647. @defaultValue 3 */
    streamingNumRetries: integer('streamingNumRetries', DEFAULT_STREAMING_NUM_RETRIES, NUM_RETRIES),
    /** Least requests the readout of the camera's cut holds (default 65536, from 4096 to 1048576);
     *  a request is a leaf the cut keeps and sees, and the readout also bounds the clusters listed
     *  drawn. Takes a whole number from 4096 to 1048576. @defaultValue 65536 */
    streamingMinRequests: integer(
      'streamingMinRequests',
      DEFAULT_STREAMING_MIN_REQUESTS,
      REQUESTS_RANGE,
    ),
    /** Most requests the readout of the camera's cut holds (default 1048576, from 4096 to 1048576),
     *  read no lower than streamingMinRequests: a cut past it is read by its head. Takes a whole
     *  number from 4096 to 1048576. @defaultValue 1048576 */
    streamingMaxRequests: integer(
      'streamingMaxRequests',
      DEFAULT_STREAMING_MAX_REQUESTS,
      REQUESTS_RANGE,
    ),
    /** Simulated bandwidth of the geometry streaming, in megabytes a second (default -1, none; any
     *  negative value is none): the pages whose bytes are in, in the order they were started, take
     *  them, before their install, at that rate: each frame gives each page, a share of its own,
     *  the bytes the time since the frame before allows, and the page that has bytes left makes the
     *  pages behind it wait; a root page is never slowed. @defaultValue -1 */
    streamingBandwidthLimit: number(
      'streamingBandwidthLimit',
      DEFAULT_STREAMING_BANDWIDTH_LIMIT,
      ANY,
    ),
  }))()
/** The field of one streaming setting. */
export type StreamingField = keyof typeof STREAMING_RULES
/** The streaming settings as a host writes them: each its value, or nothing for its default. */
export type StreamingOptions = SettingOptions<typeof STREAMING_RULES>
