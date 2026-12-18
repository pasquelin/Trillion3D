# Diagnostics: why each image, the frame's time, inspection, sequences and wireframe

Part of [Create a world](../create-a-world.md).

**Why each image.** `const why = await world.diagnostic.why.open()` loads its reader with the
diagnostics family, then records every image of every view, across the sessions the world opens,
until `why.close()` (a reader dropped unclosed stops only once collected: close it); with no reader
open the frames record nothing and a cause costs one test. `why.read()` returns the images since the
last read (`WhyWindow`, `null` once closed): `frames` spans them all, `{ from, to }` by the record's
own numbers, which run on across the sessions the world opens (`to - from + 1` images); `images`
details the last 512 — its session's image number `frame` (a session the world reopens numbers its
images from 0 again), its number among its view's own images `viewImage` (those other views drew in
between none of them), the view's `role` (`main`, `pageView`, `planarReflection`, `markedDepth`,
`skyFace`, `aside`) and its index `view`, `verdict` and `because` as `metrics.frameVerdict` and
`drawnBecause` (an image a measurement forces is `forced`, its verdict the hold's rule), the
unsettled `reasons`, the `term` that drew a quiet view (its `because` then), the `answer` a held
image waited for (`null` drawn, a capture's included; `targets refused` for targets the device
refused, waiting to be asked again, `retryInMs` then the whole milliseconds left, `null` on any
other image; `pipelines` for a compile the frames wait for, `compile` then its label — the last
asked of those in flight —, `null` on any other image), `notDrawn` for an image asked and not drawn
(its verdict `notDrawn`: `tablesHeld` where its cut did not run, `targets`, `encodeFailed`,
`coverPending`, `unsubmitted`, `owedDropped` for an image drawn for its slot and dropped before
it — its row `drawnOwed`, counted in no verdict, till its present gives it back the verdict it was
asked with (`drawn`, `noiseFinal`, `swapped`); `null` on any other image), and its `causes`, by origin, none from before a new view's first image — a page's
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
GPU is not timed at all ([Diagnostics and timing](../../engine/diagnostics-and-timing.md)).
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
`cpuClockMs`, `refreshMs`; `frame`: the drawn images' `intervalMs`, the `rate` (1000 over the mean:
every image drawn, a withheld one too — what computing an image costs), `shown` (the drawn images
put on the canvas, `SHOWN_FRAME_VERDICTS`: a `withheld` one is not) and `shownRate` (`shown` over
the drawn images' intervals summed: images shown a second, `null` with none shown),
`cpuMs` (the main thread), `held` (frames whose verdict drew no image), `waitMs` (the mean interval
less the busier processor's mean: a difference, not a measured wait), the median interval explained
(`refreshes`; `bound` `gpu` or `cpu` where that processor alone passes the refreshes before the last —
the GPU's time with the work outside the images (`gpu.outside`, an image's `outsideMs`) —,
`display` at one refresh, else what `cadence` counted leaving the most refreshes out — `pace`,
`drain`, `saturated`, `cap`, `browser` —, `null` with nothing counted; `toNextRefreshMs` and the
`rateAtNextRefresh` it buys), the `shares` of images at each refresh count and the `stutters`;
`cadence` (`null` across two sessions): the display `ticks` the main view's loop read, the refreshes
the browser gave no tick for (`missed`), the frames `drawn`, the ticks left out by what left each out
(`leftOut`: `drain`, waiting for the device to run out after a late image; `saturated`, two images on
the device; `pace`, the frame pace's interval; `cap`, the page's frame cap; `measuring`, held while
the refresh is measured), and the `pace` at
the window's last frame — its `spacing` and its range (`spacingLow`, `spacingHigh`), its `delay`,
its `lateShare`, whether its images go at their slot (`slotted`) and are the only ones drawn
(`alone`), the `reading` it sized on (the GPU's `gpuMean` and high `gpu`, the CPU's, the mean
`work`) and its
`refusal` of one refresh fewer:
the `rule` of its own law that refuses it, at the latest `delay` that could show it (`mean`, `script`,
`serial` — one frame's CPU then GPU read high, in series —, `chained` — the GPU of `frames` frames read
high in a row —, `late` and `kept` where the law holds it and the pace keeps its schedule), `needMs`
passing `haveMs`; `images`, the last 512, each explained the same way with its
`frame` (`FrameMetrics.frame`), `verdict` (`FrameMetrics.frameVerdict`), `intervalMs` (to the next frame of its session: a read leaves
each session's frame last filed for the next read), `cpuMs`, `gpuMs` and `outsideMs` (`null` for an image or a round
of work outside the images not sampled or of copies alone, each at its own cadence; `outsideMs` is 0 for a sampled round with none); `cpu` by
stage, and `diagnostic`, the instrument's own main-thread time; `gpu`: the main image's `frame`, the
`outside` work, the device's idle before an image at most (`idleAtMost`: the work timed between the
images left out, work nobody timed — another session, the queue's writes, a buffer of copies alone — counted in), `stages`, each with its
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

**Image sequences.** `world.diagnostic.sequences()` reads, between two frames, the indices the
main view's next image draws from: the geometry pages landed and texture tiles served so far, the
session's image number, the real seconds and the world's time, the noise clock's index, the
temporal jitter's rank and its history's images, the texture feedback's rotation (`null` before the
session opened). Two runs of one sequence of frames on a fixed time step (`fixedTimeStep`) draw one
image only where all agree. `world.diagnostic.restartSequences()` restarts them as the view's first
image finds them — the view cut, its histories dropped, the noise counted from its next image —, so
runs that reached one view by loadings of other lengths draw on one phase from there; refused on
the wall clock (`SEQUENCES_NOT_FIXED`) and before the session opened.

**Wireframe and mesh edges.** `world.diagnostic.mode = 'wireframe'` draws the edges of every
triangle the image shows, each in its surface's base colour, over the view's background, no surface
shaded; the edges a nearer surface hides are left out. `world.diagnostic.meshEdges` lays the same edges over whatever view is drawn: `true` in each surface's colour, `{ color, opacity }` one
colour (each surface's own where `color` is left out or `null`) at an opacity from 0 to 1 (out of
range: `TypeError`, nothing changed), `false` or `null` none; read back as held (`{ color: [r, g, b] | null, opacity }`, the colour linear, as a colour's
array form), kept for every session the world opens. Both draw in one pass over the clusters the cut
already submitted, the software raster's among them — never a second scene —, after the temporal
pass and the composition at the display's resolution, unjittered, before the guides: steady in
motion, sharp at any render scale. A line is its own edge, drawn whole; a see-through surface shows
its edges in the wireframe view as the x-ray view draws them, and none under `meshEdges`.

```js
world.diagnostic.mode = 'wireframe' // edges only
world.diagnostic.mode = 'beauty'
world.diagnostic.meshEdges = { color: 0xffffff, opacity: 0.6 } // the lit image and its wireframe
world.diagnostic.meshEdges = false // off: no pass made, compiled or encoded
```

Cost: none while neither is asked — no pipeline, no buffer, no pass, the software raster's rows
binned as ever. Asked, one draw of the triangles the cut submitted at the display's size, and the
software raster's rows binned to the hardware slots as the x-ray view bins them.

Cost: none while unused; the reading code is in the diagnostics chunk, loaded on the first call.
Each call adds the CPU copy of the cut's lists, plus one device copy of the occlusion verdicts, the
shadow page table rows and the sampled reflection texels, mapped about one frame later through the
capture ring; the frame never waits.
