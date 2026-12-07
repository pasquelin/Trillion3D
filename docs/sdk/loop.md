# Loop

The world draws a frame on every display tick while the page shows. A hidden page, `maxFrameRate`
and the frames' own cost space them: a scene the device cannot draw on every tick is begun every
`s` ticks on average, `s` its frames' cost and 1 ms, on the whole ticks around it in the evenest
order (2.25 ticks: 2, 2, 2, 3), each image shown a fixed number of ticks after its frame began.
A tick is what the browser gives the page, held half a second: a display that falls to 60 Hz and a
browser that gives every other refresh of 120 Hz are one 60-Hz tick, a display back at 120 Hz is
followed the same, and the schedule is taken anew once; a hidden page, a tick late or run twice,
or a script that outlasts its tick move nothing.
A browser that gives the page fewer ticks than the display refreshes — a battery saver's every
other refresh — leaves its frames to begin on those ticks alone: a frame that costs more than a
tick is begun one and two ticks apart in turn, as many images a second as the cost allows on them,
evenly. Where the display still refreshes between those ticks, an image whose work ends before the
refresh between two ticks is shown a refresh sooner than one whose work ends after it: the delay
alternates between two refreshes next to each other, in a pattern that repeats with the gaps. This
is a limit: the page cannot tell that display from one that shows it at its ticks alone, where the
delay is one, and one delay on both would cost 6 to 7.5 % of the images and a tick of latency; the
rate is kept. The 1 ms of margin assumes an image is shown at the first vsync after its work and its present's
copy end on the device — no compositor deadline before that vsync, the copy within the margin; a
device proof that sees images a tick late on time by this rule says the margin is too short. Each
copy is a quarter of it, and the device runs it before the next frame's work: a run of more than
four frames queued on one another — short intervals in a row — owes each of its copies, so the
spacing is sized by the run's last image, not by the cycle's mean.
The pace takes the least spacing whose every image is shown on time at one delay: `ceil(s)` ticks
on, or a tick later — at the next frame's tick for a whole spacing; for a fraction, a frame begun
before the last image went on the canvas holding its work till that present, while the main view
is the only view drawn — where that shows 3 % more images at least. It keeps it while it holds
with no margin but its copies, so the delay turns only past that band, never to and fro. Its costs are read
without the costliest of two seconds: one heavy image moves nothing; a rise is followed within two
samples, a fall once the costlier ones leave the two seconds and half a second more. A loop on
time at every tick is never slowed on its costs; more than a tenth of two seconds of frames late
slow it, in one step: to what the costs of the late frames hold, two of them read; with fewer read
and the late frames in a row, to what those frames show — each begun as many ticks after the last
as its work took —, kept or left at the second cost read after it; a whole tick at least where the
costs hold the spacing in force, never a pause apart; none late, it comes back once the
window has held a better schedule at its delay half a second, so a cost that sways or drifts about a bound turns the delay once
a crossing, never to and fro within it. Images
withheld while the view loads pace nothing: the play is paced by its own cost from its first
image. A paced image goes on the canvas `ceil(s) − 1` ticks
after its frame began — `ceil(s)` where shown a tick later —, not as its work ends — composed onto
it then where nothing else draws on it —, so each image is shown after the one before by the ticks
its frame began after the last one's, the time the world stepped; an image whose work runs past is
shown as it ends. A frame whose image waits for a later tick's slot, and whose lead read high
passes the refresh, is drawn — its script, the host's `beforeFrame` and `onFrame` with it — in a
task right after the browser's rendering update that follows its tick, at its tick's time: the
image the tick put on the canvas is handed to the display in that update, never once a long script
ends past the next vsync, where it would show a refresh late and the image after it never. What
that task puts on the canvas is handed by the next tick's update: no image it draws is on the
display before then. That task is one message on one channel the loop opens once, posted only for
such a frame; nothing else is made per frame. Any other frame is drawn in its tick: a lead within
the refresh hands the tick's image in time, and the task would only begin the frame's work later.
A frame's lead runs from its tick to its script's end — the callbacks before its own and, drawn
after the update, that update in it —: the pace spaces its images by it, read high. The loop begins
no frame while the device still runs two of its images, by the device's answers: the CPU of one
frame runs while the GPU runs the one before, and a frame costs the longer of the two, never their
sum. A paced image still on the device at the tick of the refresh it was due at moves the phase:
it and the images behind it are due as many refreshes later as it is late, and the frame begun
next waits as long — one heavy image costs one longer interval, then the schedule again, the
images after it never caught up two a refresh apart; the frames that leave late are what the pace
slows on, so a cost that steps up changes the delay once. Where the pace already gives its images
the most time it may — the cadence the `'auto'` render scale holds it to while it lowers its cost,
or a pause apart, each image a tick later — and the first frame begun on that phase is late too,
the schedule holds none of the device's images: no miss of that run moves the phase, each image is
shown as its work ends, and the frames are spaced by the device's own time instead — a frame begins
at the tick nearest to the device ending what it runs, less the loop's lead — the time from a tick
to its image's send, measured, the page's own script before the frame in it —, so its CPU runs
beside the GPU of the last and its work never waits behind another image. The device's end is
read from when it took each image and when its last answer came, both on the CPU clock; an image
answered before the tick of its refresh was on time and ends the run. 63 ms of GPU
behind 13 of CPU at 120 Hz, held to four ticks, shows an image every eight ticks, ten after its
frame began, where waiting for each late image showed one every ten and the admission of two
images alone queued each 43 ms behind the last; 30 behind 20 every four, where it showed six and
four in turn. The images begun once the pace may slow again are judged on their own dues. An `'auto'` render scale that can still lower its cost fits it to the tick first.
`onFrame` is the per-frame hook.

