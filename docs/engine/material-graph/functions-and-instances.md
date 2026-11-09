# Functions, instances, collections and previews

**One compile a program** (`materials/graph/compileOnce.ts`): `compileGraph` keeps the compiled graph
by the graph's whole program text (`GraphStore.signature`: domain, nodes, outputs, textures by
identity, closures, functions — kept by the graph while its `shape` stands, carried by a copy) and
every option given, by name (a declaration — the sample, the request — by the object, which a pass
makes once at its module's load: `SHADOW_COLOR_SAMPLE_WGSL`). A refusal is thrown as it comes and
kept here by none: the pass that asked keeps it for the graph's shape (`compileKept`). A compile
reads no parameter value: the host fills
them per graph (`Slots.fill`), so one compiled program serves every graph of one text — an instance,
a copy, the session's own copy of a page's material. The last 256 asked are kept; `graphCompiles`
counts real compiles (what a test proves sharing by). A check (`CompileOptions.check`,
`material.check`) is compiled at each ask and kept by none: it writes what it finds to its own
`GraphCheck` as it goes, which a kept program would not write again, and a normal ask is never
served what a check compiled past its refusals. A graph that calls functions is checked as its
flattened graph, apart (a `GraphCheck` of its own), each refusal written to the caller's check
under the node it stands for (`origin`): the call, for a function's node.

**Functions** (`world/material/graph/functions.ts`, `calls.ts`, `flatten.ts`): a `MaterialFunction` is
a `CallGraph` with `functionInput` nodes (name, type, preview value, `usePreviewValueAsDefault`, an
optional `preview` wire) and an ordered list of outputs (`results`). A graph holds the functions its
`call` nodes run by name and hears them (a function's write bumps the caller's `shape`); its
signature adds theirs. Compiling a graph that holds functions compiles `flattenCalls(graph)`: each
call replaced by the function's nodes, at any depth, a `functionInput` keeping its place with the
call's wire in `preview` (Unreal's `FunctionInput::Compile`), or marked `called` where the call wires
nothing and the input takes no default, refused only once reached. The `functionInput` handler
(`nodesFunction.ts`) casts as `ValidCast`: a scalar repeated, a wider vector cut, a narrower one
refused. The flat graph's `origin` names, for each of its nodes, the caller's node — the call, for a
function's node —, which a refusal is placed on (`placedError`). `holdsNode` reads a kind through
functions (the merged cells' `objectPosition` test).

**Instances** (`graph/instance.ts`, `materialInstance.ts`): a `GraphInstance` defines its `nodes`,
`outputs`, `closureNodes`, `textures` and `functions` as its parent's very objects and its `shape`
and `closureRoot` as the parent's, read when asked; its `version` is its own writes plus the
parent's, its `values` the parent's with its `overrides` over them, made again once one moved. Its
signature is the parent's: one compile, one program id, one resolve class and module, one
transparent function. Node, output and closure writes throw. A material instance is a `Proxy` of its
parent: every field read from it, `graph` the instance of the parent's current graph, `version` its
writes plus the parent's, `_listeners` a relay that hears the parent only while it is heard; a field
written throws. Its `clone` is a plain material with a plain graph holding its values — what a world
keys and keeps as its entry, so a parent's later write changes the page's material, never the
entry under the session's feet. An instance writing nothing has its parent's `materialKey`: one
entry for both. A world's table keeps an instance's copy as an instance over one copy of its
parent (`heldMaterialCopy`, `heldCopy`): taken once while the parent's version stands, its signature
carried, and shared by every instance of it, so a thousand instances add the parent's nodes once.

**Collections** (`graph/collections.ts`): a `collectionParameter` node compiles to a vector slot named
`@collection/name` (`collectionSlot`). A graph that reads one (its functions' reads among them) is
written, as `set` writes, the collection's value at once and at each write, through a channel by
collection name holding each graph weakly (`followCollection`): a write compiles nothing. A graph
tells a write of its values alone apart (`GraphStore.set`), and so does the material wearing it, to
its meshes (`SceneLink.values`): the world writes them into the material's entry in place
(`writeValues`) — no key built, no mesh read again —, the entry let go of the key of the values it
held, and the next frame hands the entry to the session, which rewrites its record. An entry two
materials share, a mesh of several materials, a volume's or a decal's, or a material written
otherwise since its last read is read again as any write. A copy (`clone`) follows nothing. The
reference keeps the collections in one uniform buffer a scene binds (`FMaterialParameterCollectionInstanceResource`):
here each reading graph's record holds the value.

**Previews** (`materials/graph/preview/`): `previewProgram` flattens the graph into an unlit surface
whose `emissive` is the node — a texture object read through a `textureSample` —, compiles it with
the previews' own colour read (`colorSample` over eight texture bindings, each with its sampler and
its mips: `createTileScratch`, `prepareHostReductions`) and wraps it in a compute program that fills
`MgContext` for each pixel of a unit square and its two neighbours (footprints by neighbours).
`previewRun.ts` runs it on a device opened once (`gpuOf`, `requestAdapter`), or the one given, its
pipeline the one the device keeps for its text (`noteCreated`, `cachedBuild`), and reads the pixels
back through the device's capture ring (`readGpuBuffer`); the run is a family of its own
(`graphPreview`), so `capture.graphNode` downloads it on first use, and no page before its first
image.

**Readiness:** a graph's resolve class is asked at the frame entry (`askShadeClasses`) and compiled
off the frame; `deviceAnswer` holds the frame on it, and a capture (`captureAside`) and
`flushWebgpuPages` (`world.awaitPages`) wait for it (`graphProgramWait.test.ts`).
