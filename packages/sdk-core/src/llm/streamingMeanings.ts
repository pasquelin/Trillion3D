import {
  DEFAULT_STREAMING_BYTE_RATE_LIMIT,
  DEFAULT_STREAMING_MAX_INSTALLS_PER_FRAME,
  DEFAULT_STREAMING_PENDING_PAGE_LIMIT,
  DEFAULT_STREAMING_MAX_REQUESTS,
  DEFAULT_STREAMING_MIN_REQUESTS,
  DEFAULT_STREAMING_RETRY_COUNT,
  DEFAULT_STREAMING_QUALITY_MAX_POOL_PERCENT,
  DEFAULT_STREAMING_QUALITY_MIN_POOL_PERCENT,
  DEFAULT_STREAMING_QUALITY_MIN_SCALE,
  type StreamingField,
} from '../contracts/streamingOptions.ts'

/** The pool's load the quality's marks read. */
const POOL_LOAD =
  'Streaming pool load: the unique pages requested, in percent of the slots the geometry budget pays for (a 128 KiB streaming page each), however few the scene takes'

/** What each setting of the geometry streaming means (`../contracts/streamingOptions.ts`): a
 *  function, its defaults read when the schema is built. */
export const streamingMeanings = (): Readonly<Record<StreamingField, string>> => ({
  streamingPendingPageLimit: `Streaming pages of 128 KiB the streaming keeps started at once, read and not yet installed (default ${DEFAULT_STREAMING_PENDING_PAGE_LIMIT}). Each update starts the new streaming pages the views ask for, highest priority first, while fewer are pending. Any other value is refused.`,
  streamingMaxInstallsPerFrame: `Streaming pages of 128 KiB a frame installs at most, in the order they were started (default ${DEFAULT_STREAMING_MAX_INSTALLS_PER_FRAME}, never more than streamingPendingPageLimit). No time budget bounds them. Any other value is refused.`,
  streamingQualityMinPoolPercent: `${POOL_LOAD}, under which the quality rises again: after 30 updates under it, the screen error scale grows by 1 % an update (default ${DEFAULT_STREAMING_QUALITY_MIN_POOL_PERCENT}). Any other value is refused.`,
  streamingQualityMaxPoolPercent: `${POOL_LOAD}, over which the quality falls: after 2 updates over it, the screen error scale shrinks by 3 % an update (default ${DEFAULT_STREAMING_QUALITY_MAX_POOL_PERCENT}, read no lower than streamingQualityMinPoolPercent). Any other value is refused.`,
  streamingQualityMinScale: `Lowest scale of the screen error the pool pressure falls to (default ${DEFAULT_STREAMING_QUALITY_MIN_SCALE}); 1 never scales: an overcommitted pool then draws the coarser parents of what does not fit. Any other value is refused.`,
  streamingRetryCount: `Times a read of a streaming page that failed by a cause that would fail again (a 404, a 403, a body other than the one announced) is tried again, at once, with no wait unless the server asks one (Retry-After) (default ${DEFAULT_STREAMING_RETRY_COUNT}); after the last, the object the page belongs to is given up: no page of it is asked for again. A negative value tries without end. A cause that may pass is never given up and is not counted: the network down, the page waits at its origin's connectivity gate; a server's refusal that may pass (a timeout, a rate limit, a server error), once the engine's quick tries are spent, waits half a minute, then a minute, at most two minutes; the page is drawn meanwhile by what is resident. An address cut off (CORS, a refusal) is given up at once. It counts the streaming pages and the baked texture levels alike: a level that fails is asked again by the next frame that wants it, as many times, then given up. Any other value is refused.`,
  streamingMinRequests: `Least requests the readout of the camera's cut holds (default ${DEFAULT_STREAMING_MIN_REQUESTS}, from 4096 to 1048576); a request is a leaf the cut keeps and sees, and the readout also bounds the clusters listed drawn. It starts at this size, grows to a quarter over what the cut asks of it and shrinks by 2 % a readback after 30 under half its size, never under this value nor over streamingMaxRequests. Any other value is refused.`,
  streamingMaxRequests: `Most requests the readout of the camera's cut holds (default ${DEFAULT_STREAMING_MAX_REQUESTS}, from 4096 to 1048576), read no lower than streamingMinRequests: a cut past it is read by its head. Any other value is refused.`,
  streamingByteRateLimit: `Simulated bandwidth of the geometry streaming, in megabytes a second (default ${DEFAULT_STREAMING_BYTE_RATE_LIMIT}, none; any negative value is none): the pages whose bytes are in, in the order they were started, take them, before their install, at that rate: each frame gives each page, a share of its own, the bytes the time since the frame before allows, and the page that has bytes left makes the pages behind it wait; a root page is never slowed. 0 installs no streaming page. To try a slow link. Any other value is refused.`,
})
