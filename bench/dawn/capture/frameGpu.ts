// What the GPU did in one frame as the bench reads it: each pass's encoding and timestamps, and
// their union. Declared here, light enough for the page harness the site reads: it imports
// nothing. The passes are watched by `../passes/passWorkHooks.ts` and read by
// `../passes/passSpans.ts`.

/** What one pass encoded. `calls`: direct dispatches and draws of some size. `indirect`: indirect
 *  ones, and render bundles executed, whose size only the GPU knows — the bench reads no bundle's
 *  draws, and the engine's draw only counts the GPU writes (`RenderBundles`): like an indirect
 *  call, a bundle may draw nothing. `unsized`: encodings whose size is not known at all —
 *  those, a render bundle, a workgroup size or a texture format the bench cannot read — so the
 *  floors of the pass are lower bounds only. `boundBytes`: every distinct buffer and texture it bound,
 *  whole — an upper bound of what it reads. `attachBytes`: its attachments' pixels it stores.
 *  `programs`: the distinct pipelines it set — more than one in a compute pass, its time and its
 *  bytes are several programs' together: the steps of a run (`ComputeRun`), timed as one pass under
 *  its first step's label, or a module's kernels. */
export type PassWork = {
  calls: number
  indirect: number
  batches: number
  unsized: number
  groups: number
  invocations: number
  vertices: number
  attachBytes: number
  boundBytes: number
  programs: number
}

/** What a pass's timestamps say. `ok`: a span. `empty`: stamps of no length, or no pair of its
 *  frame and nothing encoded (the driver writes no timestamp for a pass that dispatched nothing): a
 *  real zero. `unknown`: no pair of its frame (no stamp, or one of the two) and only indirect work,
 *  which may have been of no size. `lost`: no pair of its frame and a draw, a dispatch or a stored
 *  attachment encoded: a lost timer, its pass's time unknown. */
type PassState = 'ok' | 'empty' | 'unknown' | 'lost'
/** Why a pass is left out of the union: its slot holds no stamp of its frame. `no-work`: it encoded
 *  nothing, a real zero. `no-stamp`: it encoded work, its timer lost (`lost`, `unknown`). */
export type DropReason = 'no-work' | 'no-stamp'
/** One timed pass of a frame. `ms`: its own share of the frame's GPU time (the shares add up to
 *  the union). `spanMs`: its begin to its end. `gapMs`: the idle time between what ran before it and
 *  its begin — the GPU waiting for it. `beginMs`: its begin from the frame's first. */
export type TimedPass = {
  label: string
  kind: 'render' | 'compute'
  ms: number
  spanMs: number
  gapMs: number
  beginMs: number
  state: PassState
  /** Why the union does not hold the pass; none when it does. */
  dropped: DropReason | null
  /** What the pass encoded (`../passes/passWorkHooks.ts`). */
  work: PassWork
}
/** Why a frame's union is not its GPU time (`../passes/passTimer.ts`): it held more passes than the
 *  bench's window has timestamps for (`capacity`, `untimed` those past it, run untimed), the engine
 *  timed one of its passes with its own timestamps and the bench could not read them (`engine`), or
 *  a pass that encoded direct work wrote one timestamp of its two (`half`, its label): it ran, its
 *  time unknown, the union no more than a lower bound. */
export type NotWhole =
  { cause: 'capacity'; untimed: number } | { cause: 'engine' } | { cause: 'half'; pass: string }

/** A frame's passes, the union of their spans, the idle between them, and the window they lie in;
 *  `notWhole` why its union is not the frame's GPU time, `null` when it is: such a frame is left
 *  out of the segment's times, and counted (`roundNumbers`). */
export type FrameGpu = {
  passes: TimedPass[]
  unionMs: number
  gapMs: number
  windowMs: number
  notWhole: NotWhole | null
}
