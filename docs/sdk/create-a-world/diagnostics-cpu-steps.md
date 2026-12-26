# Diagnostics: the CPU step window

Part of [Create a world](../create-a-world.md).

`world.openCpuSteps()` opens a caller's own CPU step window: `read()` summarises the images filed
since it opened (or its last read) and opens it again, each step a `TimeStat` (`null` for a step no
image ran), `close()` stops it. It reads the bound rows the world's record of the frame's time files
(the time instrument's own), outside debug mode while open, and does not move `world.cpuSteps()`,
which reads the same rows: outside debug mode it holds the frames filed while a reader is open.
The stats module (`startStats(world, { parts, parent?, corner?, words?, worlds? })`, handle `stop`,
`ready`, `instruments`), opened through the world's stats switch (on while the panel shows, the
page's word before given back at `stop`; [modules.md](../modules.md)), reads `world.diagnostic.time` (one image in twelve) once a second for all its
times, each other world's too, and a step window for its `?profile` rows alone; each reader is open
only while reports ask for it, closed three seconds after the last (a hidden panel). With a panel it
files the world's frames from its start; the report made of them arrives with the panel's code (the
stats panel family, the diagnostics family fetched beside it), and a module with no panel downloads
neither and files nothing. The header's rate (`fps`) is never a mean: it is the last image shown's,
1000 over its real interval from the image shown before it (`rafIntervalMs`, the time
instrument's own `intervalMs`, summed over the images drawn since, a withheld one included),
written as each image is shown; none (`—`) while the window shows no image (`held`, `withheld`,
said by its tag). Every other figure — the header's ms and CPU · GPU, every summary line — is the
time window's, written four times a second. The panel is the one box of the instruments: the summary lines' hints
give each time's `n`, median, 95th percentile and ± bound, the median interval on the display's grid
(`p50 24.56 ms = 3 × 8.33 ms`), the frames held, the stutters, what bound the frame, the GPU samples
taken and given up and the two clocks' steps; a still view (no image drawn in the last second) says
so on its own line (`Still view`, `nothing drawn`). The last two lines give the pose of the camera
the image is seen through, as the page sets it: `Camera`, `camera.position` x y z in metres to a
centimetre, and `Rotation`, `camera.rotation` x y z in radians to a thousandth, its order beside
when not `XYZ`; paused, the pose the display froze on. The downloaded JSON (`camera`) and a snap's
report (`summary.camera`) keep every digit, so a pose seen is set back exactly. Every summary line is always laid out, one
without a value a dim dash (a time not measured, the still line while images are drawn), so the
open panel keeps its height whatever the frame; the header's tags share one
span that cuts what overflows it rather than wrap the header. Under the sparkline, on its time axis,
stands the strip of the main view's images: one slot between each two of the sparkline's points,
each image's cell under the point of its quarter second, coloured by verdict, a top mark on an
image the still pose's measurement forced, a foot mark on one naming a cause, with its legend;
pointing at a cell names that image and reads it in the details window's `Why` tab. Under the
summary, the controls: one form whose every row reads as a summary line, its label left and its
control right (a select, a switch, icons), its hint on the row, a thin line between its groups,
every row always laid out: one that does not apply here greyed, its control disabled and a dash in
its place. First the panel's own: `View`, every mode of `world.diagnostic.modes` (the render,
`beauty`, first on its own, then the others in groups, each under the words `viewGroup.<group>`:
geometry, materials, lighting, temporal antialiasing, shadow maps, surface atlas, probes, sampled
lights, hair, volumes, and `other` for a mode none holds; each mode named by the words
`view.<mode>`, its hint what it shows, the choice's title while on), written as a page writes it
(`world.diagnostic.mode = …`), a mode the engine does not offer here greyed (`not drawn here`, in
the panel's words) and one the world refused when asked greyed as refused; its list is read at the
start, when the viewer opens it (pointer or keyboard) and while the world offers no more than the
render; `Freeze culling`, a switch (`world.diagnostic.freeze`; greyed where the world has none).
Then `Systems`, folded until opened: a switch for each system of the
engine — the lights (`world.simpleLight.directLights`), the shadows, the bounce, the reflections, the
cube captures, the ambient occlusion, the fog and the subsurface scattering (their modules,
`world.modules`), the surface atlas (`world.surfaceAtlas.surfaceAtlasOn`), the temporal
antialiasing (`world.temporalAntialiasing`), the atmosphere and clouds and the light shafts
(`world.skyQuality`), the bloom, the motion blur and the depth of field (the effects module's
parts), the local exposure (`world.exposureSettings.localExposure`) and the traced translucency
(`world.reflections.rayTracedTranslucency`) —: off, it writes the system's off word at the page's
priority, so none of its passes is drawn; back on, it gives the page's own word back as the page
held it (none where it held none), and where the system still stands off — off by default, or held
off by the quality or the scene — writes its word on. Beside each switch, the GPU time its passes
took (the engine's timer by stage), a dash while the timer is off or they drew nothing; greyed where
the world lacks the switch, the light shafts' while the lights are off.
Then what is measured: `GPU timed` (`1 in 12`, the default, `1 in 3`, `every image`), `Measure
the still pose`, a switch
(`time.open({ drawStill: true })` while on),
`World` (`2/3`, greyed on a page of one world: the one chosen has its frames filed from then on
and every window started again on it). Then `Actions`, three icons named in their hints: pause the
display (a play while paused), reset the window, download the JSON; under them the readers' state,
a dim dash while it has nothing to say (else opening, an instrument missing or failed, a fault, a
world chosen that drew no frame yet). Each says in its hint what it does and costs. Last, the
`Details` button opens the details window: a window over about 80 % of the view, closed by Esc or
its ×, its body scrolling on its own, its tabs down its left side (`Overview`, then each section of
the report in `STATS_TABS` order, `History`, and `All worlds` on a page of several; a section
added to the report is a tab by itself). `Overview` draws the frame: one bar per GPU stage as long
as its mean, coloured by its group (the world, the cut and streaming, the commands, the surfaces,
the light, the image, the work apart: `stageGroup.<group>`), the CPU's stages under it on the
same scale, the refresh budget a line across both, and says in one sentence what holds the frame
and how long it waits; a click on a stage opens its row in the GPU or CPU tab. `GPU`, `CPU`,
`Shadows`, `Memory` and `Scene` (any section the report adds) are tables of one row pattern
(`Name · Avg · p95 · Max · % of image`, the section's unit in the header, a row of another unit
saying its own, each row's last minute drawn beside it, a long name wrapping, never cut): a stage
unfolds into its passes under a guide line, rows are striped, a mean past a quarter of the refresh
orange and past a half red, a row of nothing greyed; a click on a figure's column sorts by it,
again the other way (the remainder, the views beside and the `?profile` measures stay after the
ranked rows), on the name back to the pipeline's order. `History` charts the last five minutes kept
by the collector, a point a second whatever the panel shows, over time (a second never read, the
display paused or the page hidden, stays a gap): the image's, the GPU's and the CPU's means, each
second's longest image, a mark over a second that stuttered and under one whose images named a
cause, a scale in ms and in seconds back; the pointer reads a second in words, a drag zooms on a
span and a double click goes back to the whole. The viewer's `Details` button takes the keyboard
to the window's ×; a tab the page asks leaves it where it was. While the window is open the time is read on every image unless the viewer chose
another sampling (`StatsAsk.details`), and the `why` section is built while its tab is shown;
closed, the panel reads what it read before. While the panel is open (a fold, with the details
window closed, closes it) the strip's reader reads `world.diagnostic.why` four times a second. The
details window's `Why` tab (the `why` part) holds the long strip of the same images, then the
images by view role, the chosen role's verdicts (`View counted`, a row of the form atop the tab,
greyed with fewer than two roles read, each in the words `role.<role>`), unsettled reasons, every-image terms and causes
(the engine's whole tables, the names no image had greyed), the main view's convergence, the
record of one image (why, then its time: interval, refreshes, bound, CPU, GPU, outside, wait, one
refresh sooner) and what the instruments cost (the panel's own ms a second, `cpu.diagnostic`, the
GPU's `diagnostic` stage). The header, open, tags what was asked (`still measured`, `GPU timed 1 in 3`,
`paused`); folded, it holds the dot, the rate, the image's time and CPU · GPU alone; nothing is asked until the viewer clicks, and nothing asked is kept across pages.
A page dresses the folded panel as its own toolbars through custom properties set on a parent of the
canvas — `--t3s-folded-surface`, `-border`, `-shadow`, `-radius`, `-text`, `-text-shadow`, `-rule`,
`-ok`, `-warn`, `-bad` and `-blur` (a `backdrop-filter`, none by default) —, each the panel's own where
unset; open, the panel keeps its surface.
The panel first opens folded, on every screen, until the viewer unfolds it. A page that wants the why
window or the CPU steps opens the details window on a tab for one mount (`StatsOptions.tab`, or
`handle.show(tab)` on a running one): it is shown, never kept as the viewer's choice. `handle.instruments` (`null` until
the panel is mounted) gives a script the same: `read()` the last why and time windows as the
engine gave them, the time's with the options its reader was opened with (the why window is the
last read while the panel was open, kept once it is folded, `null` before one), and `report` the
windows of the last minute (`why`, `time`, oldest first) with the page's address (`url`), the
world read (`world`: its place among the page's), the readers' state, a fault, the instruments the
build lacks (`missing`), what was asked, and what the world read draws at (`quality`, `null` for a
world with none, read as the report is made: no frame reads it): its `preset` as
`world.quality.preset` says it (a preset's name, `auto`, or `custom` once a group the page set
departs from it), each group's level (`groups`, every group in the engine's order), the bounds of
each group the page bounds (`bounds`, same order: `min` and `max`, `null` on an open side), what the
hardware benchmark found (`hardware`, `null` while none is known: a named preset reads none), the
resolution asked (`resolution`: `mode`, `scale` `null` where the mode's own, `dynamic`, `standard`
for the engine's own) and the last image's `render` size and scale (`null` before one; a dynamic
resolution moves them from image to image) — `schema: 'trillion3d-stats/3'`, where `/1` and `/2`
held no `quality` —, which the download saves. A reset or another world chosen empties the windows.
