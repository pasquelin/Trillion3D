import type { TextureFrameMetrics } from '../texture/metricsContracts.ts'
import type { ShadowFrameMetrics } from './shadowMetrics.ts'
import type { GpuMemoryFrameMetrics } from './gpuMemory.ts'
/** One timed GPU pass. `gpuMs` is null when the device returned no usable pair of timestamps. */
export interface GpuPassTiming {
  /** The pass's name. */ name: string
  /** GPU time of the pass. */ gpuMs: number | null
  /** Its time less what a pass begun earlier covered (WebGPU). */ ownMs?: number
  /** Why it went unmeasured; `unwritten-timestamps`: an empty pass the driver skipped, which wrote none;
   *  `invalid-timestamps`: a pair with a timestamp missing or the end before the beginning. */
  reason?: string
}
/**
 * GPU durations of one image, pass by pass, as the device reported them. `totalMs` sums the listed
 * passes and nothing else: never added to a `cpu*` field, null once a pass is unmeasured. `frame` names the image described, behind the current one: readback never blocks one.
 */
export interface GpuPassTimings {
  /** The image described. */ frame: number
  /** Sum of the passes. */ totalMs: number | null
  /** Each pass. */ passes: GpuPassTiming[]
  /** Why timing failed. */ error?: string
}
/**
 * GPU duration of one image: the time its per-submission spans cover, each span being the earliest
 * pass beginning to the latest pass end of one command buffer, from the device's own timestamps. A
 * submission is one contiguous GPU execution, so passes the device runs concurrently are inside its
 * span once, and two submissions it overlaps are covered once — unlike `gpuPassMs.totalMs`, a sum of
 * passes, which counts an overlap twice. The host time between two submissions of the same image is
 * NOT in here; `gpuHostGapMs` carries it alone. Only the passes with a valid timestamp pair make the
 * spans: a pass the driver skipped wrote none (`unwritten-timestamps`) and one whose pair cannot be
 * read (`invalid-timestamps`) has none, and neither voids the passes that ran; the second may lie
 * outside the spans, which are then a lower bound (`gpuPassMs.passes` names it). Null when no pass of the image has a valid pair, or when no timestamp query exists.
 */
export type GpuFrameMs = number | null

/** The patches the displaced surfaces' tessellation lost (`FrameMetrics.tessellationLoss`), since the device opened, as the samples that came back counted them. */
export interface TessellationLoss {
  /** Patches the splitting queue had no room for (`tessellationMaxCandidatePatches`). */
  queue: number
  /** Patches a visible list had no room for (`tessellationMaxVisiblePatches`). */
  visible: number
  /** Shadow-map windows past the room of the shadow chain, whose patches are not drawn. */
  windows: number
  /** Patches the occlusion test hid that the buffer keeping them for the post pass had no room for: not drawn by the post pass. */
  occluded: number
}

/** What the GPU timer counts of the images it was asked to measure (`FrameMetrics.gpuTimer`), since the device opened. */
export interface GpuTimerStats {
  /** Whether the device times at all. */ supported: boolean
  /** Why it does not (`timestamp-query-unavailable`, `disposed`), null while it does. */
  reason: string | null
  /** Images between two measures (1 measures every image; a neighbour of a measured image is read
   *  beside it); `Infinity` while nothing reads the GPU's time and the render scale is fixed: the
   *  timer is closed, and no image is measured. */
  sampleEveryFrames: number
  /** Images opened for a measure; those whose readback came back; those given up unread. */
  sampledFrames: number
  /** Images whose readback ended, with a sample or a failure, over every measure. */
  completedSamples: number
  /** Images that outgrew the timer and were not read at all, over every measure. */
  droppedSamples: number
  /** Pairs of timestamps that could not be read, and pairs no pass wrote (a pass the driver skipped), over every measure. */
  invalidSamples: number
  /** Pairs of timestamps no pass wrote (a pass the driver skipped), over every measure. */
  unwrittenPairs: number
  /** Images not measured, by cause: the device has no timer, the cadence, a readback still in flight, the timer disposed, an image with more
   *  passes than the timer can hold timestamps for. */
  skippedFrames: {
    unsupported: number
    interval: number
    busy: number
    disposed: number
    /** Frames held on an answer still in flight (a pipeline compiling, a target not granted): nothing was drawn. */
    answering: number
    overflow: number
  }
  /** Readbacks submitted and not yet read, and the timestamps the timer holds. */
  pending: number
  /** Readbacks in flight at most. */
  maxPending: number
  /** The timestamps the timer holds, or the room it will be made with before its first measure;
   *  0 with no timer. */
  queryCount: number
}
/** What became of an image (`FrameMetrics.frameVerdict`): `drawn`, drawn at the frame's pose and
 *  submitted; `still`, held, the previous image to the bit; `heldOnAnswer`, held on an answer the
 *  device still owes (a compile, a buffer); `targetsAwaited`, held on targets the device has not
 *  granted; `swapped`, drawn into targets made aside and swapped in; `noiseFinal`, the last image of
 *  a view's establishment, drawn at the noise's canonical phase before the view holds; `withheld`,
 *  drawn and not shown, before the view has loaded or while a load blocks on slow streaming;
 *  `notDrawn`, asked and not drawn — its cut did not run, its targets were missing, its encode
 *  failed (`NOT_DRAWN_REASONS`) —: the view keeps the image before, and the next frame asks again;
 *  `drawnOwed`, drawn at the frame's pose for a slot the frame pace puts it on the canvas at, a
 *  refresh or more later: not on the canvas yet, the frame of its present tells it shown
 *  (`FrameMetrics.owedShown`). A verdict that says drawn is only ever written once the image was
 *  submitted. */