```js
// 1. The world leads; you give it work per frame.
world.onFrame(({ delta, metrics }) => {
  ball.position.y = 1 + Math.sin(performance.now() / 500)
  world.invalidate() // I moved something: draw again
})

// 2. You lead; the world schedules nothing.
const world = createWorld('viewer', { interactive: false })
function tick() {
  ball.rotation.y += 0.01
  world.render()
  requestAnimationFrame(tick)
}
tick()
```

`metrics.gpuFrameMs` is the GPU time of the last image the device timed: the device times an image
only for a reader (the automatic render scale, the frame pace while frames come late or it spaces
them, `world.diagnostic.time`, the stage profile, a listened channel, a trace, debug mode;
[Diagnostics and timing](../engine/diagnostics-and-timing.md)), so at a fixed render scale on time
with none it stays `null`, as every `gpu*` field. `metrics.gpuTimer`
(`null` before the timer is prepared):

- `supported`; `sampleEveryFrames` (`Infinity` while nothing asks); `sampledFrames`,
  `completedSamples` (read back); `droppedSamples`; `pending` readbacks; `queryCount` timestamps
  held;
- `skippedFrames` by cause: `unsupported`, `interval`, `busy`, `disposed`, `answering` (pipeline
  compiling or target not granted; drew nothing), `overflow`.

```js
world.onFrame(({ metrics }) => {
  const timer = metrics.gpuTimer
  if (timer && timer.completedSamples === 0)
    console.log('no GPU time yet, skipped:', timer.skippedFrames)
  else console.log(metrics.gpuFrameMs, 'ms on the GPU')
})
```

