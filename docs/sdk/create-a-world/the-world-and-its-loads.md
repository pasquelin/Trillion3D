# The world, its models and their loads

Part of [Create a world](../create-a-world.md).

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

`world.ready` resolves once the WebGPU device is granted; earlier additions and loads are queued.
A world whose scene holds no mesh and no model draws all the same: its background and sky, once
its scene is read (a light added), a particle effect is added or changed (`world.particles`), a
frame is asked (`world.invalidate()`, `world.render()`) or its image is waited for
(`world.awaitPages()`, `capture`): particles alone are drawn; what the scene gains later joins it. A frame
the world asks itself (a camera move) opens nothing: a model loaded right after would join it.
A mesh or a loaded model removed in the same frame as others are added keeps its place until they
draw, what came hidden till then, and leaves in the image that draws them: a mesh replaced by its
rebuilt copy, or a model by its reload, its rebuilt file or another file, is never missing from an
image, nor drawn beside it, even destroyed right after (`model.destroy()`), and no ray meets it
meanwhile. What came draws once it joined the session, the pages that cover it loaded: swapped in
at once where every page of each mesh it draws as itself is resident, else after five frames at most — drawn coarse first and refined as its pages land, its missing pages
asked meanwhile. A mesh moved to another parent in that frame is neither, and one brought back while
it leaves is drawn throughout. A copy the session refuses, whose join fails, whose pages failed for
good or whose geometry cannot be read — said refused by name (`content-refused`), nothing of it
drawn — ends the wait, and no wait outlasts 30 seconds of frames, whatever never lands. To swap a
model, remove the old one once the new one's load resolves, before the next frame — `scene.load`
adds it to the scene:
`const next = await world.scene.load(url); old.parent?.add(next); old.removeFromParent()`.
A value written into a mesh's material is drawn at the next frame, whatever other materials held
the same fields.
`scene.load` takes a real `manifestUrl` (no default) and the `slice` scope unless told
`{ scope: 'full' }`; another scope's pointer or manifest is rejected with `SCOPE_MISMATCH`.

**A model compiled in the page.** `scene.load(compiled)` takes what `prepareInBrowser` returns
([compiling in a browser](../compiling-in-a-browser.md)) — any `{ files, scope }`, the compiled folder
file by file — and reads the model from those bytes: no server, no request, `fetch` never asked.
The world holds the folder at an address of its own (`held://<n>/`), read by the engine's one HTTP
loader as a server would serve it — a `Range` answered by its bytes alone, a file the folder lacks
refused as a 404 (`RESOURCE_HTTP_ERROR`) —, never one compilation's reads answered by another's. A
second `scene.load` of the same answer is another placement of its model. The folder is let go once
the last model of it is destroyed (`model.destroy()`; a model removed may be added back, so its
bytes stay), once its load failed, or once the world is disposed; a later load of the same answer
reads it again from its files. The bytes are the page's own, never copied: the world holds them
while a model of them stands, and the page lets its own `compiled` go once it is loaded. The model is
read at the scope it was compiled at: another asked (`{ scope }`) is refused (`SCOPE_MISMATCH`).
Its address is the engine's own: `scene.load` refuses an address under `held://` (`INVALID_OPTIONS`)
— load the compilation itself —, a saved scene cannot store such a model (`SCENE_NOT_SAVABLE`):
serve its files and load it by their address to save it, and a glTF export writes its node with no
address. `scene.load` also reads a `URL` as its string, and refuses anything that is neither an
address nor `{ files, scope }` — a `Map`, `'full'` or `'slice'` — (`INVALID_OPTIONS`). A model the
scene could not take once read (its `add` or its position throwing) is destroyed: the caller never
had it.

