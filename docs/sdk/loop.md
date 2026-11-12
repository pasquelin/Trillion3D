# Loop

The world draws a frame on every display tick while the page shows. A hidden page, `maxFrameRate`
and the frames' own cost space them: a scene the device cannot draw on every tick is drawn on every
second, third… one, each image shown as long — two seconds of frames more than a tenth late slow it
to the ticks the frames' cost fits, two seconds none late with a refresh to spare bring it back
(the reference's frame pacer, Swappy's automatic swap interval). An `'auto'` render scale that can
still lower its cost fits it to the tick first. `onFrame` is the per-frame hook.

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

`metrics.frameVerdict` says what became of the image: `drawn`; `still` (held, the previous image
to the bit); `heldOnAnswer` (a compile or a buffer the device owes); `targetsAwaited` (targets not
granted); `swapped` (drawn into targets swapped in); `noiseFinal` (the last image before a still
view holds); `withheld` (drawn, not shown before the view loaded). `metrics.drawnBecause` names the
one reason the hold drew it by (`null` held): a term that draws a quiet view every image (`clouds`,
`taaConverging`, `frameDifference`, …), else the first unsettled work (`texturesPending`,
`noisePhase`, …), else the view's `firstImage`, the revision that moved (`scene`, `view`,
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

`world.beforeFrame(hook)` runs `hook({ delta, time })` before each drawn frame, after physics and
clips advanced; `world.onFrame(hook)` runs after. A camera following a moving body belongs in
`beforeFrame` (in `onFrame` it is a frame late).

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
matrix)` moves a node by its `object.name`, world pose brought into its parent's space. An
asynchronous render failure stops automatic work, emits `INTERACTIVE_RENDER_FAILED` and is
reported via `reportError`.
