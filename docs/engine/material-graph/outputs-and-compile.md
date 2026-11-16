# Outputs and compile

**The outputs** (`graph/outputs.ts`): twenty-seven, with type and default: `baseColor` float3 0 0 0,
`metallic` 0, `specular` 0.5, `roughness` 0.5, `emissive` float3 0, `opacity` 1, `opacityMask` 1,
`normal` float3 0 0 1, `ambientOcclusion` 1, `subsurfaceColor` float3 1 1 1, `anisotropy` 0,
`tangent` float3 1 0 0, `clearCoat` 1, `clearCoatRoughness` 0.1, `refraction` 1,
`worldPositionOffset` float3 0, `shadingModel` 1, `pixelDepthOffset` 0, `cloth` 0, `displacement`
0.5, `clearCoatBottomNormal` float3 0 0 1.

- Water: `scatteringCoefficients` float3 0, `absorptionCoefficients` float3 0, `phaseG` 0,
  `colorScaleBehindWater` float3 1. A surface whose graph wires one is single-layer water
  (`isWaterGraph`); `opacity` is its base material's coverage; reads `refraction`.
- Thin translucent: `transmittanceColor` float3 0.5, `surfaceCoverage` 1. A lit surface whose graph
  wires one is thin translucent (`isThinTranslucentGraph`): `opacity` is its lit layer's coverage.
- A translucent surface reads `pixelDepthOffset` too.

A domain lists what it reads (`DOMAIN_OUTPUTS`):

- Surface: all (`outputActive`, by `alphaModeOf`: opacity only when it blends, mask only when masked,
  refraction only where the transparent pass draws it; unlit reads only `emissive`, opacity or mask,
  `worldPositionOffset`).
- Light function: `emissive`. Volume: `baseColor` (albedo), `subsurfaceColor` (extinction),
  `emissive`.
- An output not read, or inactive, takes its default and is not compiled. A lobe (`anisotropy`,
  `clearCoat`) is on where its output is wired.

**The compile** (`materials/graph/compile.ts`) translates each wired output into WGSL `let` lines,
one function `mg<Output>(ctx: MgContext, g: MgValues)` each. A node is translated once
(`State.value` memoises by node), its component mask applied.

- Value types: `flex` (scalar constant, any width), `f1` to `f4`, `texture` (`graph/valueType.ts`).
  A scalar with a vector repeats (`splat`); vectors of different widths are refused; a cast
  (`value.ts`) may repeat a scalar, cut components or fill with zeros where the use allows.
- Constants fold (`arith.ts`, `vector.ts`, `choose.ts`): zero or one factors, equal or
  constant-alpha `lerp`, a power of 0 or 1, a base 0, a choice between constants; a function of a
  constant with no finite value is refused. An output is cast to its type (`forceCast`).
- A divisor every pixel shares (`Emitter.uniform`) is held to at least 1e-5 in magnitude (`divide`,
  `fmod`); `normalize` holds squared length to 1e-10; `round` goes up at a half.
- Noise: one block (`noiseWgsl.ts`), included when the graph calls `mgNoise` (`Uses.noise`).
  Vertex colour (`Uses.colour`, read from `MgContext.vertexColor`) is not filled by any pass: a
  graph reading it is refused
  (`CompileOptions.vertexColor`). Errors are `INVALID_MATERIAL` with the node.

**The node of a refusal.** `State.value` names the node it translates on a refusal that names none
(`namedAt`, `graphCheck.ts`), as the reference names the expression on top of its stack
(`FHLSLMaterialTranslator::Error`): the innermost node whose own translation fails, since a reader
rethrows its input's refusal named already. The refusal is kept by node (`State.failed`), so each
reader of a refused node is refused at once. A cast to an output's type (`compileOutput`) names the
node wired to the output; a node refused as it is added (`GraphStore.addNode`) the rank it would
have taken.

**The check** (`CompileOptions.check`, a `GraphCheck`) runs the same compile to its end: each node
is validated apart (`validateNode`, the validator `validateGraph` loops), a refused node is not
translated, a refusal is noted once by node and words, and an output that does not compile takes its
fallback (`guarded`), so that the next output, slab or operand is compiled too. A node whose
translation fails has its other inputs translated (`State.translated`), so that a refusal beside the
first is found too; a reader of a refused node is refused by it, silently. A failure that is not
`INVALID_MATERIAL` is the engine's, and thrown. `checkGraph` (`graphCode.ts`) compiles as the pass
of the domain does (`passOptions`: a blended surface by the transparent pass, without vertex colour,
any other by the opaque resolve, with it; the image's pass with it; a light function and a volume
without) and sorts the refusals by node.

**The cost** (`graphCost.ts`) reads the functions a compile wrote: `wgslCount.ts` counts each
operator, conversion and call of a body (a constructor, a literal, its sign, a field none; template
arguments are no comparisons), every branch once; a call of `colorSample`, `mgSampleLevel` or
`svtSample` is a texture read. The world position offset and the displacement are the vertex stage,
the other functions the pixel stage. Samplers: the colour atlas's one where a texture is read, of a
stage's sixteen; textures: the colour slots of `Slots`, of the atlas's `MAX_TILE_SLOTS`.
`material.check`, `material.cost` and `material.parameterValue` (the value a parameter takes where the
graph is drawn: the one written, an instance's own else its nearest parent's, else its first node's
default) load the `materialGraph` family (`graphCode.ts`), so the compiler stays out of the CDN core.

