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
([compiling in a browser](compiling-in-a-browser.md)) — any `{ files, scope }`, the compiled folder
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
([memory budgets](memory-budgets.md#out-of-memory-is-absorbed)). A page that draws with WebGPU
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
([a headless world](../TESTS.md#a-headless-world)).

A world allocates what it draws: no shadow maps while no light casts or every mesh says
`castShadow = false` (a 256 × 144 preview of such a mesh: 315 MiB on the tests' device, 1197 MiB
before), geometry and texture pools the size of the scene's pages
([memory budgets](memory-budgets.md)).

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
`'keep'`, [no grass under the objects](terrain.md#no-grass-under-the-objects-standing-on-it)) is
read on the placement alone, its whole collision surface at once.
The HLOD stand-ins draw the placement as it was cooked. Thousands of
copies of a model are one
object, `object.instances(model, { capacity })`, one row per copy and mesh rather than one
placement each ([instanced meshes](canvas-camera-and-teardown/instanced-meshes.md)).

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
waits for that). A page it reads that cannot arrive for good — a 404, a 403, bytes not those
announced, its tries through (see « Files over HTTP ») — rejects it with `PAGE_STREAM_FAILED`:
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

## Preparing the engine

A world's first image waits for the GPU programs it draws with — some four hundred, compiled once
the world is created and its scene read: seconds, more right after a browser update empties its
shader cache. `prepareEngine(options)` compiles them before any world: call it at page start, while
the person reads the page or picks a project, with the options the world will be created with.

```js
import { createWorld, prepareEngine } from 'trillion3d'

const options = { quality: { preset: 'fine' } }
prepareEngine(options) // at page start: nothing waits on it

// later, once the project is chosen:
const world = createWorld('viewer', options) // its first image compiles no program again
```

It asks for the engine's one WebGPU device at once — the one every world that names none draws on
— and opens on it, out of the page, a world of `options` drawing a mesh of the default material
under a sun that casts shadows: its session prepared and its first image drawn the way any world's
are, through the device's caches, so the programs are the engine's own, never a second list. Then
it gives back that world and every buffer and texture it made. What stays is the device and its
compiled programs: a world created after, with the same options, finds every one of them made, and
one created while the preparation runs takes what has landed and waits for what is in flight
rather than compiling it twice. A world's own content still compiles what it adds — its own
materials' programs, other kinds of lights —, and other options compile their own variants. Under
the preset `'auto'` (the default) it compiles at the levels a world of `options` opens with: those
of the hardware benchmark's result kept for the adapter, else `balanced`, the level `'auto'` draws
while it measures (`max` with the benchmark module off). It runs no benchmark itself and keeps no
result: the first world measures, once its own first image is shown.

The device is kept, with no world drawing on it, until the first world takes it — from then on the
rules of [several worlds, one device](#create-a-world) —, or until the page is hidden, which gives
it back; a world created and disposed while the preparation runs never gives it back under it. A
call on a hidden page waits until the page is shown. A second call prepares nothing more: it hands
back the preparation under way or done. A call while a world draws on the engine's device prepares
nothing, that world having compiled them. `{ device }` prepares the page's own device instead, which the page keeps.

It returns `{ ready, loading }`: `ready` settles once every program has landed and all but the
device has been given back — at once where there is nothing to prepare —, and never rejects: a
device refused or lost here is said by the world, by name, when it is created. `loading` is the
step under way and its count, as `world.loading` says them (`null` before and after). Nothing waits
on it, and it draws nothing on the page: no canvas of the page, no indicator.

Cost: a device and the programs compiled on it, the same a world holds; no scene memory, no target
of the page's size (the world it opens draws 64 × 64 pixels, then goes). The GPU compiles in the
background; the page's thread does the work a world's opening does, between the compiles it waits
for, and starts it once the calling task has ended.

## What a person waits for

A world on a canvas of a page says what it waits for, with no line of the page's. From its
creation to its first image presented, a veil over the canvas' box says the step under way in
plain words; where the step counts its work, its count in figures (`12 / 420`, a model's bytes in
megabytes) and a bar filled to it, sliding where it counts none. It counts no time waited: a
person knows how long they have watched; what helps is how far the wait is. The steps, by id and
in English words (`LOADING_WORDS`); the GPU preparation's are said in the order its session takes
them:

| Id                      | Words                                      |
| ----------------------- | ------------------------------------------ |
| `device`                | Asking for the graphics device             |
| `models`                | Loading the models                         |
| `meshes`                | Preparing the meshes                       |
| `opening`               | Opening the view                           |
| `cache`                 | Reading the cache                          |
| `scene`                 | Reading the scene                          |
| `pages`                 | Loading the pages of the view              |
| `fields`                | Building the distance fields of the meshes |
| `textures`              | Preparing the textures                     |
| `blendResources`        | Preparing the see-through surfaces         |
| `visibilityPrograms`    | Compiling the visibility programs          |
| `transparentCompaction` | Preparing the see-through layers           |
| `lightingPrograms`      | Compiling the lighting programs            |
| `directLights`          | Preparing the lights                       |
| `shadowPipelines`       | Compiling the shadow programs              |
| `globalPasses`          | Compiling the light passes                 |
| `gpuCut`                | Cutting the geometry for the view          |
| `coverageBootstrap`     | Preparing the first cut                    |
| `firstImagePrograms`    | Compiling the programs of the first image  |
| `image`                 | Drawing the first image                    |
| `network`               | Waiting for the network                    |
| `hidden`                | Waiting for the page to be shown           |

A step counts the models' bytes, the meshes made by code read and cut, the first view's pages, or
the distance fields built of those the first image waits for. The models' count adds up every load
in flight together, only moves forward, and starts again once the last one ends; the meshes' and
the fields' counts only move forward too; the pages' total is those loaded and those still on
their way. A step said never goes back to the meshes once a later one was said. Whatever the step,
while a read waits for the network — any world's or loader's, on the page or in one of the
engine's workers (a mesh cut there reads the engine's module): a gate closed by failed requests
(« Files over HTTP ») — the step said is `network`, its words the host waited on
(`Waiting for cdn.example.com (network, or blocked by the page's policy)`: a request cannot tell
the two apart), with no count, and the step under way comes back once the link answers. An
address cut off (CORS, a refusal) is no wait on the network: its read fails by name. While the
page is hidden (a background tab, a minimised window), an image awaited is said `hidden` whatever
the step: a hidden page opens no session and draws nothing, and the step under way comes back as
the page is shown. Its CPU work goes on meanwhile — its models read, its meshes made by code cut,
its quality levels decided (under `'auto'`, the hardware benchmark measures only once the page is
shown) —, so the session opens on them as soon as the page is.

The veil goes at the world's first image presented, whatever still streams. A load begun after
that image (`scene.load`) is a line on the canvas' lower edge, the image left visible, gone when
the load ends. A session that opens again after the first image — a device lost and granted again,
an option that reopens it — is told the same way, as a line with its steps, the last image left in
view, until its own image is drawn. A fault is said there by its words and its code, instead of a
blank canvas, and goes once a session opens again or an image is drawn; a graphics device refused
stays said. The indicator stands in the canvas' parent, laid over the canvas' box out of the
page's flow, so the page's layout never moves, and follows the canvas' size while it stands; it
takes no pointer, a screen reader hears its step's words (`role="status"`, `aria-live="polite"`)
but not its count, and it does not move under `prefers-reduced-motion`. Its code
is fetched the first time something is to be shown; it writes its elements at each change, holds
no timer, and writes nothing once nothing is waited for: once the image is shown, a frame costs it
nothing. Where no document holds the canvas — a headless world, a worker —
nothing is made; a capture reads the canvas, never the page's elements.

A page gives the indicator its words in its own language once, for every world it makes,
before or after they are made — an indicator standing takes them at its next change —, by step id
and `fault` (`{message} ({code})`), English for a word it leaves out; `setLoadingWords()`, given
nothing, takes them back:

```js
import { setLoadingWords } from 'trillion3d'

setLoadingWords({
  device: 'Demande de la carte graphique',
  fields: 'Construction des champs de distance des maillages',
  fault: '{message} ({code})',
})
```

`loadingIndicator: false` turns a world's indicator off, for a page that draws its own screen;
`{ words }` gives that world's words, which win over the page's key by key; `true`, or `null` or
nothing, is the engine's indicator in the page's words, English for the rest:

```js
const world = createWorld('viewer', {
  loadingIndicator: { words: { models: 'Chargement des modèles' } },
})
```

`world.loading` is what the indicator reads, a frozen snapshot a change replaces:
`{ step, words, completed, total, waiting, opening, fault }` — the step's stable id (`null` when
nothing is waited for) and its English words, its count where it has one, whether a person waits
(the opening, a load begun after it, or a session opening again; not the image of a world told not
to draw, `world.drawing`, once its session is open), whether the first image is still to come, and
the fault (`{ code, message }`, `null` none). `world.onLoading(hook)` runs `hook` with it at each
change and returns its remover. A game draws its own screen from it:

```js
const world = createWorld('viewer', { loadingIndicator: false })
const stop = world.onLoading(({ waiting, words, completed, total, fault }) => {
  screen.hidden = !waiting && !fault
  screen.textContent = fault ? `${fault.message} (${fault.code})` : words
  bar.value = total ? completed / total : NaN
})
```

## Files over HTTP

Every model file read over HTTP (manifest, tables, binary, images, lights, pages, cooked physics,
WebAssembly modules) goes through one loader and one policy. A failure that may pass — the network,
a request that brings nothing for 30 s (no answer, then no byte of its body: `TimeoutError`), 408,
425, 429, 5xx, a body cut on its way or short of its range — is asked again, six requests in all,
each after a random wait under a bound that doubles from 250 ms to 4 s, above the server's
`Retry-After` (ten seconds at most). A body cut on its way is taken up where it stopped, by a
`Range` from that byte, the same version of the file (its strong ETag, else its Last-Modified; an
`If-Range` too on the page's own origin — on another it would ask a preflight): bytes come whole
or not at all. A file that changed meanwhile (« the file changed while it was read »), a server
that answers the rest whole (« the server does not resume a body »), or a version or range the
page may not read (« cannot resume: headers not exposed ») fail the read rather than splice two
files: a cache on another origin lets the page read `Content-Range`, the ETag, `Last-Modified` and
`Content-Encoding`, the headers it names in
`Access-Control-Expose-Headers: Content-Range, ETag, Last-Modified, Content-Encoding`; an encoded
body (a visible `Content-Encoding`) is not taken up (« cannot resume an encoded body »). A cut
counts toward its gate's burst, as any failure by the network. Six cuts with no byte between are
judged: the origin answering its probe, the body is at fault — one the browser cannot decode, a
stream reset, a silence after its headers — and the read fails by a cause that may pass (a streamed
page so failing is said `degraded` once and asked again every 2 min at most); offline, or the origin
silent, its gate closes and the read waits there. A slow
body that keeps coming is never cut. A refusal another request would meet again (another 4xx) is
asked once.

Each origin has a connectivity gate, about the network alone. Three different addresses of it
failed by the network within a second — one blocked address is no network down —, one failure
while the browser says it is offline, or a read's six tries spent on the network with its origin
not reached meanwhile close it: its reads wait instead of sending, holding their place, as long as
the network is down, never failed for it — every `loader` read (`texture`, `cubeTexture`,
`imageBitmap`, `data`, `sound`, `lightProfile`; `file` after its `as`) takes an options object
`{ signal }` to get out (`loader.texture(url, { signal })`; a loader handed to `Array.map` takes
its index for nothing; `LoaderReadOptions`), and a `signal` that is no `AbortSignal` of the page's
own realm — not one made in another frame or worker — is refused (`INVALID_OPTIONS`). At the end of
each wait, one that grows to 8 s (8 s while offline), the gate sends its own probe, never a read:
to the last address of its origin that answered, else the first that failed, then its root; each
request past every cache, its address made its own by a query (`t3d-probe=<n>`), so no cache keyed
by address, a service worker's or a proxy's, can answer for its server: a `GET` of its first byte
in `cors` (a single `Range` asks no preflight, and a CORS rule allowing `GET` alone accepts it),
else a `HEAD` in `no-cors` for an address that sends no CORS. A probe gives up after 30 s. A
page isolated cross-origin (COEP `require-corp`) cannot read a `no-cors` answer from another origin
without `Cross-Origin-Resource-Policy`, but reads the first; serve such a page with COEP
`credentialless`, or have the cache send `Cross-Origin-Resource-Policy: cross-origin`; under
`require-corp`, the CDN's error answers need CORS or that header too. On a page so isolated, a
signed address (a presigned URL), whose signature the probe's query breaks, is probed once more as
it is, in `cors`. Any
answer, whatever its status, opens the gate; a failure closes it again. An ordinary answer,
maybe the HTTP cache's or a service worker's, opens none; a gate forgets its closings once it
stayed open 8 s, and a closed one nobody waits on opens again, once its wait ends too, what it
knew of its origin kept. `online` or the page shown again opens every gate. Offline, requests
still go: a local server or a service worker may answer. A read whose six tries the network failed
while its origin was reached meanwhile, the browser online, is judged alone: its address and its
origin's neutral address are probed together — its own answered, however late, CORS or a
refusal; only its origin's, a block (an ad blocker, a firewall on that path); either silent, the
network is down and the read waits at its gate; where the page's Content-Security-Policy refuses
every probe that could tell (`connect-src` leaving out the probed addresses), what waits there is
the probe: the gate opens at the end of each of its waits, never while offline, and what fails
again closes it for the next —; failing twice more by the network, a second apart, and judged so
again — the browser still online, its probes still saying so —, it is cut off: `cannot read
<url>: CORS or refused`, or `blocked or refused` (`details.cutOff`). An http address on an https
page (mixed content), which the browser blocks, is refused at once, but on a local host
(`localhost`, a `.localhost` name, `127.x.x.x`, `[::1]`). A read the page's Content-Security-Policy
blocks (`connect-src` leaving out the files' origin — the engine's own `kernels.wasm` and data
files beside a module loaded from a CDN that `script-src` alone allows) fails as the network would,
but the browser also fires `securitypolicyviolation`, at the page and in each of the engine's
workers: a `connect-src` one heard (or `default-src` standing for it), the read is refused at
once, never waited on nor probed — `RESOURCE_BLOCKED_BY_POLICY` (`details.url`,
`details.directive` the directive applied, `details.written` the one the page wrote — the one its
message tells to edit —, `details.blocked`, `details.cutOff`), every later read of that address,
or of its origin where the browser named the origin alone, refused with no request, a read waiting
at that origin's gate let go to the same refusal. The files a world needs — `kernels.wasm`, the
skin table, the blue noise — ship a copy as a JavaScript module beside them (`<file>.js`): refused
so, each is imported from its copy instead, which `script-src` lets in as it let the engine's code
in, and the world opens with no line of the page's. Its import is judged as an optional family's
code is, below — behind its origin's gate, waiting out an outage —; a copy that does not load
either is `RESOURCE_HTTP_ERROR`, the policy named, asked again at the next read, ten seconds
later at the soonest, as a family is. A copy imported
stays in the page's memory for its life (4 MB for the blue noise). The cloud files (16 MB) and
the physics modules ship none: refused so, they stay refused. A violation of another directive (an image, a
font of the same CDN) refuses no read. A refusal heard in one of the engine's workers started on a
stand-in, which takes the page's policy, is told to the page, which refuses that address too. A
page whose `script-src` lacks `'wasm-unsafe-eval'` may not compile WebAssembly: each module the
engine compiles — `kernels.wasm`, the physics module, the browser compiler — is then refused by
the same code, `details.directive` `script-src`, its message naming the source to add, said at
every ask without compiling again; a `wasm-eval` violation tells it, or an `eval` one heard while
a failed compile waits for it, or the compile error's own words naming the policy. A violation
only reported (`Content-Security-Policy-Report-Only`) blocks nothing. A
browser that fires no such event leaves the read to the network's policy: « blocked or refused »
where other addresses of that origin answer, else « Waiting for <host> (network, or blocked by the
page's policy) ». List the files' origin in `connect-src`. A fetch failing with neither a network
error (a `TypeError`) nor an abort is refused as it came; an abort that is neither the caller's
nor the engine's (a page's `window.stop()`) is the network's. A failed read of an address no
network serves (`file:`, `data:`, `blob:`, an extension's) is refused at once; an app's own scheme
(`app:`, `capacitor:`) goes by the policy above. A relative address is resolved against the page
once, for its requests, its probes and its gate; `details.url` and the messages give it as the
caller wrote it. What still fails is `RESOURCE_HTTP_ERROR` (`details.url`, `details.status`, `null`
for the network), or `RESOURCE_BLOCKED_BY_POLICY` for the page's policy.

The page streamer, the HTTP page source and the baked texture levels keep a page alive past that.
A page the network fails waits at its gate, its part drawn meanwhile by what is resident. A
server's refusal that may pass never gives a page up: it waits 30 s, then 60 s, at most 2 min,
spread, and a `degraded` notice says it once. A page whose address is cut off is refused at once,
its waiters — `world.awaitPages` among them — with `PAGE_STREAM_FAILED` in those words. A cause
that would fail again (a 404, a 403, bytes not those announced) is asked again `streamingRetryCount`
times (3 by default, negative: without end), at once, with no wait but the server's `Retry-After`;
past its last try the page fails for good, its object invalid. Baked texture levels follow the same
rule, asked again by each frame that wants them. `lights.json` and `physics.json` are absent, not
failed, on a 404 or a hiding store's 403. An unreadable `kernels.wasm` leaves the batch kernels to
their JavaScript twins. The blue noise
(`blueNoise.bin`, 3 MB) is asked at a low priority when a lit session opens, and no image waits
for it: until it lands the images read a white noise of the same size, and the light's histories
(surface atlas, view probes, temporal antialiasing) begin once it is in. Unreadable, the white
noise stays.

Optional families — physics, particles, WebGPU transmission and deformation, the effect chain, guides, diagnostic views, the CPU page decoder of `page.decode`, the spline meshes of `object.splineMesh`, the handles of `controls.transform`, the reader of `scene.fromJSON` —, the world stream and each renderer are
chunks imported on first use, each import behind the gate of its chunk's origin, the one the reads
of that origin pass. A failed import carries no status, so it is judged as a read is: an error in
other words than an import's failed fetch (« … dynamically imported module », with its address or
none, Safari's « Importing a module script failed. ») is the module's own, thrown as it evaluates,
and `FAMILY_LOAD_FAILED` at once; a `script-src` (`script-src-elem`) violation of the engine's own
code — the chunk's own address, heard at any time, or, the import being the only one out, one
heard since it was sent, a chunk it depends on (with others out, the network decides) — is
`RESOURCE_BLOCKED_BY_POLICY` at once (`details.family`, the directive to edit in its message), and
a family refused so stays refused at its next rounds. Otherwise the read's judgement above
decides, at the first answer: silent or offline, the gate closes and the import waits there as
long as the network is down — `world.loading` says « Waiting for <host> » (`network`) — and goes
again at the gate's next opening; its origin answered, it goes again at once, and failing again
so, the chunk is absent or broken: `FAMILY_LOAD_FAILED` (`T3D-E090`, `details.family`). Some
browsers keep a failed import's failure and never fetch that module again: an import whose fetch
failed goes again to an address of its chunk's own (a fragment the server never sees) — the chunk
the CDN bundle names for that family, else the module the failure's words name —, and asked so,
the family lands once the network is back. Outside the bundle, where the failure names no module
(Safari's words), the import goes again as it is; a browser that keeps the failure needs a reload.
A module the chunk imports, failed so, no address of the chunk's own renews: an import that fails
again at an address of its own, its origin answering, is refused with what can be told — a module
of this family is absent from the server, or the browser keeps its failed fetch until the page
reloads (`details.maybeKept`). Where the
page's policy lets no probe of that origin tell (`connect-src` leaving it out), the import is its
own probe, sent again at each of the gate's waits; the browser online, once those waits reached
their longest (about half a minute), it is `FAMILY_LOAD_FAILED` too, its message saying no probe
could tell a network outage from a missing file and naming the directive to widen
(`details.directive`, `details.written`); offline, it waits for the browser to be online. Either refusal is told on `world.diagnostic.error` (and
`world.physics.error`), and the family asked again at the next use, ten seconds later at the
soonest. Frames that
need a family wait for it. A page downloads only the renderer it draws with. A family the image is
the same without — the run-time assemblies, which merge a page's static meshes once quiet — is
told instead as a warning notice, `family-load-failed` (`{ kind: 'warning', code, family }`), on
the world's diagnostic channel, never on `world.diagnostic.error`, and asked again at the end of
each pause: its meshes draw one by one meanwhile.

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
`ready`, `instruments`), opened through the world's stats switch (on while the panel shows, the
page's word before given back at `stop`; [modules.md](modules.md)), reads `world.diagnostic.time` (one image in twelve) once a second for all its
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
so on its own line (`Still view`, `nothing drawn`). Every summary line is always laid out, one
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
A page may open the details window on a tab for one mount (`StatsOptions.tab`, or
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