**Several worlds, one device.** Every world draws on the engine's one WebGPU device: a page of
several worlds (a viewport and its previews, each on its own canvas) asks for one device, not one a
world. Each world keeps its own scene, camera, sky, exposure, display curve, controls and
`world.budget`; disposing one gives back what it allocated and nothing of the others'. The last
world disposed gives back every buffer and texture made on the device, and keeps the device itself
and its compiled pipelines ten seconds, or until the page is hidden: a world made meanwhile — an
editor that changes its scene — draws its first image without compiling them again. A material or texture worn in several worlds is resident once on
the device: its picture sent once, its pages, its compiled program and its pipelines one for all
of them, each world keeping its own records and bindings; a world letting it go keeps it for the
others, and `texture.dispose()` gives it back in every world, which then draws the material without
it (`texture-disposed-worn`). Worlds on two devices hold it twice, said as `texture-held-twice`. A
lost device reopens every world on the next one granted
([memory budgets](../memory-budgets.md#out-of-memory-is-absorbed)). A page that draws with WebGPU
itself may hand its own device instead, asked with `probeWorldDevice()` (the features and limits the
engine draws with): the worlds given it share it and never destroy it; lost, they fail by name
(`WEBGPU_LOST`), and the page creates them again on a new device.

```js
import { createWorld, probeWorldDevice } from 'trillion3d'

const device = await probeWorldDevice()
const material = createWorld('material-preview', { device, controls: 'orbit' })
const particles = createWorld('particles-preview', { device, controls: 'orbit' })
```

**A world with no GPU.** `(await headless()).createWorld(canvasOrNull, options)` makes the same
world, ticked by its page (`render()`): no device, no session, no physics session, no sound — its
settings, quality layers, physics fields, clips and hooks held and run as any world's, in Node with
no DOM (`import { headless } from 'trillion3d/module'`), for a test or a tool
([a headless world](../../TESTS.md#a-headless-world)).

A world allocates what it draws: no shadow maps while no light casts or every mesh says
`castShadow = false` (a 256 × 144 preview of such a mesh: 315 MiB on the tests' device, 1197 MiB
before), geometry and texture pools the size of the scene's pages
([memory budgets](../memory-budgets.md)).

**Placements.** A manifest the world already read loads as another placement of the same model:
its pages, images and sources read once, one row more each. A placement removed from the scene
keeps its place and draws again when added back; one destroyed (`model.destroy()`) is forgotten —
its rows hidden, its cells given back, its animations stopped, its rank the next placement's —,
the frames, captures and rays going on without it. A node of a placement's file hidden
(`model.getObjectByName('Arm').visible = false`) hides what it and its subtree place — its meshes
and the objects its cells hang under it, shadows and rays included — in that placement alone; a
node its file hides is drawn in the placement whose page shows it. Each placement owns its nodes'
state: a pose a clip, a page, a body or
a ragdoll writes, `castShadow` and every switch (`maxDrawDistance`, `visibleInRayTracing`…) set on
`model.getObjectByName('Cape')` reach that placement's rows and joint matrices alone; the file's
graph is never written, its rest every placement's. A pose written before the model joins a world,
or while it is out of one — a saved pose applied as the model loads —, is drawn once it joins, its
cells read where it stands. A placement's own switches (`model.mobility`,
`visibleInReflections`…) reach every row it draws where the node leaves them at their default.
What a placement does to the grass under it (`model.grassUnder`: `'auto'`, `'clear'` or
`'keep'`, [no grass under the objects](../terrain.md#no-grass-under-the-objects-standing-on-it)) is
read on the placement alone, its whole collision surface at once.
The HLOD stand-ins draw the placement as it was cooked. Thousands of
copies of a model are one
object, `object.instances(model, { capacity })`, one row per copy and mesh rather than one
placement each ([instanced meshes](../canvas-camera-and-teardown/instanced-meshes.md)).

**Progress.** `scene.load(url, { onProgress })` reports `createJob`'s `JobProgress`:

| Phase                                      | When                                                                                                                                                                                    |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ phase: 'bytes', completed, total }`     | from the manifest's read: `total` every declared file; each chunk read adds to `completed`; never goes down; last event `completed === total` (no declared file: one event, at the end) |
| `{ phase: 'manifest' }`                    | manifest read                                                                                                                                                                           |
| `{ phase: 'tables' }`                      | scene tables read                                                                                                                                                                       |
| `{ phase: 'resources', completed, total }` | as each file the scene reads lands                                                                                                                                                      |

`await world.awaitPages({ onProgress })` settles once the world has drawn what it will draw: its
session open on what the scene holds (opened if need be, an empty scene included), every change and
model load asked so far in it, the page's camera as it stands, the pages the view reads resident, each
mesh given new triangles (a mesh made in code, once its coarser levels are cut) or another material
drawn from them:
`{ phase: 'session' }` while the session opens, then `{ phase: 'pages', completed, total }`, last
event `completed === total`. A thumbnail or a first image waits on it, or captures directly. A
session closed during the wait (lost device, option it cannot take in place) never rejects it: the
wait goes on with the reopened one. It answers while the world moves, as at rest: while it draws its
images of the pose no frame steps nor draws the world — no clip, ragdoll or particle moves, the last
image stays on screen —, and the world moves on right after; it
waits for the shadow maps to be drawn, not for a moving caster to stop redrawing them (a capture
waits for that). Nor does it wait for still meshes to be merged into cells (see « Run-time
assemblies » in [assemblies](../../compiler/assemblies.md#run-time-assemblies)): every mesh draws
itself before its cell is merged, so the count of resident pages — `metrics.residentPages`, which
`world.onFrame(({ metrics }) => …)` gives — can rise after the wait with no mesh missing from the
image. A page it reads that cannot arrive for good — a 404, a 403, bytes not those announced, its
tries through (see « Files over HTTP ») — rejects it with `PAGE_STREAM_FAILED`:
`details.key` the page, `details.attempts`, `details.model` the manifest of the model whose folder
holds it, also at the head of the message. A page that waits on the network, a timeout or a server
error never rejects it: the wait goes on until the page lands.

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