**The compiler on demand** (`graphCompiler.ts`). The passes that compile a graph they draw — a
surface's program, the post-process pass, the light functions' atlas, the fog's voxels, the
heterogeneous volumes, the decals — reach the compiler through one door, `compileHeld`, which reads
it from the `materialGraph` family: a page whose scene holds no graph never downloads it. While it is
absent (`compilerAbsent`) — on its way, or its round refused and the pause before the next running —
`compileKept`, which every compile goes through and which keeps what a compile throws as the graph's
refusal, answers none and reaches no compile: every domain reads that as a graph with no program
yet, and what is kept is only ever a compile's answer.
- A session's preparation starts its round, once a device is granted, where its scene holds a graph
  in any domain — its surfaces, decals, fog objects, heterogeneous volumes, post-process materials,
  lights' functions (`sceneGraphs.ts`) — and waits for that round before its first frame asks a
  program (`graphsArriving`), so its first image wears every graph; an object joining waits for it
  before it reads any program, its blend programs' included (`joinWebgpuSource`), and so do a world
  DAG's roots whose actors wear a graph a page wrote on the scene's materials (`addWebgpuWorldRoots`);
  a session closed, or a later write overtaking the join, during that wait ends it there, nothing of
  it taken.
- A surface read while it is absent — first read, or written in place — is read at once as one with
  no graph, every other value it brings taken (`awaitCompiler`): before the compiler first arrived no
  surface ever wore a compiled graph. Its record is written again at the first follow after it
  arrived, held as any write in place is while its classes compile; the scene moves in place once
  its rows took it, and the blend programs are built again where a blended surface's graph is not in
  them (`followBlendGraphs`). A record the collector took no longer waits.
- The post-process materials, the light functions' slots — the atlas's and those drawn apart from it
  (`readyMaterial`) —, the decals, the fog's voxels and the heterogeneous volumes draw without their
  graph meanwhile; the closures a pixel keeps are counted again once it arrived. A light function
  waiting for it leaves no image waiting: a view at rest is not drawn again at each image meanwhile,
  however long the family keeps failing, but by the arrival; the surface cache's light then settles
  again over every page where a lamp it evaluates apart from the atlas becomes ready.
- It is asked per session: by its preparation's or a join's wait, or by a pass inside one of its
  frames (`enterGraphFrame`). Its round is followed at each frame's entry (`askGraphCompiler`) as a
  pass slot's code is: waited for at the preparation, swapped in after it; a session that asked it is
  told of its arrival, and of the end of a refused round's pause on the engine's clock, from its first frame on
  (`frame/slots/arrivalTelling.ts`, shared with the pass slots), so a view at rest is drawn again; a
  session that holds no graph neither waits, fetches nor draws again for it.
- A family's refusal is never a graph's: the round refused is told once on the world's error
  channel (`FAMILY_LOAD_FAILED`, `familyRefusals`), the preparation goes on, nothing is kept nor named of the graph, no round
  is asked within the pause, and the first ask after it starts the round that compiles it.

The tests that compile a graph with no session hold the compiler first
(`materials/graph/compilerHeld.fixture.ts`, imported first by each).

**The values** a compiled function reads are one uniform `MgValues`: `v`, a `vec4f` per parameter
name (a scalar reads `.x`), then `t`, the colour-atlas slot of each texture, four to a `vec4u`
(`materials/graph/layout.ts`, `Slots`). `Slots.fill(graph, buffer, offset, slotOf)` writes them;
false while a texture has no slot yet. A texture parameter `name` is one slot, replaced by the
texture `graph.set(name, texture)` gives. `MgContext`: eight texture coordinate sets, world position,
eye, object position, vertex and pixel normals, time (game's and real). A texture read's footprint
is the context at the pixels beside (`mgNeighbour`).

**Textures** are read through the colour atlas (`colorSample`, `materials/virtual/wgsl.ts`), `mipMode`
`none`: footprint from `dpdx`/`dpdy` (`derivatives: 'screen'`) or the context's `ddx`/`ddy`
(`'context'`); `bias` scales it by `exp2(bias)`; `level` uses a one-texel footprint of the level
(`mgSampleLevel`).

**Light functions** (`lighting/lightFunction/graphSlot.ts`) compile the graph for the atlas
(`compileGraph`, screen derivatives) once per material version: `mgEmissive` is the slot's colour,
black where `emissive` is not wired; slot parameters are a 16-byte head (the time twice) then
`MgValues`. Programs are keyed by the graph's text (`SlotPrograms`, `slotPrograms.ts`). A slot is
redrawn when the material or a texture changes, and each image when the graph reads the time
(`GraphSlot.animated`; `LightFunctionAtlas.waiting` and `changes` follow). A refused graph names
`light-function-graph-refused` once and the slot is
drawn from the material's parameters. World position, camera and normal nodes are refused; object
position is zero.