export const FRAME_VERDICTS = [
  'drawn',
  'still',
  'heldOnAnswer',
  'targetsAwaited',
  'swapped',
  'noiseFinal',
  'withheld',
  'notDrawn',
  'drawnOwed',
] as const
/** One of `FRAME_VERDICTS`. */
export type FrameVerdict = (typeof FRAME_VERDICTS)[number]
/** The verdicts of a frame that drew no image: its view held the one before. */
export const HELD_FRAME_VERDICTS: ReadonlySet<FrameVerdict> = new Set([
  'still',
  'heldOnAnswer',
  'targetsAwaited',
  'notDrawn',
])
/** Why a frame the hold asked drew no image (`notDrawn`, `WhyImage.notDrawn`): `tablesHeld`, its
 *  cut did not run — the cut's tables released or lost —; `targets`, a target it draws into
 *  was missing; `encodeFailed`, its cut or its draws threw; `coverPending`, the root cover was not
 *  resident yet; `unsubmitted`, its encode ended with nothing submitted; `owedDropped`, drawn for its
 *  slot (`drawnOwed`) and never put on the canvas — its held submit dropped, or a newer image put
 *  on before it. */
export const NOT_DRAWN_REASONS = [
  'tablesHeld',
  'targets',
  'encodeFailed',
  'coverPending',
  'unsubmitted',
  'owedDropped',
] as const
/** One of `NOT_DRAWN_REASONS`. */
export type NotDrawnReason = (typeof NOT_DRAWN_REASONS)[number]
/** The verdicts of a frame that put a new image on the canvas: drawn, and shown. A `withheld`
 *  image is drawn and not shown; a `drawnOwed` one is shown at a later frame (`owedShown`); a held
 *  verdict drew none. */
export const SHOWN_FRAME_VERDICTS: ReadonlySet<FrameVerdict> = new Set([
  'drawn',
  'swapped',
  'noiseFinal',
])
/** The verdicts of a frame whose image, drawn at its pose, the canvas holds or will at its slot: put on it with the frame
 *  (`SHOWN_FRAME_VERDICTS`), or drawn for a slot the frame pace puts it on at (`drawnOwed`), which a capture sends
 *  before it reads. Written out rather than spread, so a bundle that never reads it drops it. */
export const CANVAS_FRAME_VERDICTS: ReadonlySet<FrameVerdict> = new Set([
  'drawn',
  'swapped',
  'noiseFinal',
  'drawnOwed',
])
/** The verdicts of a frame held empty: it drew nothing, held on an answer the device owes. */
export const HELD_EMPTY_VERDICTS: ReadonlySet<FrameVerdict> = new Set([
  'heldOnAnswer',
  'targetsAwaited',
])
/** The answers the device may owe a frame, by which a frame is held empty (`heldOnAnswer`,
 *  `targetsAwaited`): its refusal first, then each answer in flight; last, the targets' size the
 *  device refused, which holds an answered frame until it is asked again. */
