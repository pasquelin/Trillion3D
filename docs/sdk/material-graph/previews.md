# Node previews and readiness

```js
import { capture, material } from 'trillion3d'

const g = material.graph('surface')
const noise = g.noise({ scale: 4 })
const { data, values, width, height } = await capture.graphNode(g, noise, { width: 96, height: 96 })
context.putImageData(new ImageData(new Uint8ClampedArray(data.buffer), width, height), 0, 0)
```

`capture.graphNode(graph, pin, { width, height, time, device })` previews one node of a graph or of a
material function with no world: its value at each pixel of a unit square — its texture coordinates
the pixel's place, u right and v down, its world position (u, 1 − v, 0) facing the camera at
(0.5, 0.5, 1), its normal +z, its vertex colour white, its time `time` (0) —, as `data` (four bytes a
pixel, sRGB, top row first) and `values` (four numbers a pixel, linear). A scalar shows grey, a pair
red and green, a texture object the texture read. It reads the graph's own parameter values; a
function's inputs read their previews. Its program is compiled once a node and shape, its pipeline
once a device; it runs on a device the previews open once (64 × 64 pixels by default, 2048 at
most), or on `device`. A preview has no scene: a scene texture, a sparse volume or more than eight
textures are refused (`INVALID_MATERIAL`). Its code is a family of its own, fetched by the first
preview: a page that previews nothing downloads none of it.

**When a graph is ready.** A graph material placed in a world is compiled while the world shows its
previous image. `world.awaitPages()` and every capture (`capture.buffer`, `capture.surface`) wait
for the programs the world draws with, a graph's among them, before they settle: once awaited, the
image holds the graph.
