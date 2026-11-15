# Diagnostics and timing

Diagnostics leave through a queued channel outside the measured call (`diagnostic/events/channel.ts`). The
device asks for every optional feature its kernels can use, each with a plain fallback
(`src/session/gpuDevice.ts`). GPU passes are timed by timestamp queries (`diagnostic/time/gpu/`), the stages
mapped in `stage/mapping.ts`; CPU and GPU times are never added.

## Closed costs no byte

The CDN core holds of the instruments what the public API reads synchronously (`DIAGNOSTICS`, the pass
table of `gpuPassStageOf`, `EngineProfiler`, the channel, `compareImages`, `frameStatistics`) and what the
frame path tests and stamps: the records (`why/record.ts`, `time/record.ts`), the names their integers
index (`why/names.ts`), the cadence a reader asks of the GPU timers (`time/gpu/cadence.ts`), the session
handle's hook slot and the handles that open the readers (`session/world/handles.ts`). The readers
(`why/window.ts`, `time/window.ts`, the row windows `rowWindow.ts`, the window statistics
`sdk-core/src/diagnostic/frameWindow.ts`, the names read back `why/naming.ts`) load with the diagnostics
family at the first `open()`; the filing of the GPU samples and the record's tests (`time/filing.ts`), the
GPU timers and the CPU step profiler come with the renderer. The stats module with a panel files its world's
frames from its start (`modules/stats/filed.ts`, its `?profile` clock with it); its report (`collect.ts`,
`report.ts`) loads with the panel family, so a page with no panel downloads none of it, and files nothing;
so do its `Why` tab's reader and rows (`whyReader.ts`, `whySection.ts`), its strip and controls
(`panel/strip.ts`, `panel/controls.ts`), its history (`history.ts`) and its details window
(`panel/details/`).
`check:bundle-size` proves it: a source under the instruments' folders (`diagnostic/`, `modules/stats/`, in
both packages) that the core holds fails the gate by name, but for those it holds on purpose, each listed with
its reason (`scripts/build/not-in-core.ts`, `NOT_IN_CORE`).

## When the GPU is timed

Each session keeps one cadence of its readers (`diagnostic/time/gpu/cadence.ts`): every reader asks the images
between two samples it wants and lets go, and the timers sample at the smallest asked. The cadence is
computed on an ask or a release; the frame path reads one integer. Closed, no pass carries
`timestampWrites`, nothing is resolved, mapped or wrapped, nothing is counted, and no address flag is read
(`metrics.gpuTimer.sampleEveryFrames` reads `Infinity`).

| Reader                                                                              | Images between two samples                                      |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| a trace (`detail: 'trace'`), for the session's life                                 | 1                                                               |
| `renderScale: 'auto'`, its own predicate                                            | 1 for each image the controller measures, 6 for one it does not |
| `world.diagnostic.time.open({ every })`, while open, every session it opens         | `every` (1 by default)                                          |
| the stage profile (`stageProfile: true`)                                            | 3                                                               |
| a listened channel, `?profile`, `?trillion3dGpuLog=1` (read once), the stats module | `READER_EVERY`, 12                                              |
| debug mode, while on (`setDebugMode`)                                               | 12                                                              |
| a fixed render scale, while the pace wants its frames' cost or the guard holds it   | 12; 1 while the guard holds it or the pace's schedule is tight  |

