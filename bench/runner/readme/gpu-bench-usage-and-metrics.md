# The GPU bench on Dawn

Part of [Benchmarks and measurement](../README.md).

    node bench/dawn/run.ts <page> [--scenario orbit|drive|chase|still|world|<file.json>] [--repeat 3]
    TRILLION3D_SITE=<site> node bench/dawn/run.ts a-coastal-city --scenario chase --cpu-profile
    node bench/dawn/run.ts <page> --engine <commit> …     # a commit, exported for the run alone
    node bench/dawn/suite.ts [<page[:scenario]>,…]        # at most 5 scenes, never more
    node bench/dawn/run.ts <page> --dissect <pass label> [--dissect-segment <name>] [--dissect-cut <cut>]
    node bench/dawn/run.ts <page> --ab <checkout or commit A> <checkout or commit B> [--rounds 6] [--least 0.05]
    node bench/dawn/run.ts <page> --ab <setting>[=<A>,<B>] [--ab-rounds 2]   # one play, A B B A; --rounds, --least, --repeat refused
    node bench/dawn/run.ts <page> --world '{"indirectLight":{…}}' [--view indirect-diffuse]   # the page's settings overridden
    node bench/dawn/run.ts <page> --ab '{}' '{"indirectLight":{…}}' [--ab-images --view …]   # two overrides: rounds, or images
    node bench/dawn/run.ts <page> --ghost-aa --scenario <path> [--step-ms 25]   # two live plays at a step of the page's
    node bench/dawn/run.ts <page> --scenario <s> --truth [--truth-dir <dir>]   # each camera's truth image
    node bench/dawn/run.ts <page> --scenario <s> --truth-from <dir>            # FLIP against the truths
    BENCH_QUALITY=<preset> node bench/dawn/run.ts <page> --scenario <path.json> --ghost      # a path's references
    BENCH_QUALITY=<preset> node bench/dawn/run.ts <page> --scenario <path.json> --ghost-from <dir> [--ghost-tighten]
    BENCH_QUALITY=<preset> node bench/dawn/run.ts <page> --scenario <path.json> --ghost-aa   # two plays, one world
    pnpm run test:gpu                  # the GPU proofs on Dawn (bench/dawn/proofs.ts)
    pnpm run test:chrome               # the proofs Dawn cannot run, in Chrome

