# Benchmarks and measurement

Two benches, one per question:

- **Frame time: the GPU bench on Dawn** (`bench/dawn/`). The engine draws a scene page in Node on this
  machine's GPU through Dawn, the WebGPU implementation Chrome runs, with no browser, playing a
  scenario identical frame for frame. It is the one bench that times, and its `--ab` the one that
  compares two checkouts' times, or one setting's two values inside one play.
- **Images: the Chrome harness** (`bench/runner/`, this folder). Playwright drives Chrome: the
  engine's image proofs, the screen error of what is drawn, and the published reports. It reads no
  time. A headless run opens Playwright's Chrome for Testing, installed by
  `pnpm exec playwright install chromium`, and a visible one the system Chrome: the system Chrome
  launched headless was seen ending on a SIGTERM sent from outside the run about 31 s in (#1635).
  The channel is chosen in `harness/chrome.ts` alone.
- **Cadence: a site page in Chrome** (`bench/runner/sitePlay/`). An example page of the site played
  in the system's Chrome on the real display, its numbers read off the engine's own stats panel: the
  frame interval a viewer sees, which the bench's virtual clock cannot give
  ([Site pages in Chrome](#site-pages-in-chrome)).

The measurement rules (same input and budgets, `null` for the unmeasured, CPU and GPU never added):
[CONTRIBUTING.md](../../CONTRIBUTING.md#measure-before-optimising). The CPU benchmarks of
`bench/perf/` (`pnpm run perf:all`): [docs/TESTS.md](../../docs/TESTS.md#performance-benchmarks).

## The GPU bench on Dawn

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
in the checkout: its packages, the bench's kit and the scale laws' world are exported out of git
(`git archive`, no checkout made, `bench/dawn/page/engineRoot.ts` `benchEngine`, the one exporter the
site play shares) into `.mesure/engine/<pid>-<ref>/` (the ref as named, `HEAD~2` as `HEAD-2`),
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
compiled aside still holding frames. A ghost run's worlds play on the engine's deterministic mode,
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

**Overlapped passes.** The GPU runs passes together where nothing orders them: the shadow projection
runs beside the reflections' clear and scene passes. The bench books a stretch two passes share to the
one encoded first (`passes/passSpans.ts`, the engine's own rule), so the booked times add up to the
frame but a later pass's work sits in an earlier row: the projection books 0.00 ms while its own span
reads 2 ms and more, and the reflections' row books that time. The `booked` columns are the ones older
reports printed (`work`); a pass is `misread` when its own span exceeds its booked time by more than
20 % of it (`span ≠ booked`: an earlier pass holds its time, or none does: it ran in an idle an
earlier end left) or when more than 20 % of its span ran beside other passes (`shared`: its time may
hold theirs). Neither number is the pass alone: an own span is stretched by whatever shares the GPU,
an upper bound. Size a lead on a row that is not misread, or on a segment where the pass runs alone,
its own span equal to its booked time and nothing shared (on the bistro street no segment does it for
the projection: even where it is booked its whole span, 97 % of that span is shared); a misread row's
floor, gain and cause are read on a time that is not its own. The split modes (`BENCH_SPLIT`, each
step of a compute run its own timed pass; `BENCH_SPLIT_DISPATCH`, each dispatch its own pass) cut a
pass into steps read in the same columns, but never stop two passes from overlapping, and each cut
adds a pass's launch: they give the shares of the steps inside a pass, never its cost. No mode runs the passes one at a time.

`--dissect <pass>` takes a pass's shader apart by itself: a shader holds `// @cut <name> keep:
<statement>` lines (`bench/dawn/passes/shaderCuts.ts`); the bench makes one variant per cut, in
memory, stopped there, plays each on the frame, and tells the cost of each step between two plays of
the shader whole (their drift is the noise floor). Each play plays the run's scenario up to the
segment dissected (`--dissect-segment`, else its first measured one), the segments before it
unmeasured — a game's Play pressed and its film skipped, as the run plays them —, a cut shader
running from the moment the engine makes it, that way in included (the report says what a step may
then count beside the code); the first, which
lists the pass's shaders, alone takes `--recalibrate`, and every play after it draws at the quality
levels it ran at (`BENCH_QUALITY_GROUPS`), never at a hardware benchmark of its own, and, under
`--scale page`, at the render scale it drew at most, fixed — a variant steering its own would draw
more pixels where a cut saves time, and hide part of the saving. It cuts the
module the pass sets most; where the pass runs several kernels, each with its own cuts, `--dissect-cut <cut>` cuts the one whose cuts
hold that name (the one set most of those), refused by name where none does (`BENCH_DISSECT_CUT`,
the modules' cuts said). Each play is a fresh process that opens the page and plays the way in: on a
site page some ten minutes, and a dissect of `n` cuts plays `2n + 2` of them (the listing, the
shader whole, then each cut and the whole after it) — over an hour and a half for four cuts. Each
play's numbers are printed as it ends (`dissect: cut <name> played: …`), so a run stopped early
keeps what it measured. `--ab` plays two engines — checkouts or commits —
on the bench's own page, alternating A B / B A for the rounds, and gives the mean difference with its 95 % interval
and a verdict: gain, loss, or noise. A round where either side held a frame of a segment empty (its
report's `HELD EMPTY`) gives that segment no time: the round is left out of its verdict, and its
row's `rounds` column says the rounds read of those played and the plays of each side that held
(`2 of 3 (B held 1)`); so does a play that read none of the segment's frames whole (`B no whole
frame 1`, its doubts say why), and a play that drew none of it, its still image held (`B drew none
1`); fewer than two rounds read, the segment has no verdict. `--ab <setting>` flips one setting of
the world's families (`packages/sdk-core/src/runtime/settingFamilies.ts`; a switch named alone goes
from its value to the opposite) inside one play of the `--engine` checkout (`bench/dawn/runs/abPlay.ts`): one load, one
untimed lap a side over the scenario's moving segments, then `--ab-rounds` rounds of timed laps A B B
A, each begun once the engine calls the view settled; B − A is weighed against the noise floor the
laps of one side show in the same play. A lap's segment the GPU ran slower on every pass than its
best (the median of its passes over their fastest, past ×1.25) is played again, three tries at most,
and left out of the verdict where it stays so; one that held a frame empty, drew none or read none
whole is left out too, said by why. At each captured pose, the two sides' held images are compared
pixel by pixel. A setting's name that is also a checkout, or followed by one, is refused by name;
`--ab benchPlantCost=off,<pass label>` plants a known GPU cost into the passes so labelled, the
bench's own proof that the A/B finds a cost where it lies. `--world '<json>'` writes the world's
settings over the page's own once its script has run, before the warm-up, what they open anew
loaded at a standing clock — an object of the world's accessors (`{"indirectLight":{…}}`), each
setting checked to be its family's (`BENCH_WORLD_OVERRIDE`), a member with no setter refused
(`BENCH_SCENARIO`); a family written whole sets its other settings back to their level, so an
override names the page's own settings of that family it keeps (`bench/dawn/runs/worldOverride.ts`).
A side of `--ab` that is such an object is that override on the run's engine: `--ab '{}' '{…}'`
times the two in rounds, `--ab-images` plays each once with its images; an A/B is of two engines or
of two overrides, never a mix (`BENCH_AB`). The override is one variant of `BENCH_VARIANTS`' own
mechanism: a setting the session reads as it opens is refused (`BENCH_VARIANTS`, use
`BENCH_WORLD`), each written is read back, and what the world holds after is said. `--view
indirect-diffuse` draws every frame of the play in that view from its first
(`world.diagnostic.mode`, `bench/dawn/capture/views.ts`, `BENCH_VIEW` for one the engine draws
not), each capture read from the frame the play drew, at the scenario's planned frames (`shots`)
as a ghost run takes them: a capture draws no frame of its own, and several views are several
runs, each reaching the same instants. It is refused with a ghost run, a timed A/B without its
images, a dissect, a CPU profile, `--no-capture` and a path at a rate of its own. The override and
the view are said on the run's first lines and in its report (`What the plays read`). The proofs,
their discovery rule and what is excluded:
[docs/TESTS.md](../../docs/TESTS.md#gpu-proofs-on-dawn).

**Truth images** (`bench/dawn/truth/`). `--truth` plays the scenario once on its page in the engine's
reference mode (`docs/sdk/captures-and-image-checks.md`) at the preset and the maxima of
`truth/settings.ts`, 16 samples a pixel, render scale 1: at each camera a segment captures (its last
frame, or each shot of a parity path) the clock stands, the view holds, and the reference is written as
that camera's PNG with a record of the page, the scenario's digest, the display, the switches, the
commit and the seconds it took, under `.mesure/truth/<page>-<scenario>/<commit>` (kept: it is never
under `.mesure/out`). A camera the engine refuses by name within the bounds of `settings.ts` (a view
that does not hold, `REFERENCE_NOT_HELD`; samples past their 600 s, `REFERENCE_SAMPLE_NOT_DRAWN`;
shadows coarser than asked, `REFERENCE_SHADOWS_REDUCED`) is listed under the report's "Truths refused",
its image and record of an older run taken out of the folder, and the play goes on to the next camera;
any other failure (a capture busy, a canvas resized) ends the play by name. `--truth-from <dir>` reads those
truths before any play, refuses one drawn for another page, scenario, display or switches, and reports
per camera the mean LDR-FLIP of each play against its truth, their median and the spread between plays
(the A/A spread a change must pass; n/a with one play), beside the truth's commit: judge a change
against the truth of its base commit, drawn on the same display and `--features-off`.

**The ghost measure** (#1598: `bench/dawn/runs/shots.ts`, `report/ghostRun.ts`, the judge
`bench/dawn/ghost/`): how much the live image keeps a memory of what moved. A path is played twice at
a fixed step and seed. `--ghost` plays it once in the engine's reference mode at the play's own
quality (`BENCH_QUALITY`, required by every ghost run, so the two plays draw one level) and settings
(`BENCH_WORLD`), render scale 1, 64 samples a pixel, no history of the image: at each frame its plan
captures, the world stands and the reference of that instant is written with its record — the
world's poses (`capture/poses.ts`), the camera, and at each window's first frame and the one before
it the engine's opaque depth in metres (`capture/depth.ts`, read from its target at 32 bits, no
engine change) — under `.mesure/ghost/<page>-<scenario>/<display>/<commit>`, kept and reused by
every later live play of the path on that display. `--ghost-from <dir>` plays it live
(`--repeat`, `--scale page`) and holds each captured frame to the reference of the same instant;
`--ghost-aa` holds two live plays to each other. A path is a scenario (`bench/dawn/runs/ghost/`,
the mission's eight): a page's control pressed by its name at a frame (`press`: the page's own
code runs, `bench/kit/controls.ts`), a camera turned (`camera.turns`), a still view whose world's
clock stands (`stand`, its frames captured each, never held to a reference) settled then captured
at the path's start and end, and the moving segment's plan (`shots`): windows of ten frames — the
one before a disocclusion, its own and the eight after — and one frame every so many, both
overridden by `--ghost-windows` and `--ghost-every`. A reference costs about
`(H + 64) · t₁ + r` (the frames the view takes to hold, its samples, one frame's time at scale 1,
the read back): the plans hold some 45 a path, about a quarter of an hour at 3131 × 2107; each
record says its `framesToHold` and seconds. The run refuses a play whose world differs from the
reference's or the first play's at any capture (`BENCH_GHOST_POSES`): the bench's proof it plays a
path the same twice, the physics worker included. A reference is the instant it is taken at: its
capture draws no frame of the world, and the reference play says each capture's poses before and
after it, ending by name where they differ (`BENCH_TRUTH_MOVED`). Beside a path's thresholds its
anchor (`bench/dawn/runs/ghost/<page>-<path>.anchor.json`, `bench/dawn/report/ghostAnchor.ts`)
keeps the look of its first, middle and last instants — a 48 × 32 grid of the references' mean
colour, display-referred — and what the engine drew there (its census: the scene's nodes, what the
world could not draw — `world.diagnostic.refused`, a session refused at its opening —, clusters,
triangles, pages, transparents, lights, draw calls, tiles, and the tiles and pages it could not
hold). Every ghost run first ends by name where its world could not draw what the anchor's drew,
anything where the path has none (`BENCH_WORLD_REFUSED`, as do a `--view` play and an A/B whose world
could not draw anything), then holds the images it judges by to it — the references it reads or
draws, an A/A's first play by its look and the census words no scale moves —: past 2 % of the cells moved by more than 8
levels, a mean shifted by 2.5 % (an exposure 10 % off), or a census word moved, the run ends
(`BENCH_GHOST_ANCHOR`), naming the instant, the share, the worst cell and the words, the two grids
and their difference written side by side. The run that sets the thresholds writes it; a change of
look is anchored again by `--ghost-from <refs> --ghost-anchor write` alone, which plays nothing and
says what moved; a path with none says so in its first lines and the report's title, which leads
with the anchor's verdict. Every segment's row says the scene drawn (nodes · clusters · triangles
· could not draw), and an A/B says each side's census by segment, ending where they differ
(`BENCH_AB_CENSUS`). A live play may live several
display intervals a frame (`--step-ms 25`, the page's real spacing; a whole number of 8.33 ms): it
draws every third of the scenario's frames, the same instants — the scenario is written in the
display's frames —, captures the plan's instants that fall on them, named by their instant, and is
judged against the references of those instants, a reference having no history; references are
drawn at the display's step alone, and the report says the step. Once the live plays are over, the
run prints `[bench] plays over: …` and judges on the CPU's threads, the bench lock held until the
judge ends — a measure waiting for it would run on a loaded CPU — (`bench/dawn/ghost/judgePool.ts`,
every core but one, as many as half the memory holds, `BENCH_JUDGE_THREADS` to say fewer), each
capture's pictures decoded and read by LDR-FLIP once,
its reference once for every play, its mask once, the numbers the same bit for bit on any count of
threads, each capture said as it is judged (`[bench] ghost judged <shot>, <k> of <n>, …`). The
report's ghost section gives, per frame, the LDR-FLIP mean, 95th percentile and worst pixel against
the reference and the mean inside the mask
of what the frame uncovered (window's first frame); per path, `frame.<n>.<mean|p95|worst>` spreads
over the frames, `window.<mean|worst>.<k>` the error inside each window's mask k frames later, the
still views' `still.over<3|10|25>` (share of pixels whose second difference passes those levels);
each number per play, its median and spread; the first play's four worst frames kept as pictures
(live, reference, error on a fixed scale, mask) beside the report; the A/A floor, what two plays of
one path differ by (0 expected): each capture of a play past the first held to the first play's as
a live image to its reference, its differing pixels and the mean and 95th percentile of its image
error, then over every capture their mean and their largest with the capture and play it is at, the
captures that differ most listed — an error under the floor is no measure. The medians are held to
the path's thresholds
(`bench/dawn/runs/ghost/<page>-<scenario>.thresholds.json`), set by its first judged run, then
failing the run by name where passed; `--ghost-tighten` lowers them to a better run, never raises.

The tools beside it, each a command of its own under the same lock:

    node bench/dawn/laws/sweep.ts <law>[,<law>…] [--repeat 1] [--only <x,…>] [-- <run options>]
    node bench/dawn/laws/cook.ts world <count> | object
    node bench/dawn/laws/table.ts <law> <report.json>…
    node bench/dawn/model/run.ts <report.json> --machine <machine.json> [--segment <name>]
    node bench/dawn/costs/anisotropyCost.ts [--anisotropy 1,16] [--images 240] [--width 1920] [--height 1080]
    node bench/dawn/costs/waterCost.ts [--runs 4] [--frames 120] [--compare-engine-root <checkout>]

- **The scale laws** (`laws/`): how the frame grows with the world's objects, the runtime, the pixels,
  the lights and the distance. `sweep.ts` runs each point of a law (`laws/points.ts`) as a bench run of
  one generated scene family (`laws/world.html`) and prints the law's table, per point the frame, the
  passes and the counters, per column the exponent it grows with. `cook.ts` makes the scenes first with
  this checkout's native compiler (`.mesure/out/law-scenes/`, deleted once the numbers are reported);
  `table.ts` prints a table again from its points' merged reports.
- **The cost model** (`model/`): `run.ts` sets a measured frame (a bench report) against the floor of
  each pass on this machine's measured rates and ranks the passes by the milliseconds above their
  floor. The shares no counter holds (covered pixels, shadowed lights, rough reflection, placements)
  are given as flags, and a share too large only lowers a floor.
- **Single costs**: `anisotropyCost.ts` draws a floor with detail at every texel at a grazing angle per
  anisotropy and prints the p50 GPU time of its images; `waterCost.ts` reads the water's cost with and
  without it (`tests/gpu/water/waterCostPage.ts`), raw evidence, never a verdict.

## The Chrome harness

One command, no server to start by hand: Playwright and esbuild are development dependencies, Chrome
is the system browser, assets live under `.mesure/assets/` ([Assets](#assets)).

    node bench/runner/bench.ts --engine webgpu --before <git-ref|dist> --after <git-ref|dist> \
         --views overview,ground,street --images 60 --pixelError 0,1

A flag a command never reads (misspelt, or naming a side the run does not measure) stops it with
`unknown flag: --<name>` before any build or browser. The run reads no time: a frame's cost, and the
comparison of two builds' times, are the GPU bench's (`bench/dawn/`).

### Flags

`<side>` is `before` or `after`. Chromium flags come from the engine (`harness/sideOptions.ts`).

| Flag                                                                   | Default                                 | Effect                                                                                                                                                                                           |
| ---------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--engine`                                                             | `webgpu`                                | `webgpu` (webgpu-page-raster, the engine)                                                                                                                                                        |
| `--engine-<side>`                                                      | `--engine`                              | per-side engine, from the same set                                                                                                                                                               |
| `--before` / `--after`                                                 | none / `dist/`                          | a built `dist/` or a git ref; without `--before` one side is measured                                                                                                                            |
| `--scene <name>`                                                       | from the cache, else `sponza`           | any compiled folder of `.mesure/assets/`; sets each side's cache. `fluids`: no cache, an ocean, 100 floating bodies, 20 fires, 5 smoke volumes built through the public API (`fluids/fluids.ts`) |
| `--cache-<side>`                                                       | the scene's cache                       | a compiled cache (`native/full`), to compare two compilers on one scene                                                                                                                          |
| `--resources <dir>`                                                    | none                                    | glTF resources mounted under `/assets/`; without it, un-based caches yield 404 textures                                                                                                          |
| `--views`                                                              | `overview,ground,street`                | among `overview`, `ground`, `street`, `detail` (`trajectory/poses.ts`)¹                                                                                                                          |
| `--images` / `--warmup`                                                | 60 / 8                                  | measured and warmup frames                                                                                                                                                                       |
| `--pixelError`                                                         | `0`                                     | a list of screen-error thresholds                                                                                                                                                                |
| `--width` / `--height` / `--dpr`                                       | 1280 / 720 / 1                          | CSS viewport; `--dpr 2` renders twice the pixels per axis                                                                                                                                        |
| `--out` / `--port`                                                     | `.mesure/out/<engine>-<timestamp>/` / 0 | output directory, server port                                                                                                                                                                    |
| `--bounce on\|off`                                                     | `off`                                   | bounce lighting                                                                                                                                                                                  |
| `--texture-budget <ms>`                                                | engine's 1.0 ms                         | CPU ms a frame may copy texture tiles; read on a cold traversal (`--warmup 0 --moving-camera`)                                                                                                   |
| `--compression[-<side>] auto\|bc7\|astc\|none`                         | `auto`                                  | block family of the WebGPU texture pools²                                                                                                                                                        |
| `--antialiasing off\|low\|medium\|high\|max`                           | the scene's level, else `max`           | TAA level: `off` no jitter nor accumulation, `on` = `max`                                                                                                                                        |
| `--scale[-<side>] <s>`                                                 | display                                 | WebGPU frame drawn at `s` per axis, reconstructed by the temporal resolve; below 1 needs `webgpu` and TAA                                                                                        |
| `--reference`                                                          | off                                     | class-2 image proof against the [reference image](#reference-images)³                                                                                                                            |
| `--lights N`                                                           | 0                                       | contract point lights (`lighting/lamps.ts`); without `--lights` or `--sun` the engine renders unlit albedo                                                                                       |
| `--shadows on\|off` / `--moving-light` / `--intensity N` / `--range F` | `on` / off / 40 / 0.75                  | shadow casting; the first light circles; light intensity; each light's range in grid cells                                                                                                       |
| `--sun`                                                                | off                                     | directional sun with its paged shadow maps                                                                                                                                                       |
| `--file-lights on\|off`                                                | `on`                                    | the source file's own lights                                                                                                                                                                     |
| `--moving-node <node>` / `--moving-node-radius`                        | none / 1                                | a named node circles each frame                                                                                                                                                                  |
| `--moving-camera`                                                      | off                                     | the pose advances one trajectory step per measured frame⁴                                                                                                                                        |
| `--instances N`                                                        | 1                                       | 1, 4, 9 or 12 grid copies; "geometry (MB)" = page cache plus vertex buffers                                                                                                                      |
| `--isolation on\|off`                                                  | `off`                                   | COOP/COEP on the harness server: a cross-origin isolated page                                                                                                                                    |
| `--variant[-<side>]`                                                   | none                                    | a diagnostic variant                                                                                                                                                                             |
| `--gaze-network`                                                       | off                                     | counts the bytes Chrome transferred instead of timing ([gaze/GAZE_NETWORK.md](gaze/GAZE_NETWORK.md))                                                                                             |
| `--visible`                                                            | off                                     | a real window; headless caps display at 60 Hz on macOS                                                                                                                                           |
| `--geometry-pool` / `--texture-pool <MiB>`                             | 512 MiB each                            | [Measuring another scene](#measuring-another-scene)                                                                                                                                              |

1. Eye-level views walk the model's street, read off its cooked `physics.json` column by column
   (ground, nearest wall at eye height, open sky): the roomiest open-sky column is the street
   (`street/street.ts`). Without `physics.json` or a street, `bounds.noStreet` is reported and the walk
   takes the box centre (`boxStreet`). Other views fly one eye above the top.
2. `auto` takes the first family the device samples (BC before ASTC 4×4) that the cache holds; `none`
   keeps RGBA8 (a lossless "before"); `bc7`/`astc` fall back to RGBA8 by name without device support.
   `--compression-before none --compression-after bc7` on one `dist/` measures the family alone; the
   summary names the family held (`texturePoolFormat`).
3. `references/imageDiff.ts::referenceDiff`: mean and 99.9th-percentile channel error and mean
   LDR-FLIP, under `series[].referenceDiff` and in `resume.md`. The run stops by name on a missing
   reference, another pose or image setting, a moving camera or light, a reference drawn from
   uncommitted changes, or an image other than its `reference.json` names.
4. Separates a still scene from a moving camera and is the only way to see selection cost: on a fixed
   pose what is retained is free. The cut hash may differ between sides with no image change
   (asynchronous readback, one frame late).

Every run first probes browser limits (`harness/limits.ts`): the WebGPU adapter's limits past the
defaults (`limits` in `measure.json`). How the shadow maps are drawn:
[docs/SHADOWS.md](../../docs/SHADOWS.md).

## Outputs

In `--out` (gitignored): `measure.json`, `resume.md`, and per view, threshold and side `.png`,
`.coupe.txt` and a metrics line (selected and unrendered triangles, the cut's occlusion counts,
selection hash, page budget), plus the A/A check (a side run twice) and the before/after image delta
per channel. A capture whose every pixel is RGB 0 is refused by name (`black-capture`, exit code 1):
its deltas read "black capture", never 0 px. `null` means unmeasured, never inferred.

### Triangle counters

All read on **one frame**, the measured loop's last (`series[].sides[].recordedFrame`).

| Counter                   | Meaning                                                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `selectedTriangles`       | the frame's cluster cut, past its frustum and both its occlusion passes; `null` without a cut                                                                                      |
| `drawnTriangles`          | `selectedTriangles`: the cut's drawn list is taken after both its occlusion passes                                                                                                 |
| `coverage` (`resume.md`)  | `selectedTriangles − drawnTriangles − uncoveredTriangles`: zero expected                                                                                                           |
| `submittedTriangles`      | GPU count of the opaque raster pass; `null` while a GPU cut's readback is pending                                                                                                  |
| `totalSubmittedTriangles` | the same with transparent passes; `null` under `--moving-camera`, where the readback never returns                                                                                 |
| `frameHeld`               | the frame was held (scene unchanged, no temporal pass running; the bench draws a converged temporal view, `drawConverged`): zero clusters drawn is a record, not a missing reading |
| `uncoveredTriangles`      | cut triangles with no resident page and no covering ancestor, a hole: zero is the only valid value                                                                                 |
| `occlusion`               | `occluded`, what the cut's main pass held for its post pass, then `postHidden`, what the post pass hid again; `null` without a GPU cut                                             |

**GPU memory** (`series[].sides[].metrics`): allocated VRAM per side and view as registered by the
device wrapper, in three categories (texture atlas, geometry pool, render targets) and the top labelled
allocations (`metrics.gpuAllocatedByLabel`).

The capture is taken on a **still pose**: its pages awaited, the pose renders 64 frames (the temporal
pass runs every frame and never holds, its jitter moving the image each frame), fewer where a view
without it holds earlier (`calmPose`, `harness/measurePage.ts`; `settleFrames` gives the count). Each
series runs in a fresh page closed right after.

## Assets

The harness serves `.mesure/assets/` (gitignored; `TRILLION3D_ASSETS` points elsewhere) under
`/benchmark-assets/`. A scene is `<scene>/`, source glTF and images as published, never written, and
`<scene>-derived/`, the compiled cache (`native/full/manifest.json`):

    pnpm run build && pnpm run build:native
    node bench/runner/assets/assets.ts                 # everything
    node bench/runner/assets/assets.ts --only sponza   # one scene, both steps
    node bench/runner/assets/assets.ts --list          # what each model is kept for

It fetches the fourteen models of `assets/assetsCatalogue.ts` from
[KhronosGroup/glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) (one sparse,
blobless, depth-one clone) into `.mesure/assets/<kebab-name>/`, then compiles each scene with the
repository's compiler: scope `full`, budget 150 000 triangles, `qem-endpoints`. Both steps are
idempotent; delete a `<scene>-derived/` folder to rebuild. Workers are every core
`os.availableParallelism()` reports and the RAM admission budget half of `os.totalmem()`. The
reference scenes are `sponza` (the cut, the sun, its shadows) and `normal-tangent-mirror-test`
(mirrored texture coordinates); each other model proves one thing (`--list`).

Generated scenes:

    node bench/runner/scenes/facade.ts --seed 7 [--triangles 300000]
    node bench/runner/assets/assets.ts --only facade-7
    node bench/runner/scenes/aerial.ts --seed 410 [--props 3600] [--lamps 600]
    node bench/runner/assets/assets.ts --only aerial-410

- **facade**: a block of walls whose texture coordinates are laid out three ways (one island per wall,
  per window, mirrored halves) over a checkerboard naming each cell in digits, so a one-cell slide
  shows. The seed draws plan, storeys, pierced bays and the triangle count.
- **aerial**: an open world's pattern cooked in seconds: rolling ground in tiles, props written once
  and placed by thousands of nodes, tens of millions of instanced triangles on a source of a few
  hundred thousand, street lamps as `KHR_lights_punctual` point lights.

The cache fingerprint is `key` in `manifest.json`, recorded in `measure.json`: comparisons need equal
keys.

## Reference images

The image a rendering technique is held to ([CONTRIBUTING.md](../../CONTRIBUTING.md#image-and-fidelity),
class 2) is drawn by the engine in its reference mode
(`packages/sdk-browser/src/frame/reference/referenceMode.ts`,
`openMeasuredWorld(canvas, { reference: true })`): render scale 1, no temporal reuse, the view held on
its converged image (lighting histories, exposure), shadows at the level they ask (a shrunk or
coarsened page pool refuses the capture), then whole frames of the still view, 8 × 8 samples per
pixel by default, each jittered by an offset of the Hammersley set, their light summed before the
display, which is drawn once on the mean (exposure, bloom, tone curve).

    pnpm run build && node bench/runner/references/reference.ts [--scene sponza,facade-7] [--references <dir>]

Each scene's views at 1728 × 1117 CSS, DPR 2, sun and bounce on the WebGPU engine
(`references/referenceStore.ts::REFERENCE_ARGS`; a later bench flag wins) go to
`.mesure/references/<scene>/<view>.png`, off git, recorded in git by
`bench/references/<scene>/reference.json`: the engine commit, the command, a dirty tree or not, image
settings, supersampling, approximations switched off, and per view its pose, pixel SHA-256 and frames
to hold. `bench.ts --reference` refuses an absent image or other pixels: redraw at that commit.
`--references <dir>` writes elsewhere.

## Navigation image regression proof

    node bench/runner/trajectory/trajectory.ts --scene sponza --cache .mesure/assets/sponza-derived \
      --before <baseline>/dist --after dist --out .mesure/out/<name>

Replays the whole versioned camera path without timings. `--before` is the golden baseline, never
replaced by the candidate; both sides share cache, poses, resolution, error threshold, budgets and
compression; `trajectory.json` records build hashes, asset identity, browser version, settings and
path version beside the PNGs. The output directory must be new and under `.mesure/out/`.

Default: every pose, checkpoints every 60 (`--checkpoint-every`, at most 32 checkpoints) and at the
last; `--images` shortens a diagnosis. Each checkpoint resets the temporal history (a view cut) and
renders a whole number of the jitter's phase cycles, 64 frames at least, so every capture lands on the
same phase of the same history; every render is checked for coverage and streaming errors. The
baseline runs twice: only exact, non-black 0 px A/A images become goldens. Missing captures, page or
GPU errors, holes, no drawn geometry and unstable goldens fail; one changed pixel after convergence is
a regression. A difference gone after convergence is reported `transient`, with arrival page counters
and settling frames. `--scene` and `--cache` pick another scene than Sponza; a missing cache fails.

## Measuring another scene

The harness is scene-agnostic: pose bounds come from the page model's bounds.

1. **Compile the glTF** ([Assets](#assets)) to `<name>-derived/`, under `.mesure/assets/` or
   elsewhere, gitignored.
2. **Name the cache for both sides**: `--cache-before <dir>`, `--cache-after <dir>`.
3. **Mount resources**: `--resources <dir>`, else 404 textures; caches with an absolute
   `resourceBaseUrl` fetch from it.

`--geometry-pool <MiB>` (pages) and `--texture-pool <MiB>` (tiles), 512 MiB each by default, match the
engine's byte budgets; extremes are logged as `geometryPool.bound`, `geometryPool.saturated`,
`coverageBudgetLimited`, `textureTilesRefused`. `--max-pages` is a page cap for test scenes. All are
recorded; comparisons need equal pools.

In-session changes, as an application slider (`explorer.setMemoryBudgets`):
`--geometry-pool-live <MiB>` and `--texture-pool-live <MiB>` resize after warmup and log the response
(`series[].sides[].liveTuning`) and the frames to recover the held pose (`recoveryFrames`);
`--warmup 60` fills pools first. `--texture-pool-live <n>%` derives the budget from the scene
(`harness/poolFill.ts`): twice n % of the texture bytes the settled pose holds; the engine raises a
smaller budget to one layer per lane. Compare sides at the absolute MiB the summary printed. The
drawable-page tables grow in place for a larger geometry pool.

## Single measures

    node bench/runner/counts/pageQuantization.ts <cache>/native/full

The positions and normals of decoded pages ([docs/FORMAT.md](../../docs/FORMAT.md)) against the
`source.bin` floats, corner by corner: largest and mean position gap, normal angle.

    TRILLION3D_ASSETS=<assets> node bench/runner/screenError/screenError.ts --scene sponza \
      --poses bench|orbit|terrain [--pixel-errors 0,1] [--out <dir>]

The screen error of what the engine draws against the source glTF, both directions, counting only
in-frustum points no drawn surface hides, at 1728×1117, DPR 2, through the engine's triangle tree. A
row passes when the cut held, no browser error, both directions sampled and both maxima ≤
`pixelError + 0.1 px`; a failed or empty run exits nonzero. Run it with scenes cooked by the same
checkout. The compiler-side measure of quantization alone:
`packages/asset-compiler-rust/src/geometry_page/quant/screen/`.

    node bench/runner/lighting/lightTileIterations.ts [--width 1920] [--height 1080] [--views <names>]

A synthetic open city (`lighting/lightTileCity.ts`) ray-cast from five views; each covered pixel walks
its light-grid cell's list, built by the grid oracle (`bench/oracles/browser/gpuLightGridOracle.ts`):
lights listed, lights reaching the pixel, and `missed` (0 when lists stay image-exact). Untimed: its
cost table is a model, never a frame time.

**Deformation.** `a-character-that-walks`, `a-shape-that-morphs`, `a-crowd-of-characters` (`?count=1`,
10, 100) and `additive-poses` expose `deformationCase.world` and `setTime(seconds)`.

## Reports

Measurement, export and staging are separate; the report's format is the bench's (`bench/kit/report/`).

1. Run `node bench/runner/bench.ts … --out .mesure/out/<campaign>/<name>` once per run on a built
   engine; the export reads every `measure.json` under the campaign's folder.
2. Export: `node bench/runner/summary/summaryGlobal.ts --from .mesure/out/<campaign> --to
.mesure/out/<campaign>-report --id <campaign>` (defaults: `.mesure/out/global`,
   `<from>/report-data`, `current`).
3. Stage: `node bench/runner/report/publishReport.ts --from .mesure/out/<campaign>-report --to
<folder>` writes `reports/<id>/` there, replaces the campaign staged before and writes
   the catalogue; an ID already staged is refused. No deploy, no push.

`formatVersion: 1` holds runs and readings, original PNGs and public source JSON (no filesystem paths
or commands); null stays distinct from zero, timing methods stay apart, no GPU pass sum stands for a
frame, and no speedup verdict is drawn without repeated runs.

## Site pages in Chrome

    node bench/runner/sitePlay/sitePlay.ts --page <example> [--paths <step>,…] [--passes 3] [--warm 10]
         [--engine site|<checkout> [--dirty]|<commit>] [--reload] [--details] [--lock <file>] [--lang fr]
         [--width 1566 --height 1054 --dpr 2] [--turn <canvas heights>] [--timeout 1800]
         [--view <view>,… --series <everyMs>,<forMs> [--definition 720|native]]
         [--on-battery] [--alloc-gap <GB>|off] [--port 0] [--isolation on|off] [--site <dir>] [--out <dir>]

The frame cadence a viewer judges exists only in a browser on its display: the Dawn bench's clock is
virtual. This command plays one example page of the site (`<site>/dist/site/examples/<page>.html`,
the site's checkout `--site`, else `$TRILLION3D_SITE`, else `Trillion3D-Site` beside the main
checkout) in the system's Chrome, visible, in ONE tab sized to the boss's display by default (the
page's canvas fills its viewport: 1566 × 1054 CSS px at ratio 2), opened once with
`?workbench&lang=<lang>`: the stats panel opens on its why tab and publishes its instruments
(`window.__workbench`, the site's `site/examples/kit/stats.ts`). The details window is then open,
so the GPU is timed on every image, as when a viewer opens Details.

- **The engine.** `site` (the default) serves the site's built tree as it stands, read only. A
  checkout (`--engine <dir>`, refused with changed engine files unless `--dirty`) or a commit of this
  repository (read out of git, no worktree made) is played from a scratch tree under
  `.mesure/site-play/<stamp>/pages`: every entry of the built site linked, never copied, beside a
  `runtime/` built from that engine the site's way (`sitePlay/runtime.ts`: the pages' entries read
  in the site's `scripts/docs/build-runtime.ts`, the workers and resources from that engine's own
  lists, `scripts/build/workers.ts`, `build-bundle.ts` and `built-resources.ts` — an engine older
  than them is refused —, one flat folder, each worker standalone beside the pages; the portal is
  left out); removed at the end. The site's repository
  is never written, its `.engine` never repointed. The site must be built (`dist/site`).
- **The machine.** Refused on battery (`pmset -g batt`; `--on-battery` plays), or when the GPU
  driver's allocation passes its use by more than 24 GB (`ioreg`; `--alloc-gap <GB>|off`): this
  machine's driver wedged at 28 to 34 GB after device losses. The others' GPU use is read and
  printed, `DISTURBED` past 30 %. The bench's GPU lock and `--lock <file>` are held throughout and
  released on every exit; the page is served on a port of its own (4220, the site session's, is
  refused), cross-origin isolated as the site serves it.
- **Ready, warm.** The page is ready at the panel's own `ok` (mounted, no fault, its world drawn, its
  time reader reading, a window read: 3 minutes at most), then warmed 10 s (`--warm`).
- **Paths.** `--paths`, comma separated, each name once (default `idle`):
  `<control>[:<seconds>]` presses the page's control of that key, found by its label in the page's
  words (`examples/i18n/<lang>.json`), read 10 s by default; `<control>:moving` reads while the view
  moves, for a camera path whose length on the clock is its frames over the frame rate (a
  long-district path steps 1/60 s a frame), ended at the first panel window whose main images none
  moved (`viewMoved`), 300 s at most; `turn[:<seconds>]` turns the view a full turn in its first
  second by a pointer drag (one canvas height on an orbit, two on a person's head, in strokes that
  stay on the canvas with the pointer lock refused meanwhile; another camera needs `--turn <canvas
heights>`), read 2 s by default; `idle[:<seconds>]` does nothing;
  `set:<key>=<value>[+<key>=<value>…][:<seconds>]` gives the page's settings — a slider, a list, a
  toggle (`true` or `false` alone), a colour — those values in its panel, by their labels, each read
  back (`sitePlay/settings.ts`): a value its field does not hold as asked — a slider's clamped or
  rounded to its step, a colour the browser reads as black, a choice the list lacks — is refused by
  name, nothing given. It lets the regime take hold 4 s, then reads it 10 s by default; it is named
  by its settings (`gpuLoad=64+cpuLoad=8`). Before every path, the page's settings are put back to
  their values as the page loaded (read once a load), a `set` path's own over them, and let take
  hold 4 s where any changed: no path plays with what an earlier one gave — the `idle` of
  `set:cpuLoad=36,idle` is read with no script load —; the report says what each pass played with
  (`played`). Each path begins with the panel's reset (↺): its windows hold that path alone.
- **A chart.** `--chart <id>` plays the page of an engine chart (`bench/kit/charts/`, `chartPage.ts`)
  instead of an example: built over the runtime the play builds, under `engine-charts/` of its
  scratch tree, from this checkout's engine by default (`--engine <checkout>|<commit>` another; never
  the site's built tree, whose debug page draws the charts of the site's own bundle, not the chosen
  engine's). The cadence chart's proof is one play and its check,
  a `set` path each pair of the loads `CADENCE_LOADS` lists (`cadencePaths`, which the check's test
  holds the command to); the check refuses by name a report that proves nothing of the chart —
  another page's, a play that stopped, a path with no pass, a pair of loads no path plays, a pass
  under 30 images a second at a resolution the engine may not lower: its rule of a resolution at its
  floor under 30 reads the bounds of the resolution the report says the page asked, and the chart's
  page asks what a page of the site asks, no render scale — the engine's own, guarded: lowered
  toward the floor of `'auto'` under 30 images a second, read as `'auto'` is:

      node bench/runner/sitePlay/sitePlay.ts --chart cadence --passes 1 --paths \
        set:gpuLoad=0+cpuLoad=0,set:gpuLoad=0+cpuLoad=8,set:gpuLoad=0+cpuLoad=36,set:gpuLoad=64+cpuLoad=0,set:gpuLoad=64+cpuLoad=8,set:gpuLoad=64+cpuLoad=36,set:gpuLoad=256+cpuLoad=0,set:gpuLoad=256+cpuLoad=8,set:gpuLoad=256+cpuLoad=36
      node bench/runner/charts/cadenceCheck.ts .mesure/out/site-play/<stamp>-cadence.json

- **Passes.** Every path in turn, `--passes` times (3), all in the one page load (`--reload` loads the
  page again before each later pass). A device loss (`WEBGPU_LOST` on the console), a crash,
  `--timeout` or any refusal stops the play at once: what was read is written, the panel's report of
  that moment as `stopped.json`, the page never reloaded. The tab is parked on the server's blank
  page before Chrome closes.
- **Pictures.** `--view <view>,… --series <everyMs>,<forMs>`: after the timed passes, one pass per
  view, chosen in the panel's view list (a view the panel does not offer is refused before the first
  pass), each path played again with the panel's own series running from its start (a picture every
  `everyMs` for `forMs`, at `--definition`, 720 by default); the PNGs and their `index.json` under
  `<run>/pictures/pictures-<view>-<path>/`. `--passes 0` takes the pictures alone. A pass of pictures
  costs frames: its figures are no cadence reading.

The mission's pages (`<main>` the main checkout; `--engine .worktrees/<branch>` plays a branch):

    # long-district, its five camera paths, each read while it moves
    node bench/runner/sitePlay/sitePlay.ts --page long-district --lock <main>/.loop/gpu.lock \
      --paths forwardRun:moving,fastStrafe:moving,slowPan:moving,rotation:moving,highOrbit:moving
    # its view turned a full turn in a second, read 3 s
    node bench/runner/sitePlay/sitePlay.ts --page long-district --paths turn:3 --lock <main>/.loop/gpu.lock
    # ragdoll-wall-slide: a shove read 6 s; then the wall in five views during a shove
    node bench/runner/sitePlay/sitePlay.ts --page ragdoll-wall-slide --paths push:6 --lock <main>/.loop/gpu.lock
    node bench/runner/sitePlay/sitePlay.ts --page ragdoll-wall-slide --paths push:6 --passes 0 \
      --view shadows,taa-validity,taa-motion,indirect-diffuse,frame-difference --series 100,3000 \
      --lock <main>/.loop/gpu.lock
    # ragdoll-bump-and-sweep: its blow played by its `go` control
    node bench/runner/sitePlay/sitePlay.ts --page ragdoll-bump-and-sweep --paths go:6 --lock <main>/.loop/gpu.lock

**The report**, `.mesure/out/site-play/<stamp>-<page>.md` and `.json`, beside the folder
`<stamp>-<page>/`: the panel's JSON per path and pass (`pass<k>-<path>.json`, what its JSON button
saves), `stopped.json`, the pictures. The Markdown gives the setup (engine and its commit, site,
Chrome, display, machine), then **the levels** the play ran at: what the panel's report says its
world draws at (`quality`, schema `trillion3d-stats/3`: the preset, `auto` or `custom` included,
what the hardware benchmark found, each group's level, the resolution asked, the last image's size
and render scale), read as each path begins and as it ends, the reads set by set; under each set,
the Node bench's line that draws its levels, to paste before `node bench/dawn/run.ts …` — the level
most groups are at as `BENCH_QUALITY` (the coarsest among equals), the other groups over it in
`BENCH_QUALITY_GROUPS`, each group then at the browser's level whatever the benchmark finds in Node
(the bench's resolution stays its own: `--scale`, `--display`). The play prints these lines last
on its console; its JSON (`trillion3d-site-play/2`) holds each read's `quality` as it began and
ended, and the sets (`levels`, each with its `bench` line). Then per path a row per pass:

- `images read`: the images of the path, in the seconds read. A path's images are those drawn from
  its press to its end on the world's clock (`TimeImage.atMs`); the world's start on the page's clock
  is bounded from the panel's windows, so a path's edges are exact within a frame or two;
- `interval p50`, `p95`, `max`: the frame interval of the drawn images (a held image draws none);
  `images/s`: 1000 over the mean interval, as the panel says it;
- `GPU p50`, `GPU p95`, `CPU p50`, `CPU p95`: the images that measured them, side by side, never
  added;
- `limited by`: what the panel said limited the frame in each second of the path, counted over its
  windows (`frame.bound`: the GPU, the CPU, or what the loop counted leaving refreshes out);
  `refreshes`, `wait`: the panel's own rule over the whole path (`explainWindow`:
  refreshes of the median interval, the mean interval less the busier processor's mean);
- `kinds`: the images by verdict (drawn, still, held on an answer, …); `end read`: whether the panel's
  window holding the path's end landed (if not, its last images are missing);
- `median (spread)`: each figure's median over the passes and their spread, the lowest to the
  highest over the median. **REPLAY** flags a path whose interval median or 95th percentile spreads
  past 5 %: play it again before reading it;
- the levels of each set of passes (groups and resolution asked: another preset or benchmark that
  gives the same levels is one reading). Passes at different levels, or a pass whose levels changed
  while it played, are **REFUSED** by name (`SITE_PLAY_LEVELS`): no median, no spread, no replay
  flag — a level's change is never read as noise; the JSON's `across` is then `null`. An engine
  whose report holds no quality (`trillion3d-stats/2`) is compared as before, said **LEVELS
  UNREAD**;
- the fields beyond: every field of the panel's images and windows the play does not read by name
  (the pace's state, as the engine adds it), summarised per pass where it stands, by its path: a
  number's median, 95th percentile and sum over the pass's images or windows, a word's counts.
