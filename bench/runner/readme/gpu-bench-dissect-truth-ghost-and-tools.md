# The GPU bench on Dawn: overlapped passes, dissect, truth images, ghost measure and tools

Part of [Benchmarks and measurement](../README.md).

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
[docs/TESTS.md](../../../docs/TESTS.md#gpu-proofs-on-dawn).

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
    node bench/dawn/laws/cook.ts world <count> | world-hlod <count> | object
    node bench/dawn/laws/table.ts <law> <report.json>…
    node bench/dawn/model/run.ts <report.json> --machine <machine.json> [--segment <name>]
    node bench/dawn/costs/anisotropyCost.ts [--anisotropy 1,16] [--images 240] [--width 1920] [--height 1080]
    node bench/dawn/costs/waterCost.ts [--runs 4] [--frames 120] [--compare-engine-root <checkout>]
    node bench/dawn/costs/thinWaterCost.ts [--width 1920] [--height 1080] [--series 2] [--rounds 4] [--warmup 20] [--images 40]

- **The scale laws** (`laws/`): how the frame grows with the world's objects, the runtime, the pixels,
  the lights and the distance. `sweep.ts` runs each point of a law (`laws/points.ts`) as a bench run of
  one generated scene family (`laws/world.html`) and prints the law's table, per point the frame, the
  passes and the counters, per column the exponent it grows with. `cook.ts` makes the scenes first with
  this checkout's native compiler (`.mesure/out/law-scenes/`, deleted once the numbers are reported);
  `table.ts` prints a table again from its points' merged reports. The `world-hlod` law runs the same
  worlds compiled with HLOD layers sized to them (`laws/layers.ts`), scenes of its own beside the
  `world` law's: its table adds the bytes of the world graph its actors stand for and those read
  (`worldGraphBytes`, `worldGraphReadBytes`) and, read off the cache (`laws/graphWeight.ts`), its
  cells, its clusters, its heaviest cell and, apart, the scene-table bytes its actors wear.
- **The cost model** (`model/`): `run.ts` sets a measured frame (a bench report) against the floor of
  each pass on this machine's measured rates and ranks the passes by the milliseconds above their
  floor. The shares no counter holds (covered pixels, shadowed lights, rough reflection, placements)
  are given as flags, and a share too large only lowers a floor.
- **Single costs**: `anisotropyCost.ts` draws a floor with detail at every texel at a grazing angle per
  anisotropy and prints the p50 GPU time of its images; `waterCost.ts` reads the water's cost with and
  without it (`tests/gpu/water/waterCostPage.ts`), raw evidence, never a verdict; `thinWaterCost.ts`
  times every pass of an image of thin water on 1/16, 1/4 and all of the view, out of view and with no
  water (`tests/gpu/water/thinWaterCostPage.ts`), each time the tenth percentile of its images.
