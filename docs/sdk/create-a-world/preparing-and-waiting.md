# Preparing the engine and what a person waits for

Part of [Create a world](../create-a-world.md).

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
rules of [several worlds, one device](../create-a-world.md#create-a-world) —, or until the page is hidden, which gives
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
plain words, beside them the share of the whole opening done (`42 %`, in the figures of the page's
`lang`), a bar filled to that share, and, where the step counts its work, its count in figures
(`12 / 420`, a model's bytes in megabytes). It counts no time waited: a person knows how long they
have watched; what helps is how far the wait is. The steps, by id and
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
the distance fields built of those the first view's traces reached while under way; the first
image waits for none of those fields. The models' count adds up every load in flight together,
only moves forward, and starts again once the last one ends; the meshes' and the fields' counts
only move forward too; the pages' total is those loaded and those still on their way. A step
said never goes back to the meshes once a later one was said. Whatever the step,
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

The share of the opening (`world.loading.progress`, 0 to 1) is built from the work the steps
count, never from the time waited. Each step weighs a fixed share of the whole. A step that counts
its work moves its share with its count; a step that counts nothing adds its share only once it
ends, as a later step begins. The device, the models and the meshes made by code run side by side;
the session's steps then run one after another, in the order below; a step left out counts as
ended once a later one begins. The share never goes back: a step said again, a fault, a new opening or the page
drawing again leave it where it stood. It stays under one until the first image is presented, and
is one from then on, through later loads and a session that opens again. A world that draws
nothing waits for nothing: its share is one. The shown percent is cut down, never rounded up, so
`99 %` stands until the image.

| Step                    | Share | Moves with                                                                          |
| ----------------------- | ----- | ----------------------------------------------------------------------------------- |
| `device`                | 2 %   | the device granted                                                                  |
| `models`                | 20 %  | the bytes of the models loaded; whole once the last load ends                       |
| `meshes`                | 8 %   | the meshes made by code read and cut; whole as the session begins                   |
| `opening`               | 2 %   | its end                                                                             |
| `cache`                 | 3 %   | the cache's count, where it says one                                                |
| `scene`                 | 5 %   | the scene's resources read, where it says a count                                   |
| `textures`              | 3 %   | its end                                                                             |
| `blendResources`        | 1 %   | its end                                                                             |
| `visibilityPrograms`    | 4 %   | its end                                                                             |
| `transparentCompaction` | 1 %   | its end                                                                             |
| `lightingPrograms`      | 4 %   | its end                                                                             |
| `directLights`          | 1 %   | its end                                                                             |
| `shadowPipelines`       | 3 %   | its end                                                                             |
| `globalPasses`          | 3 %   | its end                                                                             |
| `gpuCut`                | 3 %   | its end                                                                             |
| `coverageBootstrap`     | 2 %   | its end                                                                             |
| `firstImagePrograms`    | 4 %   | its end                                                                             |
| `pages`                 | 25 %  | the pages of the first view loaded, of those asked                                  |
| `fields`                | 4 %   | the distance fields built, of those the first view's traces reached while under way |
| `image`                 | 2 %   | the first image presented                                                           |

The first image waits for the view ahead to load: every cell and mesh ahead within the veil's
reach in, or under a stand-in close enough to pass for it. A mesh of 65 536 triangles or more made by
code never holds it back: a quick cut of it, its detail picked under the same pixel error, draws it
while its own is prepared, for seconds, off the page's thread. `loadingVeil: false` shows each image as
it is drawn instead, the world filling in on screen at the display's pace, and no image is held
after the first either. `loadingVeil`, and `loadingMist`, `loadingDither` and `loadingRangeStore`
below, are settings of `world.loadingDisplay`, options of `createWorld` too, which no quality level
writes; `null` gives back each one's default, `true`.

While the world loads, the far world not loaded yet stands in a light mist (`loadingMist`, on by
default): it starts at the nearest box still on its way past what the first image waited for, is
full twice as far, hides a third of what lies behind it, and draws back as the world arrives. Its
colour is the sky's where an atmosphere is shown, else the view's background, laid over the page's
own fog. Once nothing is on its way it draws back out of sight in about half a second and stands no
more: the image is then the page's own, to the bit, and a frame pays nothing for it. A capture shows
none, and neither does a world in [reference mode](../captures-and-image-checks.md), whatever the
setting.

A mesh that arrives after the first image appears in a screen-space dither over a fifth of a second
instead of at once (`loadingDither`, on by default): its pixels show one after another in a
blue-noise order, which the temporal pass smooths into a fade. The first image is drawn whole; a
capture, the views other than the page's and the shadows show none, and neither does a world in
[reference mode](../captures-and-image-checks.md), whatever the setting. Only a mesh's first appearance
dithers: a finer level of a mesh already drawn, an HLOD actor, and a mesh that takes over from its
stand-in still appear at once. Once nothing arrives, no pixel pays for it.

The byte ranges the world reads are kept in the origin's storage while their server marks them
fresh (`loadingRangeStore`, on by default), so the next visit reads those ranges with no request. A
ranged read goes past the browser's HTTP cache, whose lock on one address would send the ranges of
a file one at a time; the store keeps each range under a key of its own instead. A range is kept
until its `Cache-Control: max-age=…` runs out, past its `Age`; an answer of `no-cache`, `no-store`
or no `max-age` is never kept, and neither is another origin's answer that hides its `Age`, unless
it is `immutable`. Each range is kept with its file's ETag or Last-Modified, and one with
neither only `immutable`: once the server answers a file with another validator, its old ranges
are read again. The store holds 256 MB at most for the origin, its pages' indexes merged, the
oldest ranges let go first; a load faster than the disk keeps no more than 32 MB waiting to be
written. Off, nothing is kept or read from there.

```js
const world = createWorld('viewer', { loadingVeil: false }) // the world fills in on screen
world.loadingDisplay = { loadingVeil: null } // the first image waits for the view ahead again
world.loadingDisplay = { loadingMist: false } // no mist over the far world while it loads
world.loadingDisplay = { loadingDither: false } // what arrives after the first image pops in
world.loadingDisplay = { loadingRangeStore: false } // every visit reads its ranges from the network
```

The veil goes at the world's first image presented, whatever still streams. A load begun after
that image (`scene.load`) is a line on the canvas' lower edge, the image left visible, its bar
filled to its step's count (sliding where it counts none), no share said, gone when the load ends. A session that opens again after the first image — a device lost and granted again,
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
`{ step, words, completed, total, progress, waiting, opening, fault }` — the step's stable id
(`null` when nothing is waited for) and its English words, its count where it has one, the share
of the whole opening done (`progress`, 0 to 1, as above), whether a person waits
(the opening, a load begun after it, or a session opening again; not the image of a world told not
to draw, `world.drawing`, once its session is open), whether the first image is still to come, and
the fault (`{ code, message }`, `null` none). `world.onLoading(hook)` runs `hook` with it at each
change and returns its remover. A game draws its own screen from it:

```js
const world = createWorld('viewer', { loadingIndicator: false })
const stop = world.onLoading(({ waiting, words, progress, fault }) => {
  screen.hidden = !waiting && !fault
  screen.textContent = fault ? `${fault.message} (${fault.code})` : words
  bar.value = progress // the whole opening: never back, one only at the first image
})
```

## What loads first: the load priority

The engine loads by where things stand to the camera: ahead and near first, then beside, behind,
then far. The first image waits for what stands ahead near the camera; the far and the sides show
first by their simplified versions (HLOD), then refine. A page ranks its own objects within that
order by one load priority scale, from 0 (the highest) to 255 (the lowest), or one of five words:

| Word       | Mark | What it does                                                             |
| ---------- | ---- | ------------------------------------------------------------------------ |
| `critical` | 0    | Loads before everything; the first image waits for it wherever it stands |
| `high`     | 64   | Loads before the normal objects of the same place                        |
| `normal`   | 128  | The default                                                              |
| `low`      | 192  | Loads after the normal objects of the same place                         |
| `deferred` | 255  | Loads after everything; the first image never waits for it               |

An object holds it as `loadPriority`, a word written read as its mark (`LOAD_PRIORITY`); the
meshes under it read it unless one was written on them, `normal` included: a trailer written
`normal` under a `critical` vehicle loads normal. A model takes it as it loads, a partition's
source as it is added:

```js
const player = await world.scene.load('player/manifest.json', { priority: 'critical' })
skyline.loadPriority = 'deferred'
partition.addSource({ object: vehicle, priority: 'high' })
```

Give `critical` to what the player must see at once — the player, their vehicle, the world's
interface —, `deferred` to what may come late. A value the scale does not take is refused by name.
