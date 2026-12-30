# Captures and image checks

`capture.surface(world, { width, height })` and `capture.buffer(world, { width, height })` return
pixels taken aside from the view. A capture waits for what the world will draw first
(`world.awaitPages()`): taken as the world opens, as a model loads or as a shape joins, it shows
them, an empty scene its background; a world whose session cannot open is refused by name.
A capture is the instant it is asked at: it draws images of the view alone, never a frame of the
world — no step of its clock, its clips or its physics, none of its `onFrame` hooks —, so the frame
after it is the one the world would have drawn without it.
A graph material that joined is compiled before the capture draws it. `capture.graphNode(graph, pin)`
previews one node of a material graph with no world ([node previews](material-graph/previews.md)).
`capture.model(world, model, { width, height, direction })` is a compiled model's image taken in the
world that holds it, its view untouched, with no second world and no second load: a camera of its own frames the sphere of the model's box (a field of 30°, the
sphere 1.15 times as wide filling the narrower side) looking along `direction`, by default an orbit (11.25° from above, 22.5° from the side of the model's front, −z), and
shows the model alone (`Camera.showOnly`): lit as the world lights it, every other object left out of
the image and of its shadows; 256 pixels a side by default, top row first. A model the world does not
show draws nothing: a page keeps a palette's model out of its own view by its camera's `hidden` list.
The camera is framed once the world drew what it will draw, at the pose the model is drawn at: a
model still loading, just added or moved meanwhile is framed where it then stands. A direction that
is not finite or of no length, and a width or a height that is no whole number of pixels from 1, are
refused at once (`INVALID_CAPTURE`, as is a size so for `capture.buffer`); a width or a height past
the widest texture the device makes (`maxTextureDimension2D`), an image read back through a buffer
larger than the device makes (`maxBufferSize`, its rows padded to 256 bytes), and a model with no
box, are refused by the same name once the world is drawn. Its code is a family of its own
(`modelCapture`), fetched by the first call.

A capture holds a lease on the world's session while it draws, as `pose.runPath` does: a session
the world replaces meanwhile — a lost device, a page hidden longer than the lease's minute — is
drawn again from the next one, never refused for it; a world disposed before the image is read
refuses the capture by name (`WORLD_DISPOSED`).

Deterministic image: `world.camera.set(pose)`, then `await capture.buffer(...)`. `awaitPages()`
rejects a requested URL that failed to load (a background load is retried three times at most); it
waits for pages, not an image.

A capture draws its view `cutViewCaptureDelay` images (4 by default; less than 1 reads as 1), the
first being the one that finds its cut whole, and reads the last. The world's temporal antialiasing
runs in the capture from that first image, accumulating from a history of its own that the
capture's view releases with it; under 4 images the last, the one read, is drawn without it. One
image is drawn without it. The capture shows no motion blur. The main view's history is untouched.

```ts
world.cut = { cutViewCaptureDelay: 8 } // eight images, the antialiasing accumulating all of them
const { data } = await capture.buffer(world, { width: 3840, height: 2160 })
world.cut = { cutViewCaptureDelay: 2 } // two images, the last drawn without temporal antialiasing
world.cut = { cutViewCaptureDelay: 1 } // one image, no temporal antialiasing in the capture
```

A world created with `reference` (`createWorld(canvas, { reference: { factor: 4 } })`) is in the
engine's reference mode: render scale 1, no temporal antialiasing, a mesh that arrives drawn whole at
once, no loading mist and light shapes with no fade (`loadingDither`, `loadingMist`,
`lightShapeViewFadeTime`, `lightShapeViewMaxWait` and `lightShapeViewMaxWaitDistance` are not read), and its capture is the reference
image, at the canvas's size (another size is refused, `CAPTURE_SIZE`). A reference world opens at
scale 1; a scale the page writes after it opens (`world.renderScale = …`) that asks 1 whatever the
canvas — a number from 1 up, or `{ min, max }` both named from 1 up — keeps its hold through a
capture, and any other (`{ max: 1 }` or `{ min: 1 }` alone, `'auto'`, none) is set to 1 for it.
After a capture the render scale and the temporal antialiasing go back to what they were, unless
the page wrote them while it drew: then the page's stay. A write counts where it changes what the
page asked before, the capture's own value included (scale 1 or the antialiasing off, asked by a
page that had asked another); a page that writes again what it had asked changes nothing, and
that value comes back. The capture holds the view on its converged image — lighting histories
ready, nothing loading, shadows at the detail they ask, the exposure settled — with the world's
clock standing, then draws `factor²` new images of the still view,
each with a sub-pixel jitter of the Hammersley set and its own noise, and sums their light in 32-bit
floats before any display pass; the last sample's frame draws the display — the exposure fixed when
the samples began, the bloom, the tone curve — once, on the mean, and that image is the reference. So
a pixel an edge crosses is the display of the mean light its samples see. A truth averages the bounce too:
the view probes' gather (`world.bounce`) traces each image's own rays, so where they meet a small
bright emitter one frame shows that noise and the reference its mean — on a wall before a lamp of 60,
up to 8 steps on a pixel and 0.65 step on average from the frame the view holds. Until #1566 is
closed, a truth's regions lit by the bounce are about half a code value darker than the engine's
frames drawn without offset, as the probes' bounce is darker under any sub-pixel jitter: lots that
change the indirect light's level are judged after it. The sums take 20 bytes a
pixel while the samples draw (189 MB at 4112 × 2294), refused by name where the device cannot make
them (`REFERENCE_TOO_LARGE`). A world with a planar mirror in view is refused by name
(`REFERENCE_PLANAR_MIRROR`), at the capture's start or as soon as one is in a sample's image: the device
proof's mirror world draws no reflection yet; #1565 lifts the refusal. The capture's hold already
waits for each mirror's own hold, and a mirror follows each sample's jitter in its own pixels. `world.reference` says what it
draws and what the last capture took (`last`). It is refused by name: `REFERENCE_NOT_HELD` (the view
not held within `holdFrames` and `holdSeconds`, with the reason it was still drawn for, or a sample's
image withheld from the screen, a load blocking; or, with `reason: 'targetsAwaited'` and the scale
`drawn`, an image drawn below scale 1 while 1 is asked, its targets at 1 not granted yet, at the
samples' start or at a sample),
`REFERENCE_SHADOWS_REDUCED`, `REFERENCE_PLANAR_MIRROR`, `REFERENCE_SETTINGS_CHANGED` (an image sample drawn with the
temporal antialiasing on or a render scale other than 1, while the samples draw or from their start on), `REFERENCE_SAMPLE_NOT_DRAWN` (a sample that draws no image, or the samples
past `samplesSeconds`), `REFERENCE_CANVAS_RESIZED`, and
`REFERENCE_CAPTURE_BUSY` for a capture asked while one draws; an option outside its range — a `factor`
not a power of two, a `holdFrames` below 2, seconds not above 0 — is refused when the world opens
(`INVALID_REFERENCE`).

A reference drawn twice on one machine is the same image, to the bit. Each of its frames, of the
hold or a sample, waits for every readback its world has in flight — the exposure meter's, the
texture feedback's, the surface atlas's requests, the probes', the cut's and the distance
field's — before the next is drawn, so their answers reach the same frames however loaded the
machine is; another world on the same device is never waited for, and a play never waits.
Readbacks still in flight at the hold's `holdSeconds` refuse the capture as `REFERENCE_NOT_HELD`,
at the samples' `samplesSeconds` as `REFERENCE_SAMPLE_NOT_DRAWN`. The hold begins the view's light
again — its histories, the surface atlas, the probes and the distance fields —, so a reference does
not keep what the images before it left, and ends once two frames running hold the view. The meshes'
fields of a file read by parts alone stay in the places the play gave them, so that a capture asks
the network for nothing it had: two drawings of such a world may differ by a display step. A world opened in reference mode seats its meshes in the
order they were added and gives the pages of its light in one order, never in the order the device
runs its threads: this costs a reference some time, and a play nothing. The bench's `--truth-from`
prints the spread between its plays, the A/A spread a difference must pass, and
`bench/dawn/truth/repeat.ts` draws one truth again at an idle and a busy machine and holds each
drawing to the first, to the bit.