**The main image's sampling is the render-scale controller's, as if no reader were open**
(`diagnostic/time/gpu/admission.ts`). An image is decided at its first timed submission, after
`drawFrameAt` set its steering, by the engine's own cadence (`controllerEvery`): 1 for an image the
controller measures, 6 for one it does not; at a fixed render scale 1 while the default fraction's
guard holds the scale under it (`ScaleControl.guarding`) or the pace's schedule is tight, 12 while
the frame pace wants its frames' cost, none else; the images counted by their
number (`run.frame`: an image drawn or held still moves it on, a frame held on an answer does not); the
cadence's last image moved when an image opens; the image right after one sampled at the cadence sampled
too (its neighbour, for the device's idle between them); a readback of the controller's own two free —
every image, or a neighbour, while one is, otherwise while none is in flight. The controller consumes
these samples alone (`feedScale`). The readers' cadence (the table's other rows, their smallest ask) only
adds samples of their own, and only where it asks fewer images between two than the controller's: an image
the controller's cadence refused is sampled for the readers at theirs — counted from the last image either
sampled, its neighbour too — on two readbacks of the readers' own (made at the first), its sample marked
`readerOnly`, filed for the readers and never handed to the controller. So a reader never takes a sample
nor a readback the controller's next image needs, and the controller is fed exactly the images it is fed
with every instrument closed (`controllerSamples.test.ts`, against develop's own timer). The views drawn
beside the main one follow the same rule, the controller's cadence for them every image at an automatic
scale. Nothing of the work outside the images (below) enters an image's decision.

## The time instrument

`world.diagnostic.time.open()` (`diagnostic/time/record.ts`, reader `time/window.ts`, loaded with the
diagnostics family, filing `time/filing.ts`, with the renderer) keeps the world's record of the frame's time
across its sessions, written only while a reader is open, or the CPU bounds are profiled: closed, the frame
path tests one integer (`fileRows`, decided where the frame's bounds are) and makes nothing, and the rows are
given back once the last reader closes and no session files for a profile. Each frame files one row
(`frame/render/cpuSteps.ts` `fileFrameTimeOf`): its main image's number taken at the main view's entry, its
main view's W1 verdict, the rAF interval, the refresh, its main-thread time, the instrument's own time, the
image timer's tallies, and its CPU bound row (`CPU_STEP`), and its round: the session's frame counter, moved
on at each main frame, held or drawn, which every image opened in the frame and its work outside the images
carry — NaN for a frame with no main view's entry (a capture's), which no sample joins, never the round
before. Each GPU sample files one row under the frame row of its round, its stages summed by the profile's
rule (`passTotals`: a stage with a pass unmeasured is void, a pass the driver skipped counts 0) and one row
per pass, and joins its time into that row as it lands; a sample whose frame the record no longer holds, or
never held (before the reader opened), is filed nowhere. `world.openCpuSteps()`, `world.cpuSteps()` and the
engine's `cpu-timing` diagnostic read their quantiles from the same bound rows: one ring, which a frame files
its bound row into while a reader is open or the bounds are profiled (debug mode, the stage profile, a
listened channel); the last two windows are passive and hold it open for no one, and the rows are given back
only once nothing files into them any more — no reader open and no session filing for a profile — so the
profile's windows never lose a row they have not taken. Each window reads its own session's rows, and the
profile's (`world.cpuSteps`, `cpu-timing`) only the rows filed for a profile (`FRAME_WORD.profiled`): a
reader's rows never enter them. A read takes the frames settled, in the record's order up to the first that is
not: a frame whose session has filed no later row waits (its interval is the next frame of its session's; a
session gone leaves its last without one), and so does a frame of any session whose round, or one before it,
has a GPU sample in flight — its main image's, a view's beside it, its work outside the images', the round
under way when admitted, its work still to come (`TimeRecord.timers`, the oldest round each session's timers
have in flight) —, with every frame after it; `flush()` waits for them. Each frame lands in one read, its
interval and GPU times whole, whatever the reads' cadence, and a read's GPU numbers are the samples joined to
the frames it takes, never another read's. A beside view's samples are filed by role and index (`besideView`),
never as the main image's: `gpu.views` names them `pageView 0`, `planarReflection 0`.

- **The cost of a still view** (`world.diagnostic.time.open({ drawStill: true })`): a measurement mode. A
  held image has no GPU time, so a reader that asks `drawStill` has every image a view of the world's sessions
  would hold still drawn again instead, as when the view settles, and times it: each image a new TAA sample,
  the noise turned, never the held image to the bit. The hold decides first, as ever (`holdWebgpuFrame` in
  `frame/loop/hold.ts`, the one forced path the feedback A/B uses): an image it draws keeps its own reason (a
  camera moved draws for `view`) and is kept, targets made aside are swapped in, the noise's clock runs; only
  where it would hold still is the image drawn for `forced` (`world.diagnostic.why`), its verdict the hold's
  rule for a drawn image, and kept by none. A frame the device still answers for (targets awaited, a program
  compiling) stays held, and a capture is never forced: it draws as with no reader. The switch is one
  cadence per session (`WebgpuTimingState.forced`: 1 forced, `NEVER` not), which follows the world's readers
  that draw a still view (`TimeRecord.drawStill`), so every session of the world is forced, one opened while
  such a reader is open too, and a closed session follows it no more; the feedback A/B asks it once, for its
  session's life. The frame path tests that one integer where the hold would hold still; the keep tests the
  image's reason (`forced`), one comparison. The last such reader closed, the view settles by the hold's own
  rule, back to the noise's final image drawn at its canonical phase, and is held on it: the image a session
  never measured holds. A reader dropped without `close()` forces until it is collected: close it. With no
  such reader, every frame decision is the one made with no reader at all (`drawStill.test.ts`, against a
  twin session, and the hold's own tests unchanged).
- **One statistic** (`timeStat`, `sdk-core/src/diagnostic/frameWindow.ts`; the type in `frameTime.ts`): every
  time is a `TimeStat`, `{ n, mean, p50, p95, max, boundMs }` (`summarize`), the CPU step windows' too; the
  rate is 1000 over the mean interval (`rateOf`), the median and 95th percentile said as such. The stats
  module and the bench read this window.
- **Error bounds**: the GPU timer's grid is found from the timestamps themselves while a reader is open (the
  greatest divisor of their distances within each image, folded into `placePasses`: 100 000 ns where Chrome
  rounds them to 100 µs, `quantumNs`); a pass is ± one quantum per pass of its label it sums, a stage ± one per
  pass it sums, an image (a beside view's too) ± one per submission, the idle at most ± one and one more per
  span of the work timed it had taken off (`Timeline.spans`). The CPU clock is 0.005 ms cross-origin
  isolated, 0.1 ms otherwise (`cpuClockResolutionMs`), once per bound a value sums; `cpu.diagnostic` once per
  clock difference a frame summed (`instrumentSteps`), the most of the window's.
- **The interval explained** (`explainFrame` in `frameTime.ts`, `explainWindow` in `frameWindow.ts`):
  `refreshes` = interval over the refresh, rounded; the busier processor (CPU and GPU overlap, never added)
  sets them when it passes the refreshes before the last (`bound` `gpu` or `cpu`; `display` at one refresh;
  `null` for a frame whose verdict drew no image, and for an image neither processor holds: an image alone
  carries no count); `waitMs` = interval − max(CPU, GPU), a difference, never a measured wait;
  `toNextRefreshMs` = that processor's time − (refreshes − 1) × refresh, what it must give up for one refresh
  fewer. The interval a frame measures is the frame before it's time on screen. A mean rate between two
  refresh counts is a mix of both (`shares`, from each image's own refreshes): 45 i/s beside a 24.56 ms median
  on a 120 Hz display is a third of the images at 2 refreshes and two thirds at 3; GPU 16.93 ms is 0.26 ms
  from 2 refreshes, 60 i/s. The window's `waitMs` is the mean interval less the busier processor's mean, so
  the frame, the CPU and the GPU shown by one statistic add up; its `refreshes`, `bound` and
  `toNextRefreshMs` are the median interval's. Where neither processor alone passes them, the window's
  `bound` is what the loop counted leaving the most refreshes out (`countedCause`, below), never the display's
  cadence as what is left; none counted, `null`. The stats panel's "Limited by" and its details window's
  Overview both say that `bound` (the report's `summary.details.bound`), the pace's rule beside it, one
  answer; `diagnoseBottleneck` feeds the frame profile alone.
- **The cadence counted** (`frame/loop/cadenceTally.ts`, read by `time/window.ts` into `cadence`): the main
  view's loop keeps running totals in one typed array on its scale control — each display tick it reads
  (`skipsWebgpuFrame`), the refreshes the browser gave no tick for (a gap of `n` refreshes counts `n − 1`),
  each tick left out by what left it out, in the loop's order (`drain`: waiting for the device to run out
  after an image a refresh late; `saturated`: two of its images on the device; `pace`: the pace's interval
  spans more refreshes than the cap; `cap`: the page's frame cap; `measuring`: held while the refresh is
  measured), the frames that held their submit for their slot and, while a reader is open, the time each was
  held (`slot.ts`). A tick adds integers, nothing made; the clock is read only while a reader is open, once a
  held submit and twice a main image (`askAnswer`, `answered`: its submit to the device's work-done answer,
  joined to its frame's row as it lands, `joinAnswer`). Each frame's row files the totals and the pace as it
  stands (spacing, delay, its window's late share, its reading: the GPU's mean and high, the CPU's, the mean
  work, its slots); a window reads the totals as differences over its frames (`tallyOf`, `null` across two
  sessions), the device's answer and, for the images sampled that began on an idle device, that answer less
  their GPU time (`answerLateMs`, an upper bound of how late it came, the submit's way in it), the device's own
  time before each image queued behind the one before (`untimedMs`: the gap from the last timestamp of one
  image to the first of the next where the queue took the next sooner after the first than the first ran, so
  the device waited for no CPU — `timeline.ts` `queuedBehind`; the work outside the images kept in it whether
  a reader times it or not, the views drawn beside the main image left out, their time counted with the
  image's — `Timeline.own`; the pace keeps the median of the last 31 and
  weighs a whole spacing's give on it past an image's present, `framePaceLaw.ts` `readBeside`), the pace at its
  last frame, and why the pace shows no schedule of one refresh fewer (`refusalOf` in `framePaceLaw.ts`, the
  law's own checks at the latest delay that can show it: `mean`, `script`, `serial` — the frame's CPU then
  GPU read high, in series —, `chained` — the GPU of `frames` frames read high in a row —, else `late` or
  `kept` where the law holds it and the pace keeps its own schedule).
- **Work outside the images** (`diagnostic/time/gpu/outside.ts`): every encoder a session makes goes through its
  handle's `createCommandEncoder` and every submit through its queue (`gpu/core/sessionHandle.ts`). From the
  session's first frame one hook on that handle times each pass of every encoder of a round admitted (below)
  under the encoder's label, under the `outside` stage, both timestamps on the pass itself as an image's passes carry
  theirs (`withTimestamps` says why never one alone, nor on a pass added for it). A buffer reads from its first
  pass's beginning to its last's end. WebGPU times passes, nothing else: a buffer of copies alone takes no pair
  and reads no time, a round of nothing else reads `null`, as a round not sampled, and those copies stay in the
  idle between two images; `outside` is a lower bound of the work by them. The image path (`createImagePart`: every part of an image, sampled or not, a capture's too; the
  primed pyramid, untimed as on develop so the render-scale controller is fed the image alone) and the timers
  make theirs through the raw door (`rawEncoder`) and are never timed as outside work; a capture's images go
  untimed. A round is one main frame, held or drawn (the frame's round); it is admitted at its opening
  alone (`beginTimingFrame`, `nextOutsideRound`), whatever work it then brings: at the engine's cadence —
  one round in 12 while the render scale is a controller's, the frame pace wants its frames' cost or the
  default fraction's guard holds the scale under it, none while a fixed scale's loop keeps up at every refresh — or the readers' while one is open, the denser,
  counted in main frames, held ones included, and while a readback of the outside timer's own is free;
  refused, it refuses nothing else. Each round read tells the main view's scale control what the device ran
  beside the image (`ScaleControl.between`): the pace keeps the median of the last 31
  (`Reading.between`), weighed with an image's present where it passes the chained gaps' `untimed`
  (`framePaceLaw.ts` `readBeside`), and the render scale's controller leaves it out of each aim's interval
  (`frame/scale/scaleAim.ts`), whether a reader is open or not; a reader's record files the rounds while one
  is. A disabled, failed or disposed outside timer admits no round, and a
  device that is no session handle takes no hook and runs none: the work outside the images unmeasured
  (`null`), never a measured 0. Admitted, a round that submitted no encoder reads 0 ms with no readback
  (`emptySample`), refused, none — `gpu.outside` and an image's `outsideMs` are per round sampled. While a
  round is admitted, each pass of its encoders takes a pair of timestamps from
  a ring of 2048 (one query set, made at the first round) and holds it till its buffer is submitted; a round
  counts the passes submitted in it, whichever round made them, resolves their pairs once, from the lowest
  to the highest, into one readback, then frees them. A pass that finds no pair free is not timed and its
  round is given up (a failed sample, counted in `gpu.droppedSamples`), and the ring is let go: never
  destroyed (a buffer not yet submitted may still name its query set, and a submit naming a destroyed one
  would fail and drop the engine's work), the GC takes it once nothing names it, and the next round makes
  another — at most once per 2048 pairs whose buffers never submit or are submitted in a round not sampled, or passes
  opened in one round. A buffer of a ring let go, submitted in
  an admitted round later, gives that round up. An encoder made while its round is refused is the device's
  own, untimed wherever it is submitted; a pass opened then is untimed too, and gives up the admitted round
  its buffer is submitted in. Nothing is made per round; the query set and the resolve buffer go
  through the engine's retire list at the session's dispose. The last reader closed where the engine asks no
  round, the round under way is dropped unread (nothing resolved nor read back) and the ring let go: no
  round runs till the engine or a reader asks one, whose first round makes a new ring. Covered: the texture tiles, scratch and
  live textures, the texture tail, page installs, the tree refit, a cut with no image, mip batches, the held
  frame's present (`Trillion3D held present`: a held frame draws no image, and its present is shown as the
  cost of a still frame), the toon bake, the translucent shadow profiles, sky captures and their cube
  filters, the reflection captures and their filters, cloud generation, the ambient cube, the distance-field
  kernels, the ray queue, the previous poses, table and shadow-table growth, the distance-field atlas carry,
  the held readbacks, the display read and the surface capture: what of these is copies alone reads no time
  (the previous poses, table growth, the texture tail). Not timed: the hardware benchmark's encoders
  (`modules/benchmark/gpu/`, on the world's device, no session's handle), an encoder made before the session's
  first frame, and work the page submits itself. The timer is made with the session's GPU timer; its query
  set and readbacks at its first round admitted.
- **The device's idle, at most** (`diagnostic/time/gpu/timeline.ts`, `gpu.idleAtMost`): every timer of a
  session — the main image's, the outside work's, each view's beside it — shares the session's timeline, so
  the idle before an image leaves out the work timed in its gap, whichever sample lands first: a round that
  lands after corrects `metrics.gpuIdleMs` and the record's row. Work nobody timed may have run in the gap —
  another session on the device, `queue.writeBuffer`/`writeTexture`/`copyExternalImageToTexture`, a buffer of
  copies alone, a view's
  image or a round not sampled, spans past the timeline's 64 —, and counts in it: the idle is an upper bound,
  said so, its ± one quantum on the part measured.
- **The stats panel, the one box** (`modules/stats/`): it reads the time instrument at one image in
  `READER_EVERY` unless its viewer asks 1 image in 3 or every image, and with `drawStill` only while "Measure the
  still pose" is on (the reader is opened again only when the options it reads with change, its last
  window standing till the new one reads; each window it reads keeps them, `StatsHandle.instruments`,
  whose report says what was asked and the options in force); with no sampling chosen (`auto`,
  `StatsAsk.every` `null`) its details window, while open, reads every image, and closed costs
  nothing more (`StatsAsk.details`); a sampling chosen holds whatever the window. The panel opens
  `world.diagnostic.why` only while it is open (its image strip, under the sparkline on its time
  axis; the details window's `Why` tab's section is built while that tab is shown; it also lists, from
  the frame's metrics, the main view's images held empty by answer, the answer holding it now, the
  programs asked since the first image with the last one's label, and the images of the session's
  views cut at their fills with the parts the queue took of them: `heldRows`), closed by a
  fold's report (`collect.ts`,
  `lazyReader.release`), so a page whose panel stays folded records no why image; the strip draws
  the why images (the time
  images carry no `because` nor `causes`, so the `forced` and causes marks need them), and an image's
  time is joined by its frame among the time images read meanwhile, the images held on an answer
  that share one number each taking its own by verdict, the newest first (`timeOf`). The tally spans
  one opening of the why reader: emptied as it opens again (after a fold, a reset, or the idle close
  of a hidden page), so no count or image spans a time it did not read. Both number
  their images within a session: when the world opens one (`diagnostic.sessions`), the tab's tally
  is emptied and the next why window and time images are left out of it; paused, no window is read
  (the readers stay open), and the next time and why windows, which span the pause, are left out
  too. A window left out is left out of everything: the minute's windows kept, the report, the
  history (the why reader decides for its windows, `whyReader`; the collector follows), so none
  presents a pause or two sessions as one second. Its reads stay off the
  frame: the time once a second, the why four times a second while the panel is open; its own time
  (each tick's, and the reads and draws a viewer's pointer or clicks ask between ticks, `timed`) is
  kept and shown beside `cpu.diagnostic` and the `diagnostic` stage, ± one CPU clock step per span
  timed. On a page of several worlds its world control reads another (`watchAt`): that world's
  frames are filed from then on, every reader opened anew on it.
- **Every pass in words** (`diagnostic/time/stage/passLabels.ts`): a pass declared one by one has
  its own words (`pass.<short name>`) and its row; a pass of a family (the virtual shadow maps, the
  hair strands, the sky, the clouds, the distance fields, the path tracer, the surface cache…) is
  filed by the prefix its label opens with, the number of its chunk, light or set after it at most,
  which the report groups away (`passGroup`). No list of a family's labels is kept: the engine's
  sources are read where each pass takes its label (`passSites.fixture.ts`: TypeScript's parser,
  helpers followed to their calls), and one test file reads them, once a test run
  (`modules/stats/passFamilies.test.ts`). It fails on a pass site the scan cannot read, so a pass added tomorrow
  cannot reach the panel unworded; on a label the scan cannot spell whole; on a label its family
  does not file on its stage (with and without a chunk's number); on a virtual shadow map label
  the direct light's shadows do not count; on a family's label with no words of its own in
  `words.ts`; and on words left under a family's prefix for a label the sources no longer begin.
  The other tests read the declarations alone (`passFamilies.fixture.ts`): `words.test.ts` fails on
  a declared pass, a family, a stage, a counter, a view mode or a why name with no words.
- **Instrument cost** (law 2): the passes an instrument adds (the x-ray and frame-difference views, the
  inspection's rays) file under the `diagnostic` stage; the instrument's own main-thread time (filing rows and
  samples, the reads) is the window's `cpu.diagnostic`, and `gpu.sampledFrames` / `gpu.droppedSamples` count
  what the timer opened and gave up. That is the open cost per frame as the instrument measures it of itself;
  the page-level A/B in Chrome comes with W8.

A pass the driver skipped (`unwritten-timestamps`) ran nothing: it counts 0 on its stage and widens no
window; only an unreadable pair (`invalid-timestamps`) leaves its stage unmeasured. An image's GPU time lands
a few frames after it: its frame waits for it, read in a later window; the window's `gpu.frame` holds every
sample landed since the last read. The stats panel's "Limited by" with no interval measured yet takes one
refresh as the floor: a processor past it bounds the frame all the same (`explainFrame`).
