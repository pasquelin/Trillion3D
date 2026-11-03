# Create a world

```js
import { createWorld, object, geometry, material, light } from 'trillion3d'

const world = createWorld('viewer') // the id of a canvas, or the element itself

const ground = object.mesh(geometry.plane(20, 20), material.meshStandard({ color: 0x8899aa }))
const ball = object.mesh(
  geometry.sphere(1, 64, 32),
  material.meshStandard({ metalness: 0.9, roughness: 0.1 }),
)
ball.position.set(0, 1, 0)

world.scene.add(ground, ball)
world.scene.add(light.directional({ intensity: 3, position: [5, 10, 2] }))
world.scene.add(light.ambient({ intensity: 0.2 }))

world.camera.position.set(0, 3, 8)
world.camera.lookAt(0, 1, 0)

await world.scene.load('assets/city/manifest.json') // a compiled model, added like the rest
```

`world.ready` resolves once the renderer is prepared; earlier additions and loads are queued.
`scene.load` takes a real `manifestUrl` (no default) and the `slice` scope unless told
`{ scope: 'full' }`; another scope's pointer or manifest is rejected with `SCOPE_MISMATCH`.

**Progress.** `scene.load(url, { onProgress })` reports `createJob`'s `JobProgress`:

| Phase                                      | When                                                                                                                                                                                    |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ phase: 'bytes', completed, total }`     | from the manifest's read: `total` every declared file; each chunk read adds to `completed`; never goes down; last event `completed === total` (no declared file: one event, at the end) |
| `{ phase: 'manifest' }`                    | manifest read                                                                                                                                                                           |
| `{ phase: 'tables' }`                      | scene tables read                                                                                                                                                                       |
| `{ phase: 'resources', completed, total }` | as each file the scene reads lands                                                                                                                                                      |

`await world.awaitPages({ onProgress })` settles once the pages the view reads are resident:
`{ phase: 'session' }` while the session opens, then `{ phase: 'pages', completed, total }`, last
event `completed === total`. A session closed during the wait (lost device, option it cannot take
in place) never rejects it: the wait goes on with the reopened one.

**Vertices.** `scene.load` reads no vertex buffer (`source.bin`); it is read once, on first need.
Until `geometry.loadVertices()` resolves, `array`, `getX` and every synchronous vertex read of a
loaded mesh throw `VERTICES_NOT_LOADED`; `count` is known at once.

```ts
await geometry.loadVertices() // reads the model's buffer once, whichever mesh asks first
const x = geometry.attributes.position.getX(0)
```

**Probing a cache.** `assertCachePointer(pointer, scope)` (returns the cache URL) and
`assertCacheRoot(root, scope)` run `scene.load`'s first checks with no page downloaded, raising
`INVALID_POINTER`, `CACHE_NOT_READY`, `SCOPE_MISMATCH`, `UNSUPPORTED_FORMAT` or `INVALID_CACHE`.

## Files over HTTP

Every model file read over HTTP (manifest, tables, binary, images, lights, pages, cooked physics,
WebAssembly modules) goes through one loader. A failure that may pass (network, 408, 429, 5xx) is
asked again once after its `Retry-After` wait (ten seconds at most), or by the reader's own retry
(a physics tile's next update). The page streamer and HTTP page source ask a page again
`streamingNumRetries` times (3 by default, negative: without end), at once, with no wait but the
server's `Retry-After`; a page past its last try fails for good, its object invalid. Baked texture
levels follow the same count, asked again by each frame that wants them. What still fails is
`RESOURCE_HTTP_ERROR` (`details.url`, `details.status`, `null` for the network). `lights.json` and
`physics.json` are absent, not failed, on a 404 or a hiding store's 403. An unreadable
`kernels.wasm` leaves the batch kernels to their JavaScript twins.

Optional families ([README](../../README.md#public-sdk)), the world stream and each renderer are
chunks imported on first use, a failed import tried once more at once; what still fails is
`FAMILY_LOAD_FAILED` (`T3D-E090`, `details.family`) on `world.diagnostic.error` (and
`world.physics.error`), asked again at the next use, ten seconds later at the soonest. Frames that
need a family wait for it. A page downloads only the renderer it draws with.

**Debug mode** (`createWorld(target, { debug: true })`, `world.diagnostic.debug = true`, `?profile`
in the address) files frames into `world.cpuSteps` and the frame report (`EngineProfiler`). The pass
mapping (`gpuPassStageOf`, `gpuPassBlockOf`, `gpuPassBlockTotals`) is there from the first frame; a
page reading the frame report from its first frame turns debug mode on before it.

`world.openCpuSteps()` opens a caller's own CPU step window: `read()` summarises the images filed
since it opened (or its last read) and opens it again, each step a `TimeStat` (`null` for a step no
image ran), `close()` stops it. It reads the bound rows the world's record of the frame's time files
(the time instrument's own), outside debug mode while open, and does not move `world.cpuSteps()`,
which reads the same rows: outside debug mode it holds the frames filed while a reader is open.
The stats module (`startStats(world, { parts, parent?, corner?, words?, worlds? })`, handle `stop`,
`ready`) reads `world.diagnostic.time` (one image in twelve) once a second for all its
times, each other world's too, and a step window for its `?profile` rows alone; each reader is open
only while reports ask for it, closed three seconds after the last (a hidden panel). With a panel it
files the world's frames from its start; the report made of them arrives with the panel's code (the
stats panel family, the diagnostics family fetched beside it), and a module with no panel downloads
neither and files nothing.

**Why each image.** `const why = await world.diagnostic.why.open()` loads its reader with the
diagnostics family, then records every image of every view, across the sessions the world opens,
until `why.close()` (a reader dropped unclosed stops only once collected: close it); with no reader
open the frames record nothing and a cause costs one test. `why.read()` returns the images since the
last read (`WhyWindow`, `null` once closed): `frames` spans them all, `{ from, to }` by the record's
own numbers, which run on across the sessions the world opens (`to - from + 1` images); `images`
details the last 512 — its session's image number `frame` (a session the world reopens numbers its
images from 0 again), the view's `role` (`main`, `pageView`, `planarReflection`, `customDepth`,
`skyFace`, `aside`) and its index `view`, `verdict` and `because` as `metrics.frameVerdict` and
`drawnBecause` (an image a measurement forces is `forced`, its verdict the hold's rule), the
unsettled `reasons`, the `term` that drew a quiet view (its `because` then), the `answer` a held
image waited for (`null` drawn, a capture's included; `targets refused` for targets the device
refused, waiting to be asked again, `retryInMs` then the whole milliseconds left, `null` on any
other image), and its `causes`, by origin, none from before a new view's first image — a page's
write (`sceneWritten`, `sceneReshaped`, `materialChanged`, …), a resource (`pageLanded`,
`tilesServed`, `cutAdopted`, `taaRigged`, …) or the world's (`animation`, `physics`, `invalidate`),
each named once by each view, on its first image after it arose (a page's `invalidate()` on a still
world: one image), and the view's own (`viewMoved`, `cameraCut`, `viewQuality`, …), on each of its
images till it keeps one, a move of another view never among them. `counts` are by role, then by
name, over them all; `progress` is the main view's temporal convergence at its last image whose hold
compared it (a quiet view its temporal pass runs on): `sinceChange` against the `forgetting` its
temporal pass waits for, its history's `images` against the `needed` it fills with (`sinceChange`
`null` for a view that never changed; `progress` itself `null` with no such image — a view moving
or unsettled, no temporal pass, `drawConverged`, the noise's final image).

```js
const why = await world.diagnostic.why.open()
setTimeout(() => console.log(why.read().counts.main), 2000) // a still view: { verdicts: { still: … } }
```

**The frame's time.** `const time = await world.diagnostic.time.open({ every })` loads its reader
with the diagnostics family; from then on the GPU timers of every session the world opens sample one
frame in `every`, held frames counted (1 by default; the smallest any reader asks), the work each session submits outside
its images is timed too, and every frame is recorded, until `time.close()` (close it: one dropped
stops only once collected). With no reader open nothing is recorded, and at a fixed render scale the
GPU is not timed at all ([Diagnostics and timing](../engine/diagnostics-and-timing.md)).
`open({ drawStill: true })` is a measurement mode for the cost of the pose on screen: while it is
open, every image the world would hold still is drawn again instead (verdict the hold's,
`drawnBecause` `forced`) and timed, each a new TAA sample, so never the held image to the bit; an
image drawn for its own reason (the camera moved) keeps that reason, and a capture is never forced.
Once it closes the view settles back to the image it holds with no reader, and is held on it; close it
(one dropped without `close()` forces until it is collected).
`time.read()` returns the frames since the last read whose GPU samples have all landed (`TimeWindow`,
`null` once closed; the others wait for a later read, so each frame is read once, its times whole;
`await time.flush()` waits for every sample in flight), each time a
`TimeStat` `{ n, mean, p50, p95, max, boundMs }`, ms, `null` unmeasured, its bound the clock's: `frames`
(the record's numbers), `quantumNs` (the GPU timer's grid, 100000 where the browser rounds to 100 µs),
`cpuClockMs`, `refreshMs`; `frame`: the drawn images' `intervalMs`, the `rate` (1000 over the mean),
`cpuMs` (the main thread), `held` (frames whose verdict drew no image), `waitMs` (the mean interval
less the busier processor's mean), the median interval explained (`refreshes`, `bound` `gpu`, `cpu`
or `pacing`, `toNextRefreshMs` and the `rateAtNextRefresh` it buys), the `shares` of images at each
refresh count and the `stutters`; `images`, the last 512, each explained the same way with its
`frame` (`FrameMetrics.frame`), `verdict` (`FrameMetrics.frameVerdict`), `intervalMs` (to the next frame of its session: a read leaves
each session's frame last filed for the next read), `cpuMs`, `gpuMs` and `outsideMs` (`null` for an image or a round
of work outside the images not sampled, each at its own cadence; `outsideMs` is 0 for a sampled round with none); `cpu` by
stage, and `diagnostic`, the instrument's own main-thread time; `gpu`: the main image's `frame`, the
`outside` work, the device's idle before an image at most (`idleAtMost`: the work timed between the
images left out, work nobody timed — another session, the queue's writes — counted in), `stages`, each with its
`passes` by label (the work outside the images under `stages.outside`), the `views` drawn beside the
main one by role and index (`pageView 0`), and the timer's `sampledFrames` and `droppedSamples` over the window.

```js
const time = await world.diagnostic.time.open()
setTimeout(() => {
  const { frame } = time.read() // 45 i/s, 3 refreshes, gpu: 0.26 ms less for 60 i/s
  console.log(
    frame.rate,
    frame.refreshes,
    frame.bound,
    frame.toNextRefreshMs,
    frame.rateAtNextRefresh,
  )
}, 2000)
```

**Frame inspection.** `await world.diagnostic.inspect()` reads what the main view's next image
computed, in world metres (`FrameInspection`, `null` when the session closed first):

- `camera`, `cutCamera`: eye, forward axis, near plane's four corners and the edges leaving them
  (far plane at infinity). `cutCamera` is the camera the cut was made from.
- `clusters`: the cut's clusters, up to 2^18. Each has a world box (`bounds`), a DAG `level` (0
  finest), its `triangles` and a `state` from `CLUSTER_STATE`: `kept` (drawn by main or post pass)
  or `missing` (asked, not resident, ancestor drew instead). `frustumRejected` counts clusters cut
  outside the frustum; `occluded` items the previous image's depth hid in the main pass, held for
  the post pass; `postHidden` those the post pass's depth then hid.
- `shadows`: one record per shadow map. A sun's clipmap level places its mapped pages as four world
  corners each, on the plane through the level's centre facing the light. `rendered` marks pages
  drawn this image; the others served cached depth. A local light's map counts its pages
  (`mappedCount`, `renderedCount`) without placing them.
- `reflections`: traced rays, one grid texel in `stride`², up to 2^14. Each has an origin, a
  direction and the distance to its hit (`Infinity` when it met nothing near). Counts:
  `towardCamera`, `offView` (hit outside the view), `missed`.
- `lights`: each light's kind, position, direction, reach (`range`), shadow casting, and whether its
  reach meets the view (`seen`).

`world.diagnostic.freeze = true` freezes the main view's cluster cut and occlusion at the camera of
that moment, while the camera keeps moving and drawing; other views are not frozen. Use it with
`world.diagnostic.mode = 'xray'`, which draws the edges of every triangle the cut submitted through
the surfaces, with no depth test; geometry dropped by the frustum, detail levels, HLOD or occlusion
test is missing.

Cost: none while unused; the reading code is in the diagnostics chunk, loaded on the first call.
Each call adds the CPU copy of the cut's lists, plus one device copy of the occlusion verdicts, the
shadow page table rows and the sampled reflection texels, mapped about one frame later through the
capture ring; the frame never waits.
