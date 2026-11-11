# Loading a model, to its first image

What happens between a compiled model's pages being read and the first image that draws it, for a
skinned model (Hero: 425 336 triangles, 47 bones), and whether each step overlaps the page loading.
Paths are under `packages/sdk-browser/src/`; lines are those of the commit that wrote this page.

Two paths lead there. A world that draws nothing yet opens its first session on the models it was
asked to load (**open path**: the editor's character tab, a model loaded into a fresh world). A
world that already draws joins the model into its running session (**join path**), a session
opened on an empty scene included: it holds no GPU cut, and the cut made over the model is its
first (`placement/growth/grownCutStart.ts`).

## The rule

A pipeline is a program the device compiles once; on a Mac the first compile of new shader text is
Metal's, and lasts seconds for the large programs. So:

- **Asked as soon as its need is known**: at the model's manifest read, or the prepare's start, not
  when a frame first binds it. Nothing awaits it there; whoever binds it later finds it built or
  building on the device.
- **Built once a device**: every build goes through the device's cache, keyed by what the
  pipeline is made of (`gpu/core/pipelineCache.ts`): a later session on the same device — reopened
  on another setting, after a failure — binds the pipeline the first one compiled. What it is made
  of is named by the hash of its text, the texts compared where a key is found, so two texts of
  one hash are never one pipeline; a pipeline of a graph's class or a decal's program is let go,
  its texts with it, once the last owner that asked it lets it go (`releasePipelines`), never one
  the engine asked for itself. A world holds one device ([The engine](the-engine.md)); two worlds
  share pipelines only where they share a device.
- **The first frame waits only for what it binds** (`held`, asked); a candidate compiled ahead of
  the pass that will bind it (`started`) holds neither the prepare nor a frame: its pass draws once
  it lands, as a texture streams in.

## Open path

| # | Step | Code | Overlaps the page loading |
| - | - | - | - |
| 1 | Manifest read; the families its primitives draw with started (a primitive that deforms: the deformation code) | `scene/manifestRead.ts:16`, `session/world/models/loadedModel.ts:318` | **Now**: the deformation chunk downloads beside the scene's reads (was: fetched at step 9) |
| 2 | Scene tables and resources read | `session/world/models/loadedModel.ts:327` | yes (the read itself) |
| 3 | The session opens once the models asked are in the scene | `session/world/runtime.ts:180`, `session/world/loader.ts` | no: it waits for step 2 by design (one session on all models) |
| 4 | Device, page queue and scene beside each other; the camera; the renderer chunk | `session/prepare.ts:153`–`187` | yes |
| 5 | Lights, distance fields, cards and baked light read; the page's own lights, environment and lit view declared into the store after the file's (`ExplorerSource.lights`) | `session/engine.ts:255`, `session/world/runtimeParts.ts` (`declareLights`) | **Now** read together (were three reads in a row); the page's lights before the engine prepares, so the lit programs compile at prepare, not at the first frames |
| 6 | Prepare starts: the deformation stage's pipelines asked | `frame/prepare/preparePages.ts:34`, `deformation/stages.ts` | **Now** compiled beside steps 7–13 (were compiled after step 9) |
| 7 | Lit program and temporal programs | `frame/prepare/preparePages.ts:62`, `:67` | the lit program compiles on, awaited at step 14 |
| 8 | Unpaged vertices, transparent compaction | `frame/prepare/preparePhases.ts:38`, `:54` | serial, small |
| 9 | Deformation geometry, its code awaited (arrived at step 1) | `frame/prepare/preparePhases.ts:80`, `deformation/prepare.ts` | yes |
| 10 | Page cache grant, frame targets | `frame/prepare/preparePhases.ts:84`, `:93` | serial, no compile |
| 11 | Deformation compute (skinning, bank pass) made | `frame/prepare/preparePhases.ts:97`, `deformation/compute.ts` | **Now** beside step 12, awaited after it (was awaited before it) |
| 12 | Textures, blend resources, visibility programs: rasters, resolve classes per material class, decode and bins, Hi-Z, reflection kernels (candidates) | `frame/prepare/preparePhases.ts:103`–`105`, `frame/prepare/visibility.ts:94`–`117` | the four visibility programs side by side |
| 13 | Frame pipelines asked (`askFramePipelines(rt, true)`: what the first image binds, the effect chain's kinds and the fused velocity of a blur held too); direct lights; shadow (VSM) pipelines, global passes and the cut side by side; cover pages read; the blue noise's texture made, a white noise until its file lands | `frame/prepare/preparePhases.ts:127`–`136`, `frame/prepare/blueNoiseAsk.ts` | **Now** the noise's 3 MB are read at a low priority and awaited by no image, the light alone (was: awaited by the prepare) |
| 14 | The lit program; the compositions that finish its image asked, held; the compiles the first frame binds; then what no frame waits for started (`startProgramsAhead`: the cards' capture classes, the scene's displaced classes, the front and object-shadow stages, the reduced translucency's temporal steps, the water's subgroup list) | `frame/prepare/preparePhases.ts`, `frame/loop/framePipelines.ts` | **Now** only the asked ones (was every compile in flight, candidates included); the started ones issued after them, never sharing the compiler with them |
| 15 | Frames: each asks what it binds (`askFramePipelines`), by the options and the scene's content, never by the view, and starts what it does not wait for (`startProgramsAhead`); a frame is held while an asked one compiles, a started one never | `frame/loop/framePipelines.ts:121`, `frame/loop/deviceAnswer.ts:40`, `frame/loop/hold.ts:165` | held frames run no cut: streaming waits; only pipelines the frame binds hold it |
| 16 | First image withheld until the view loaded: cover, cut read back, records, cells shown | `frame/loop/firstImage.ts:38`, `frame/loop/unsettled.ts:148` | the view's own streaming |

## Join path

| # | Step | Code | Overlaps the page loading |
| - | - | - | - |
| 1 | Manifest read: the running session told (`Engine.foreseeManifest`), which asks the deformation stage's pipelines of a model that deforms | `session/world/models/loadedModel.ts:321`, `session/world/worldParts.ts`, `placement/append/webgpuAppend.ts:151` | **Now** compiled beside the scene's read (were compiled at the first source's join) |
| 2 | Scene tables and resources read | `session/world/models/loadedModel.ts:327` | yes |
| 3 | Rows written, texture caches handed, partitions primed | `session/world/models/modelJoin.ts:167`–`170` | yes |
| 4 | Each source joins, one after the other | `session/world/models/modelJoin.ts:174`–`178` | serial: each grows the catalogue, the pool and the cut the next one reads |
| 4a | Its textures taken into the atlas, one at a time | `placement/append/webgpuAppend.ts:53`, `frame/io/appendTexture.ts:48` | serial by design: each draws its lane from the pool the last one left |
| 4b | Collected; coplanar layer slots; transparent pass growth | `placement/append/webgpuAppend.ts:127`–`136` | — |
| 4c | Deformation code and compute | `placement/append/webgpuAppend.ts:140`, `deformation/growth.ts:41`–`43` | **Now** found built or building (step 1) |
| 4d | Its resolve classes compiled before it enters any table, its graphs' over the session's rasters once those hold their cutouts and offsets | `placement/append/webgpuAppend.ts:80`, `placement/append/classGate.ts:41` | no: a class key needs the surface's atlas slots and geometry, known only once collected; one class is compiled once and shared by every later source |
| 4e | Page pool grown, cover pages read, roots wait to join the cut | `placement/append/webgpuAppend.ts:84`–`95` | — |
| 5 | World DAG roots | `session/world/models/modelJoin.ts:184` | — |
| 6 | Frames draw the model as its pages arrive; a mesh moved to another row draws from its old row until the new one is resident (`sourceResident`, `handOver`, at most `LIVE_MS`), its roots joined in the change list of the frame that draws it (`joinLanded`) | `placement/append/webgpuAppend.ts:180`, `session/world/seats.ts:242`, `session/world/residentWait.ts:13` | the frames' own streaming |

Beside the steps, nothing else holds the model back: the material table's records are written by
the frames from the surfaces worn (`materials/table/materialTable.ts`), no compile among them; the
shadow pool and its layout are made with the direct lights (`frame/prepare/lights.ts:34`), their
pipelines at open step 13; the skinning palettes and bank tracks are posed by the deformation's
first pass of each image (`deformation/compute.ts`); the only warm-up, an HLOD actor's
(`frame/prepare/hlodWarm.ts`), holds a level switch, never a model's first image.

## What to measure

In Chrome, with shader text the machine has never compiled (a new build), on the editor's character
tab with Hero: the time from the page's navigation to the `first-image` diagnostic
(`sinceNavigationMs`), and from the last page read to it; then the same build again (Metal's cache
warm). The trace of why each frame was held (`world.diagnostic.why`) names the compiles the frames
waited for (`heldCompiles`).