`<page>` is a bench scene's name (`bench/kit/scenes/`), a path, a site's page's name with
`TRILLION3D_SITE` set, or a held-out validation page's prefix (`v06`) with
`TRILLION3D_VALIDATION_DIR` set. A page of a site's tree (`<site>/site/examples/`) reads the site's
runtime modules — its engine module, its kit, its game — from the site's sources, as its own page
tests do, the engine they import the measured one (`bench/dawn/page/sitePage.ts`). `--scenario
chase` presses a game's Play, skips its film and drives its car twenty seconds; `--cpu-profile`
adds each engine area's CPU per image. Each run plays `--repeat` fresh processes; `--engine
<checkout>` measures another clean checkout, as it is on disk; `--engine <commit>` (any word that is
no directory: a hash, a branch, `HEAD~2`) measures a commit of this repository while sessions write
in the checkout: its packages, the physics library's at the commit it pins among them, the bench's
kit and the scale laws' world are exported out of git (`git archive`, no checkout made,
`bench/dawn/page/engineRoot.ts` `benchEngine`, the one exporter the site play shares) into `.mesure/engine/<pid>-<ref>/` (the ref as named, `HEAD~2` as `HEAD-2`),
which every play of the run reads and no one writes, removed when the run ends, a failure or a
catchable signal included; a run killed outright (SIGKILL, as a bound kills its group) leaves it,
and the next run with a commit sweeps every export whose process is no live bench
(`sweepExports`); the report, the A/B and the
ghost references' folder name that commit and its subject, and `--dirty` is refused with it. The
same holds for each side of `--ab`, for `--dissect` and for `--ghost`, `--ghost-from`, `--ghost-aa`.
A run reads its scenario once and writes it beside its report, every play reading that file; each
side of an A/B plays a bench scene from its own tree (a commit's export), and a page's bytes are
checked unchanged around every play (`BENCH_INPUT_MOVED`, `bench/dawn/runs/runInputs.ts`); the
report says the page, its commit and digest, and the scenario's source (`What the plays read`).
The library is read in whichever worktree here holds that commit; where none does, the run stops
before its first play with the command that brings it (`submodulesOf`), as it does on a checkout whose
submodule is empty. A play whose physics failed says so under its report's `Errors`, with whether
the simulation still runs, and the run ends with code 1: `--dissect` too, and an A/B of two engines
or two overrides, which names the side by its letter and gives no verdict. `--ab <setting>`, one play
of one engine, names no side.
What the export does not hold is read from the checkout: `node_modules` by walking up from
`.mesure/`; a bench scene's models and their caches (`tests/fixtures/scenes`, built by `pnpm run
compile:caches`, never in git) through a link, so a scene plays the checkout's caches; the bench's
own instrument, today's: `bench/dawn/`, and its Node browser's file reads and workers in
`bench/kit/` (`fileFetch.ts`, `worker.ts`, `workerBoot.ts`, `answers.ts`), with every engine module
it imports by path, found by following its imports (`bench/dawn/page/instrumentReads.ts`: the
ghost mask's projection, the pass labels and timing, the reader's cadence, the quality names). The
report says those the bench's tree holds otherwise than the measured commit, by their contents
(the commit's blobs against the tree's files hashed, through no index), and the tree's own changes
to `bench/dawn/`, `bench/kit/` and `bench/runner/`; a run held to references (`--ghost-from`) whose
mask reads a module the references' commit holds otherwise is refused, whichever engine it plays
(`BENCH_INSTRUMENT_MOVED`): run the bench from a tree at that commit. A site page given by its
path loads its assets beside itself, as before. The in-browser compiler's module
(`trillion3d-compiler.wasm`) is built, never committed: an export has none. A frame begins once the
files and the workers' answers the frames before it asked have landed (`bench/kit/answers.ts`). A
deterministic play's frame (`bench/dawn/capture/stand.ts`, `settleBefore`) waits for the device's
too — programs compiled aside, maps, work done (`bench/dawn/machine/deviceAnswers.ts`,
`BENCH_DEVICE_ANSWERS` past 120 s) —, in rounds until one asked nothing more, its workers as long
as its reads (`BENCH_WORKERS` past 30 s), its image as long as its answers move, the same frame
seeing the same answers on every play; a timed play keeps the device's own latency, a program
compiled aside still holding frames. On either, the loading ends once no page arrives and the
scene is whole (`bench/dawn/capture/programWait.ts`): the engine keeps an object out of its scene
until its programs are compiled, and holds no frame, so no program compiles, the played engine says
its joins are through (`settledOf`, `capture/worldSettles.ts`; an older one says nothing), and 20
images were drawn since. The textures' grace counts from there too, and the settling of a variant
waits for the same. Every such limit counts from the last program that landed; one that never lands
ends the play by its name (`BENCH_PROGRAMS`). A capture an object may be missing from — a program
in flight, one landed within 20 images, a join under way — says why in its record and in the report,
and every comparison with it is void (`report/voidPairs.ts`): it sets no threshold and no anchor, and
a ghost run whose captures are all void fails (`BENCH_GHOST_VOID`), unless it asks late programs.
`BENCH_LATE_PROGRAMS` counts on the wall clock, on a deterministic play too: which image a late
program reaches moves with the machine's speed. A ghost run's worlds play on the engine's deterministic mode,
and so do those of a run drawn in a view (`--view`) (`fixedTimeStep` of the display's 8.33 ms, or
of `--step-ms`, `BENCH_FIXED_STEP_MS`, said on the play's first lines), standing from their first
frame while the bench's clock stands: a cell's merge, a geometry turned static, the distance field's
updates, the frame's main-thread budget, the residency queue's installs and the pages served from
memory then read its frames, never the wall clock (`createFrameGate`, `standServed`); a path drawn
at another rate is refused (`BENCH_GHOST_STEP`); the loading's grace for textures is counted in
images. At the scenario's start the play's image sequences restart
(`world.diagnostic.restartSequences()`: the view cut, the noise clock new) and every history then
ages the run's warm frames on every play; each capture says its phase — the pages landed, the tiles
served, the image number, the real and the world's clocks, the noise, the jitter, the history and
the feedback (`world.diagnostic.sequences()`, `[bench] phase <shot>: …`) —, and live plays drawn at
two phases end by name before any capture is judged, counted by the first index that differs
(`BENCH_GHOST_PHASE`, `bench/dawn/capture/phase.ts`).
A page's script that waits on its world's own time
(`await` of a few seconds through `world.onFrame`) runs to its end once its loads have landed, at a
running clock, a counted and printed number of frames the same at every play, refused by name past
1200 (`bench/dawn/page/pageScript.ts`). `BENCH_QUALITY` pins the preset over the page's (a preset's name, or `auto`: the
hardware benchmark in Node); `BENCH_QUALITY_GROUPS='{"shadows":"fine",…}'` sets the levels a browser
ran some groups at over it, as a page sets one (`bench/dawn/page/pageQuality.ts`), which no
benchmark changes; a play prints every group's level it ran at (`[bench] quality: … levels`). The
site play prints both for the levels a page ran at in Chrome, a line to paste ("Site pages in
Chrome", the report's levels).
**One scene carries the whole bench**: its own scene
`an-open-world-of-every-cost` (`bench/kit/scenes/`), played by the scenario `world`: an open world of
textured blocks, a dense pebble bed under a low sun, transmissive glass, the engine's water with
bodies floating on its waves, Jolt bodies stirred in a bin, skinned trees in the wind, the engine's two
test scenes streamed from their compiled caches (`pnpm run compile:caches`), lamps, TAA; every part a
switch, its design note at the top of its script. The scenario presses the scene's start key on its
first measured frame: the motion starts there on every play, whatever the warm-up. A page reads the
bench's kit (`bench/kit/index.ts`) as `../runtime/kit.js`: a seeded sequence and its settings at their
declared start. `suite.ts` runs that scene by default and a list of at most five (`MAX_SCENES`,
`bench/dawn/runs/suiteRuns.ts`): a longer list is refused, no option lifts it. Method: one scene
first, then the five, never a full sweep; stop at the first bad scene. `--profile desktop|mobile` sets
what the device grants (display, limits, features, `bench/dawn/report/profiles.ts`), never the GPU's
speed.

One bench at a time on the machine: `~/.trillion3d/gpu-bench.lock` refuses a second, the proofs
included. The report, Markdown and JSON, one file of each per run, lands in `.mesure/out/bench-gpu/`.
Beside it, each play writes its frames as they end, one JSON line a frame, to
`<report>-play<k>-frames.ndjson` (`bench/dawn/capture/frameLog.ts`, its path said on a
`[bench] frame log:` line, written from the engine's device found; a dissect's or an A/B's plays
remove theirs once the play ended well, keep it where it failed): the segment or opening phase (`seg`, `i`, `t` its seconds), the image,
the frame's GPU time on the bench's timer, every pass timed whatever their number (`gpuMs`;
`notWhole` where it is no more than a lower bound, its `cause`: `engine`, a pass the engine timed
whose pair the bench could not read; `half`, a pass that wrote one timestamp of its two, named by
its `pass`), its
twelve heaviest passes (`passes`, `restMs` the others), its submits, its render size and scale, the
shadow pages asked, granted and drawn (`shReq`, `shGrant`, `shDrawn`: read back a few images late),
the geometry pages loaded and the images cut into parts that image (`loads`, `cuts`, `parts`), and
the engine's own GPU sample on the image it lands on (`engine`). A play whose device is lost
(`BENCH_DEVICE_LOST`) first writes the frames read back that waited behind an older one, then
prints the log's path, its last 20 lines and each frame in flight whose GPU work never came back: what the frames cost up to the loss. `BENCH_PASS_TIMER=off` plays without the
bench's per-pass timestamps (they split no command buffer, but sample the GPU at every pass's
bounds): `gpuMs` and the report's GPU times then read nothing, the engine's sampled time alone.
The report opens on **the five biggest gains**: the ms, the pass, its `file:line` and function, the cause the
numbers prove (`wait`, `bandwidth`, `launch`, `occupancy`, `wasted work`, else `unproven`). Then, per
segment:

- the frame's GPU time on every frame: median, p95, min, max, the middle half and the deviation.
  **What the frame time counts**: the union of the begin-to-end spans of the passes stamped in the
  frame, overlaps once. A slot holds a stamp of its frame only above the greatest stamp its timer
  window read back before: the timer reuses its two windows every other frame and the driver writes
  no stamp for a pass without a call, so a slot the frame did not write keeps an earlier frame's. A
  pass with no stamp of its frame is left out — a real zero where it encoded nothing, a lost timer
  (a doubt) where it encoded a draw, a dispatch, an indirect call or an attachment it stores;
  each is counted by label and listed under its segment, so the pass that opens empty is fixed
  where it is opened. The segments' table prints the union, the passes' booked times added and the
  engine's timer side by side, and a doubt is named where the union leaves the booked sum or the
  engine's timer by more than 0.5 ms;
- the plays' agreement: a segment whose frame p50 is more than 1.5 times the median of the same
  segment over every play, its own included (the lower of two), is slow; the device's GPU use
  (`ioreg`, begun between frames every 0.5 s at most through each segment, the bench's own frames
  included) is printed beside it, its play is played again (twice at most) and replaced, and a
  segment still slow after the replays is named in the report;
- each pass's **booked time apart from its wait** and its **own span**: the idle before it, the time
  the bench books to it (`booked`), its begin to its end (`own span`; for a pass of several batches,
  the time any of them ran), the part of that span other passes ran in (`shared`), the passes it ran beside (`overlapped by`), a `misread` flag; and **a
  doubt named** when a timer is lost (work encoded, no pair of timestamps), a pass reads zero with
  work, the passes do not add up to the frame, or the engine's own timer disagrees. A pass that
  encoded nothing is a true zero (`empty`), never a lost timer: the driver writes no timestamp for
  it. A frame is not read whole, its time left out of the frame's GPU time and of the pass table,
  where it holds a pass the engine timed (the engine's sampled images, counted) or where a pass of
  direct work wrote one timestamp of its two (a doubt names the pass and the frames it took out);
  none read whole, the GPU time is `—` and a doubt says so. The timers' states (`LOST`, `unknown`,
  `empty`) count every drawn frame, whole or not. Under the
  table, the passes against the frame: the frame's GPU time, the booked times added (the frame less
  them: a pass encoded late that ran in an idle left before an earlier end, booked to none) and the
  own spans added (less the frame: the passes running beside one another);
- the ranking: each pass by its own span, its booked time beside it and flagged as in the table, with
  what it encoded (workgroups, threads, vertices, bound and stored MiB, read from the calls the engine
  makes), its **floor** (its stores at the attachment rate, its threads at the launch rate, its fixed
  cost; and the ceiling were every bound byte moved), its gain (at most, and at least) and its source.
  A compute pass that sets several programs is their time together, never one shader's: the steps of
  a compute run (`ComputeRun`: the temporal pass's, up to nine from the nearest velocity to the resolve)
  dispatch in one pass timed under its first step's label, and each binding counts once though
  several steps read it, so its row rules nothing out, explains nothing and says to time the steps
  apart (`BENCH_SPLIT_DISPATCH=1`) before one is dissected;
- the machine's limits, measured once per adapter and kept in `~/.trillion3d/machine/` beside the
  bench lock, shared by every checkout (`--recalibrate` measures again, in the first play only; a
  machine measured while the GPU is busy with others serves its run and is not kept): read, write,
  texture and attachment GB/s, threads a ms, the cost of a pass, a dispatch and a barrier;
- the frames **held empty** by answer (the engine's `FrameMetrics.heldOn`: a compile, a target
  grant in flight or refused, …), per play, and the **programs asked** during the segment (the
  pipelines the engine asked the device, their labels in the segment's detail). A frame held empty
  is paced at the display's period on the wall clock, as a browser calls frames, so a short wait
  holds a few frames, never a whole segment. A segment with any is marked `HELD EMPTY` and its
  times are struck through: not to be read;
- the CPU by step and function, the engine's counters, the hitches and the images. The bench's own
  probes (the encoding read, the timers) cost the main thread about a millisecond a frame on the bench
  scene (25.4 ms against 23.8–25.1 before them): read the main-thread figure as an upper bound, the
  GPU's as exact.