`metrics.frameVerdict` says what became of the image: `drawn` (drawn at the frame's pose and
submitted: no verdict says drawn before the image was); `still` (held, the previous image
to the bit); `heldOnAnswer` (a compile or a buffer the device owes); `targetsAwaited` (targets not
granted); `swapped` (drawn into targets swapped in); `noiseFinal` (the last image before a still
view holds); `withheld` (drawn, not shown before the view loaded); `notDrawn` (asked and not
drawn — its cut did not run, a target was missing, its encode failed —: the image before stays,
`drawnBecause` is `null`, and the next frame asks again; `world.diagnostic.why` names why);
`drawnOwed` (drawn for the slot the frame pace puts it on the canvas at, a refresh or more later:
the canvas still shows the image before; the first frame after its present tells it shown by its
number, `metrics.owedShown` — its `metrics.image` —, and the verdict it was asked with,
`metrics.owedShownVerdict` (`drawn`, `noiseFinal`, `swapped`; a `noiseFinal` never told over),
and how many went on since the frame before, `metrics.owedShownCount`; one dropped before its slot is
`notDrawn`, `owedDropped`, in `world.diagnostic.why`, and the view draws again). `metrics.drawnBecause` names the
one reason the hold drew it by (`null` held): a term that draws a quiet view every image (`clouds`,
`taaConverging`, `frameDifference`, …), else `view` when the camera moved since the view's last
image drawn (its pose, projection or viewport, or a cut of it) and nothing is unsettled but the work
its move owes itself (`cutMoving`, `metricsPending`, `cutPending`, `residencyBusy`, named after it;
with any other work owed, such as `texturesPending`, the first unsettled names the image as it would
with the camera still), else the first unsettled work (`texturesPending`, `noisePhase`, …), else
the view's `firstImage`, the revision that moved (`scene`, `view` — a view setting such as the depth
range or the quality threshold alone, or a camera's move its last image already drew —,
`resources`), `confirming` (the image after a change, which proves it settled) or `unstable` (the
last two images differed in their work with no revision moved), else `noiseClock`; `swapped` for a
quiet image drawn into targets swapped in, `forced` for one a measurement forces (its verdict
`drawn`, `withheld` or `noiseFinal` as the hold's would be). Each of `metrics.views` says its own. A still view that never holds says why
here; `world.diagnostic.why` has every reason and every cause by origin
([Create a world](create-a-world.md)). `metrics.frame` is the image's number, the one
`metrics.gpuPassMs.frame` and `world.diagnostic.time` name it by: an image drawn or held still moves it
on, a frame held on an answer bears the number of the image to come.

```js
world.onFrame(({ metrics }) => {
  if (metrics.frameVerdict !== 'still') console.log(metrics.frameVerdict, metrics.drawnBecause)
})
```

A frame held empty (`heldOnAnswer`, `targetsAwaited`) draws nothing and leaves the image before it
on screen. `metrics.imagesHeldEmpty` counts the main view's since its session opened,
`metrics.heldEmptyByAnswer` the same by the answer the device still owed (`pipelines`, `lit
program`, `targets in flight`, `targets refused`, `sorted translucency buffers`, `translucent object
shadow table`, `device refusal`; a new object each time a held image counts), and `metrics.heldOn`
names the answer holding the image now (`null` drawn or held still). `metrics.programsAskedLate`
counts the compiles the device was asked since the first image was shown, each once as it joined
the device's compile ledger (a group of programs asked together counts one), each a wait a frame
may be held on, and `metrics.lastProgramAskedLate` names the last. A drawn image moves none of
them but a compile it asks. The stats panel's `Why` tab shows them. A change made after the first
image whose programs compile — an effect pass added (`world.effects.add`), a bloom turned to its
convolution, a surface that came to emit — holds no frame: its compiles count in
`programsAskedLate`, the images go on without it (`heldOn` stays `null`), and the first image after
they landed draws it: a view at rest is drawn again for it, by the term `effects` while an effect's
programs compile, by the cause `programLanded` once a surface's classes landed
(`world.diagnostic.why`).

```js
world.onFrame(({ metrics }) => {
  if (metrics.heldOn) console.log('held on', metrics.heldOn, metrics.heldEmptyByAnswer)
})
```

An image that fills — its world field composited whole, its shadow maps drawn into a
cache that holds no frame of its view's (the first image of each view, a mirror's and a second
pane's too) — leaves in parts, one submit each, so that no command buffer holds the GPU past the
system's watchdog. `metrics.imagesCut` counts the images of the session's views submitted in parts
since it opened, `metrics.imageCutParts` their parts: `imageCutParts - imagesCut` is the submits the cuts
added. A world that has composited its field and drawn its shadows once in each of its views moves
neither until its shadows' cache begins again, wholly or for one view (a setting of the pages, a
shadow raster skipped while its tessellation compiles: each image then; a view's sun maps left
unasked past `shadowCacheMaxLightAgeSinceLastRequest` images of other views, as a cube
capture's faces leave the main view's, drawn anew once) — and under a debug setting
that composites the field whole at each clipmap's turn
(`worldFieldPartialUpdates: false`, `worldFieldForceFullUpdate`,
`worldFieldForceRecacheOnStreaming`), where every image that composites a clipmap is cut.

`metrics.tessellationLoss` counts what displaced-surface tessellation had no room for since the
device opened (sampled one image in fifteen); zero is healthy, growth is a hole in a displaced
surface or its shadow; `null` before a sample and without a displaced surface:

- `queue`: patches its splitting queue could not hold (`tessellationMaxCandidatePatches`);
- `visible`: patches a visible list could not hold (`tessellationMaxVisiblePatches`);
- `windows`: shadow-map windows past the shadow chain's room (patches not drawn);
- `occluded`: patches the occlusion test hid that the post-pass buffer had no room for.

```js
world.onFrame(({ metrics }) => {
  const lost = metrics.tessellationLoss
  if (lost && (lost.queue || lost.visible || lost.windows || lost.occluded))
    console.warn('tessellation lost patches:', lost)
})
```

`world.beforeFrame(hook)` runs `hook({ delta, realDelta, time })` before each drawn frame, after
physics and clips advanced; `world.onFrame(hook)` runs after. A camera following a moving body
belongs in `beforeFrame` (in `onFrame` it is a frame late). `delta` is the world's seconds since the
last frame and `time` its seconds since it began: both on the world's clock. `realDelta` is the real
seconds since the last frame whatever that clock: what a page's own
camera or interface steps by while the world is paused or dilated.
While `world.drawing` is `false` — a loading screen over the canvas
([Render scale, dynamic resolution and frame rate](canvas-camera-and-teardown/render-scale-and-frame-rate.md))
— each frame, its loop's or a `render()`, is still lived: the controller, the clips, the physics
and the `beforeFrame` hooks step, and no frame is drawn, so no `onFrame` hook runs; the first one
after is handed the seconds lived since the last.