export const DEVICE_ANSWERS = [
  'device refusal',
  'targets in flight',
  'lit program',
  'sorted translucency buffers',
  'translucent object shadow table',
  'pipelines',
  'targets refused',
] as const
/** One of `DEVICE_ANSWERS`. */
export type DeviceAnswer = (typeof DEVICE_ANSWERS)[number]
/** What one frame cost and held: times, triangles, pages, memory. The world's own, rewritten in
 *  place each frame, its views' too (`views`): a reader that keeps one copies it (`jsonCopy`). */
export interface FrameMetrics
  extends ShadowFrameMetrics, TextureFrameMetrics, GpuMemoryFrameMetrics {
  /** Time between two frames, ms: from the rAF timestamp of the frame drawn before this one to its
   *  own, frames held for the readbacks spanned, so a whole number of `displayRefreshMs` on a
   *  display that keeps its grid. Null before two frames. */
  rafIntervalMs: number | null
  /** The display's refresh interval, ms, as the engine measured it on its frames' rAF timestamps
   *  (the frame time budget's clock); null until it found one. */
  displayRefreshMs?: number | null
  /** The whole display refreshes the loop begins its frames apart, as its frame pace holds them —
   *  the page's frame cap's at least: 1 draws at every refresh, 3 at every third (40 images a
   *  second at 120 Hz), every interval the same. Null until the refresh is measured. */
  cadenceTicks?: number | null
  /** The display refreshes the main images missed since the session began: an image still on the
   *  device at the refresh it was due at is shown a refresh later, and the images after it with it
   *  — one longer interval the eye sees: while the frame pace's schedule holds its images, its
   *  rate is the stutter a page shows. Not where the pace already gives its images the most time
   *  it may and the image after such a miss misses too: the schedule then holds none of the
   *  device's images, which count nothing here, shown as their work ends and begun at the device's
   *  own rate, slower than `cadenceTicks` says — a page whose images all come late may read none
   *  missed. */
  missedRefreshes?: number | null
  /** Width in pixels the image was drawn at, before temporal antialiasing or the resample rebuilt
   *  it to the display: the display's own at a render scale of 1. Null before an image. */
  renderWidth?: number | null
  /** Height in pixels the image was drawn at, beside `renderWidth`. */
  renderHeight?: number | null
  /** Main-thread time of the engine's render of the frame, ms: from its start — the pose, the
   *  streaming's arrivals — to its metrics filled, the draw and its submit between. Not the
   *  world's step before it (the controls, the clips, the physics, the `beforeFrame` hooks), nor
   *  the frame hooks after it, nor the page's other work: no frame's interval, which the rAF
   *  timestamps give (`rafIntervalMs`). */
  cpuFrameMs: number
  /** CPU time to send the work. */ cpuSubmitMs: number | null
  /** Draw calls of this frame, as the engine counted them. `null` when it has not counted
   *  them: a zero would read as a frame with no draw. */
  drawCalls: number | null
  /** Clusters drawn. */ clusters: number | null
  /** Triangles the cut selected: past its frustum, its detail levels and both its occlusion passes
   *  (`drawnTriangles`). */
  selectedTriangles: number | null
  /** Pages held in memory. */ residentPages: number | null
  /** Submitted triangles: on the WebGPU-by-pages path, the cut's drawn list (`selectedTriangles`),
   *  after both its occlusion passes, hence exact and of this frame. */
  submittedTriangles?: number | null
  /** All submitted triangles, including transparent passes. Null while the image is pending. */
  totalSubmittedTriangles?: number | null
  /** Clusters that left the drawn cut this session. A moving camera detaches clusters every frame;
   *  this is not a cache pressure signal. Null while the engine does not count it. */
  pagesDetached?: number | null
  /** Pages actually evicted from the cache that feeds the drawn geometry: the backend's own GPU page
   *  cache when it owns one, the host page streamer otherwise. This is the cache pressure signal. */
  cacheEvictions?: number | null
  /** Bytes of geometry memory. */ geometryAllocationBytes: number | null
  /** Vertex bytes of dynamic geometry uploaded in place this frame, within the world's
   *  per-frame budget (`DYNAMIC_UPLOAD_BUDGET_BYTES`). Absent where no world draws. */
  dynamicUploadBytes?: number
  /** Bytes of GPU memory. */ vramBytes: number | null
  /** Pages loaded so far. */ pageLoads: number
  /** Page bytes read so far. */ pageBytesRead: number
  /** Bytes of the world HLOD's records the session's actors stand for: its cells, bundles, clusters,
   *  groups and culling nodes as the cache writes them, never their geometry nor the memory the actors
   *  take, for the file is let go once they are made; 0 for a scene without one. */
  worldGraphBytes?: number | null
  /** Bytes of those records read before the first image: a cell's read later, as it comes near,
   *  never adds to them. */
  worldGraphReadBytes?: number | null
  /** Pages asked for. */ pagesRequested?: number | null
  /** Pages on their way. */ pagesLoading?: number | null
  /** The requests the geometry streaming's last update walked for priorities: those whose closure
   *  reaches a streaming page neither started nor resident, 0 on a converged view. Null without a
   *  GPU cut. */
  residencyRequestsWalked?: number | null
  /** The streaming pages the geometry streaming's last update walked: those it kept requested,
   *  walked again when one started or stopped holding a request, and those its priorities noted,
   *  on an update that can start a missing one. Null without a GPU cut. */
  residencyUnitsWalked?: number | null
  /** Page reads served from cache. */ cacheHits?: number | null
  /** Page reads that missed the cache. */ cacheMisses?: number | null
  /**
   * What the cut discarded without keeping. On the GPU DAG cut, which walks the
   * culling hierarchy level by level, these are the nodes discarded by the descent — outside the
   * frustum, or whose replacement error ceiling already falls under the threshold — plus the
   * candidate pages that a per-page test then discards. A discarded node counts as one, whatever the
   * number of pages of its subtree: those pages are never visited, hence never counted.
   */
  frustumRejected?: number | null
  /**
   * What the GPU cut's two-pass occlusion held, every frame: the cells, nodes and clusters past its
   * frustum and its detail levels that the previous image's depth pyramid hid in its main pass,
   * held for its post pass. Null without a GPU cut.
   */
  occluded?: number | null
  /** Of those held (`occluded`), the ones the post pass's pyramid — rebuilt from what the main pass
   *  drew — hid again: neither drawn nor streamed this frame. Null without a GPU cut. */
  postHidden?: number | null
  /** Detail level of the cut. */ lodLevel?: number | null
  /**
   * WebGPU transparent counters. `transparentDrawCalls` counts every draw, both halves of a two-pass
   * material included; `transparentSubmittedTriangles` counts the triangles of the transparent cut
   * once each, whatever the number of passes that rasterise them — the per-pass multiplication is
   * the GPU's own, since the instance counts are written by the compaction and never read back.
   * `transparentMeshes` counts the see-through meshes the pass draws, none a material moved out of
   * the blend pass left behind. Null when unavailable.
   */
  transparentMeshes?: number | null
  /** See-through clusters outside the view. */ transparentFrustumRejected?: number | null
  /** See-through draw calls. */ transparentDrawCalls?: number | null
  /** See-through triangles sent. */ transparentSubmittedTriangles?: number | null
  /** The coarse cover the first frame draws is resident whole; null until it is known. */
  coverageReady?: boolean | null
  /** Requested detail needs more pages than the GPU page budget holds: the rest draws coarser. */
  coverageBudgetLimited?: boolean | null
  /**
   * True when the frame was held: neither the scene, nor the view, nor the resources moved, no
   * asynchronous work was pending, and no CPU stage ran. The displayed
   * pixels are those of the original frame, bit-exact.
   *
   * What the held frame DID is published as-is, never copied from the last complete render:
   * `drawCalls`, `submittedTriangles` and `totalSubmittedTriangles` count only
   * present, and per-stage CPU and GPU durations are zero when the stage did not
   * run, `null` when nothing timed it.
   *
   * What the held frame SHOWS remains described by the cut it redisplays: `clusters`,
   * `selectedTriangles`, `frustumRejected`, `occluded`, `postHidden`, `lodLevel` and
   * `residentPages` are those of the original frame, since it is the same cut.
   * Absent from an engine that does not hold its frames.
   */
  frameHeld?: boolean | null
  /** Whether a view beside the main one is still awaited for its light: a view of `world.addView` that moved,
   *  whatever its `maxFrameRate`. The main view's image may be held meanwhile (`frameHeld`), and is drawn once
   *  more if that light changes it. Absent from an engine that does not hold its frames. */
  besideAwaited?: boolean | null
  /** What became of the main view's image (`FrameVerdict`). Absent from an engine that does not
   *  hold its frames. */
  frameVerdict?: FrameVerdict | null
  /** The main image's number in its session at the frame's entry: the number `gpuPassMs.frame`
   *  and `world.diagnostic.time` name its image by. An image drawn or held still moves it on, and
   *  so does a frame asked and not drawn (`notDrawn`), whose work it names; a frame held on an
   *  answer (`heldOnAnswer`, `targetsAwaited`) does not, and bears the number of the image to
   *  come. Absent from an engine that does not number its images. */
  frame?: number | null
  /** The same image's number in its world, which no session restarts: images drawn or held still
   *  since the world was made (`ImageClock`; a session drawn for no world counts its own) — a frame
   *  asked and not drawn (`notDrawn`) is none, and bears the number of the image to come. Absent
   *  from an engine that does not number its images. */
  image?: number | null
  /** That image's time since its world started, whole ms, at the display frame it belongs to:
   *  with `image`, the stamp every record of the image carries (its row of the frame's time, its
   *  why), which the instruments' panel shows (`#image · mm:ss.mmm`). Absent with `image`. */
  imageAtMs?: number | null
  /** The last main image put on the canvas: ms from its world's step — the frame's `beforeFrame`
   *  hooks — to the moment it was put there, at its slot a few display frames on where the frame
   *  pace spaces the images, with its own frame's submit otherwise. The browser shows it at the
   *  display's next refresh once the device ran its work. `null` before one, or where its step is
   *  not known (an image drawn outside the loop's frames). Absent from an engine that does not
   *  time it. */
  stepToCanvasMs?: number | null
  /** The last main image the device answered for: ms from its world's step to that answer, which
   *  the page hears some time after the device's work ends — a bound above it. `null` before one. */
  stepToDoneMs?: number | null
  /** The main image drawn for its slot (`drawnOwed`) that went on the canvas since the frame
   *  published before — at this frame's refresh, or at refreshes left out since —: its number in
   *  its world (`image`, the number its own frame published), the image a read of the canvas now
   *  finds; `null` for none. Told once, by the first frame drawn after its present. An image
   *  dropped before its slot is never told (`owedDropped`). Absent from an engine that does not
   *  pace its images. */
  owedShown?: number | null
  /** The verdict that image went on the canvas with — the one its frame was asked with (`drawn`,
   *  `noiseFinal`, `swapped`), which its frame published as `drawnOwed` —: the final image of a
   *  view's establishment passes here on a paced loop, `noiseFinal` told whatever image went on
   *  after it before this frame. `null` with `owedShown`. */
  owedShownVerdict?: FrameVerdict | null
  /** How many images drawn for their slot went on the canvas since the frame published before —
   *  `owedShown` the newest —: two where a refresh no frame was drawn at put one on before this
   *  frame's put the next. `null` with `owedShown`. */
  owedShownCount?: number | null
  /** Why the main view's image was drawn, the one name the hold decided by, `null` when it was
   *  held: the term that draws a quiet view every image (`clouds`, `taaConverging`,
   *  `frameDifference`, …), else `view` when the camera moved since the view's last image drawn
   *  (its pose, projection or viewport, or a cut the page asked of it, never one the engine asks
   *  itself) and nothing is unsettled but the work its
   *  move owes itself (`cutMoving`, `metricsPending`, `cutPending`, `residencyBusy`, named after
   *  it), else the first work still unsettled (`texturesPending`, `noisePhase`, …), else the view's
   *  `firstImage`, the first revision that moved since the kept image (`scene`, `view` — a view
   *  setting such as the depth range or the quality threshold alone, a held image the engine broke
   *  itself (a mirror drawn, targets made, a sky face waiting, the simple lights, the view placed,
   *  its own cut), or a camera's move its last image already drew —, `resources`), `confirming` (the image after a change, which proves it settled) or
   *  `unstable` (the last two images differed in their work), else `noiseClock` (the noise's clock
   *  changed); `swapped` a quiet image drawn into targets swapped in, `forced` an image a
   *  measurement draws whatever the hold says. The whole story, every reason and every cause, is
   *  `world.diagnostic.why`. */
  drawnBecause?: string | null
  /** The main view's images held empty since its session opened (`heldOnAnswer`,
   *  `targetsAwaited`): frames that drew nothing, the image before them left on screen. Absent
   *  from an engine that does not hold its frames. */
  imagesHeldEmpty?: number | null
  /** The same images by the answer each was held on (`DEVICE_ANSWERS`), an answer that held none
   *  left out: a new object each time a held image counts, the same one meanwhile. */
  heldEmptyByAnswer?: Readonly<Partial<Record<DeviceAnswer, number>>> | null
  /** The answer the main view's image is held empty on now, `null` when it is drawn or held
   *  still. */
  heldOn?: DeviceAnswer | null
  /** The compiles the session's device was asked since the first image was shown, each counted
   *  once as it joined the device's compile ledger, a wait a frame may be held on: a group of
   *  programs asked together counts one (the blend modes' programs at a reach change), a compile
   *  the ledger does not follow none; 0 before the first image. */
  programsAskedLate?: number | null
  /** The label of the last of them, `null` while none was asked. */
  lastProgramAskedLate?: string | null
  /** The images of the session's views submitted in parts since it opened: an image that fills — its
   *  world field composited whole, its shadow maps drawn into a cache that holds no frame
   *  of its view's (each view's first, a mirror's and a second pane's too) — is cut at its fills, so
   *  that no command buffer holds the GPU past the system's watchdog, each part a submit of its own.
   *  A world that has composited its field and drawn its shadows once in each of its views cuts none
   *  until its field is composited whole again or its shadows' cache begins again, wholly or for one
   *  view (each image whose shadow raster waits on its tessellation's programs; a view's sun maps
   *  drawn anew once other views' images left them unasked, a cube capture's faces the main
   *  view's) — every image that composites a clipmap under a debug setting that composites it whole
   *  at each turn
   *  (`worldFieldPartialUpdates` off, `worldFieldForceFullUpdate`,
   *  `worldFieldForceRecacheOnStreaming`). */
  imagesCut?: number | null
  /** The parts the queue took of those images, each a submit: `imageCutParts - imagesCut` is the
   *  submits the cuts added. */
  imageCutParts?: number | null
  /** Sticky loading error; failed URLs require an explorer reload after three attempts. */
  streamingError?: string | null
  /** Latest GPU pass sample of this backend. The device times an image only for a reader — the
   *  automatic render scale, `world.diagnostic.time`, the stage profile, a listened channel, a
   *  trace, debug mode —: with none at a fixed render scale, every `gpu*` field here stays null.
   *  Null too when the device exposes no timestamp queries. */
  gpuPassMs?: GpuPassTimings | null
  /** Deformation compute duration for the frame named by gpuPassMs; null until timed or unsupported. */
  gpuDeformationMs?: number | null
  /** GPU duration of the image `gpuPassMs.frame` describes, never added to a `cpu*` field. Sampled
   *  every few images while a reader asks (`gpuPassMs`), so a number may be a few images old. Null
   *  before the first sample, with no reader, from a held image until the next device sample, and
   *  without `timestamp-query`. */
  gpuFrameMs?: GpuFrameMs
  /** CPU time the same image spent between two of its own submissions, and zero when it submits once.
   *  It is host time, not GPU time, which is why `gpuFrameMs` excludes it. Null when unmeasured. */
  gpuHostGapMs?: number | null
  /** Device idle before the last sampled image, ms, at most: from the last timestamp of the image
   *  before it to its own first, the gap `gpuHostGapMs` cannot hold (an image that submits once
   *  carries none of it), less the work the session timed in it — the views drawn beside the main
   *  one, and, while the frame's time is read, the work it submits outside its images. Work nobody
   *  timed counts in it (another session on the device, the queue's writes and copies, a round not
   *  sampled): an upper bound. Null when the image before it, or this one, was not timed whole (a
   *  pass left untimed, or one whose timestamps could not be read; a pass the driver skipped does
   *  not count), past a pause, and without `timestamp-query`. */
  gpuIdleMs?: number | null
  /** What the GPU timer counted of the images it measured, and of those it left out, by cause; null without `timestamp-query`. */
  gpuTimer?: GpuTimerStats | null
  /** The patches the tessellation had no room for, sampled one image in fifteen; zero is the only healthy value. Null before a sample came back, and without tessellation. */
  tessellationLoss?: TessellationLoss | null
  /** Why the GPU device was lost; null while it holds. */ gpuDeviceLost?: string | null
  /** Triangles of clusters the published cut names but the frame cannot draw — no resident page and no
   *  covering ancestor. A real hole in the image: zero is the only healthy value. Null when a backend
   *  cannot tell (it draws the cut it selected, so it never has one). */
  uncoveredTriangles?: number | null
  /**
   * Triangles the CURRENT FRAME draws: those the cut selected (`selectedTriangles`, opaque and
   * transparent of the hierarchy combined), its drawn list taken after both its occlusion passes.
   * Transparent meshes outside the hierarchy are not in it (`transparentSubmittedTriangles`).
   * Never `null` for lack of time, unlike `submittedTriangles`.
   */
  drawnTriangles?: number | null
  /** The DDA steps a voxel pixel's ray took through its brick, the mean and the most, as the
   *  resolve last counted them on one pixel in 64 of a sampled frame (at most 10, a 4³ brick's
   *  bound). Sampled one frame in fifteen, so they describe an earlier frame. `null` until a frame
   *  counted one. */
  voxelStepsMean?: number | null
  /** The most DDA steps a voxel pixel's ray took, counted as `voxelStepsMean` is; `null` until a
   *  frame counted one. */
  voxelStepsMax?: number | null
  /** Hierarchy nodes on which this frame's cut posed a test — frustum or
   *  level-of-detail decision. A node already decided and fully visible receives none:
   *  it is traversed, not tested. This is the measure of the real work of a hierarchical cut; a
   *  flat cut tests zero of them and walks every cluster.
   *  Null on an engine that does not choose its cut on the CPU, or that does not count it. */
  cpuSelectNodesTested?: number | null
  /**
   * Page integrity checks. `pagesChecked` counts the fetched pages whose SHA-256 digest was
   * taken (`crypto.subtle`, off the main thread). `pageCheckMs` is the cumulative time from each
   * check's start to its digest: it is never added to a per-frame `cpu*` or `gpu*`. Both are
   * `null` as long as no page has been checked — unmeasured, not zero.
   */
  pagesChecked?: number | null
  /** Time spent checking pages. */ pageCheckMs?: number | null
  /**
   * Off-main-thread page integration. `pagesPlannedOffThread` counts arrivals whose
   * plan — each cluster's place in the pack and the page ranks it moves — was
   * computed by a worker, never those the fallback planned on the main thread.
   * `pagePlanMs` is the cumulative time of those plans, measured by the executor itself, whichever
   * the thread: it is never added to a per-frame `cpu*` or `gpu*`. Both are `null`
   * as long as no arrival has been planned — unmeasured, not zero.
   */
  pagesPlannedOffThread?: number | null
  /** Time spent planning arrivals. */ pagePlanMs?: number | null
  /** The views drawn beside the main one in this frame (`world.addView`), in the order they were
   *  added; a view its frame cap left out of the frame is absent. Every other field is the main
   *  view's, and the world's alone: pages, memory, shadows. */
  views?: readonly ViewFrameMetrics[]
}
/** What one view drawn beside the main one cost and drew in a frame (`FrameMetrics.views`). */
export interface ViewFrameMetrics {
  /** The view's place among the world's views, from 0 (`world.views`). */ index: number
  /** GPU duration of the view's image, as `FrameMetrics.gpuFrameMs` is the main one's: its last
   *  sample, a few images old. */
  gpuFrameMs: GpuFrameMs
  /** Its passes, as `FrameMetrics.gpuPassMs`. */ gpuPassMs: GpuPassTimings | null
  /** Size in pixels the image was drawn at, before temporal antialiasing or the resample. */
  renderWidth: number
  /** Height beside `renderWidth`. */ renderHeight: number
  /** The render scale it was drawn at. */ renderScale: number
  /** Triangles it drew. */ drawnTriangles: number | null
  /** Its frame targets' bytes: images, history, effect chain. */ frameTargetBytes: number
  /** What became of its image and why it was drawn, as `FrameMetrics.frameVerdict` and
   *  `drawnBecause` are the main view's. */
  frameVerdict: FrameVerdict
  /** Why the image was drawn, by the one name that decided it; `null` when none is given. */
  drawnBecause: string | null
}
/** What the engine withholds now, by name: a capability the device, a setting or a program still
 *  compiling keeps from the image (`'temporal antialiasing'`, …); it leaves the list once served. */
export interface EngineCapabilities {
  /** The capabilities withheld. */ unsupported: string[]
}