```js
world.beforeFrame(() => {
  const { position, quaternion } = car.body // the pose this frame draws
  // 6 m behind the car and 2 m above it, looking at it.
  world.camera.position.set(0, 2, 6).applyQuaternion(quaternion).add(position)
  world.camera.lookAt(position)
})
```

`world.render()` runs the loop's frame (clips, physics, `beforeFrame` hooks); only the camera's
controller is left to the host. A world you lead draws in `render()` alone, which draws every
change since the last (`await world.awaitPages()` waits for pages). A `render()` before the world
can draw (session opening, engine part loading) steps nothing and is drawn once it can; on a world
that draws nothing yet it opens the session, on an empty scene too. Values
written on a node (`mesh.position.x = 100`, `mesh.visible = false`, a light's intensity, colour or
pose) and lights added or removed show next frame, with no call; a mesh added shows in the frame
after its triangles are cut into pages, and in every frame after. A mesh given another `geometry` or
`material` keeps its look in every frame until its new one shows — the frame after its triangles
are cut, after the pipelines of a material of a new kind compiled —, never a frame without it, no
`awaitPages` needed; so does a model's placement given another material (`setMaterial`). `world.setTransform(name,
matrix)` moves a node by its `object.name`, world pose brought into its parent's space. A
frame that fails — its render throws, or its GPU feedback fails — never stops automatic work: it
is reported via `reportError` of the canvas's window — the page hears it as an uncaught error,
`window.addEventListener('error', …)` — and on the console, and the engine's diagnostics name it
`INTERACTIVE_FRAME_FAILED` (a `degraded` event, recovered); the next frame draws again. A failure is said once until the loop has drawn whole for a second after it, however
slow the frames; another is said no sooner than a second after the last one said — the last of
those that came meanwhile, unless a newer one was said first.

A `render()` while a capture draws aside — a cube capture, a captured-scene sky light, a
page's own capture — is never refused either: it steps nothing, each view keeps the image it shows,
and its frame is drawn, with its step, once the capture is over, that image drawn for the cause
`captureDue` (`world.diagnostic.why`). `awaitPages()`, `capture.buffer` and `capture.surface` asked
then wait for it alike.

## The world's clock

`world.clock` is the world's time, the one clock every clocked part
of the world steps by: a material graph's `time` node and the exposure's adaptation, the clips and
animation graphs, the sequences, the particles (born and in flight), the physics, an avatar's
controller, the hooks' `delta` and `time`, and the world's sounds. Each frame's real seconds — the
display's interval, one running interval after the loop slept, or the fixed time step — are mapped
through it:

| Member               | Does                                                                                                                                                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `time`               | the world's seconds at its last frame, read only                                                                                                                                                                             |
| `paused`             | `true` stands every clocked part; the world is still drawn, its camera moved by the page or a gesture, the image's own clock (a graph's `time` with `ignorePause`, the temporal noise) runs on; a sound marked `ui` plays on |
| `timeDilation`       | how fast the world's time runs against the real time, a factor of no unit, from `0.0001` to `20` (0.25: slow motion, a sound's pitch with it)                                                                                |
| `onChange(listener)` | tells each pause, resume and dilation; returns its remover                                                                                                                                                                   |

A change asks a frame; a world whose clock is never touched pays a product a frame for it. Each
part's own clock still multiplies it: `world.physics.paused` and `timeScale`, a particle effect's
`paused` and `timeScale`, an action's `timeScale`, `world.listener.paused` and `timeScale`. The time
only moves on: there is no seek of the world's time: a sequence seeks its own head
(`sequence.seek`), a sound its own (`sound.seek`).

A paused world's image is held once settled, as any still view: what moves by the world's time — a
material graph's `time`, a fog volume's, a decal's or a light pattern's graph, drifting or flashing
clouds, the exposure's adaptation, a density volume's playback — stands, and asks no image
until the time moves again; resumed, it asks the next image at once. What runs on the real time draws on: a graph's `time` node with `ignorePause`, a light
shape fading, the film grain.

The camera's controller steps on the real time where `world.controls.realTime` says so: `null`, the
default, is its kind's — a camera's controller (`'orbit'`, `'fly'`, `'firstPerson'`, `'trackball'`,
`'panZoom'`) moves while the world is paused and at the real pace whatever its dilation; an avatar's
(`'character'`, `'vehicle'`, a possessed `'avatar'`) stands and slows with its world.

```js
pauseButton.onclick = () => (world.clock.paused = !world.clock.paused)
world.clock.timeDilation = 0.25 // bullet time
// A sound the page plays itself follows the world's.
world.clock.onChange(({ paused, timeDilation }) => {
  music.playbackRate.value = timeDilation
  paused ? context.suspend() : context.resume()
})
```
