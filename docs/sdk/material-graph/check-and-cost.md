# Checking a graph, its cost and its nodes

```js
import { material } from 'trillion3d'

const g = material.graph('surface')
const wide = g.add(g.constant(1, 2, 3), g.constant(1, 2)) // node 2: float3 against float2
const long = g.appendVector(g.constant(1, 2, 3, 4), g.constant(1, 2, 3)) // node 5
g.output('baseColor', g.multiply(wide, long))

await material.check(g)
// [{ node: 2, output: 'baseColor',
//    message: 'Material graph: arithmetic between float3 and float2 is undefined' },
//  { node: 5, output: 'baseColor', message: "Material graph: Can't append float3 to float4" }]

const ok = material.graph('surface')
ok.output('baseColor', ok.channel(ok.textureSample(texture, { uv: ok.texCoord(0, 2, 2) }), 'rgb'))
ok.output('worldPositionOffset', ok.multiply(ok.vertexNormal(), 0.1))
await material.cost(ok)
// { vertex: { instructions: 1, textureReads: 0, outputs: ['worldPositionOffset'] },
//   pixel: { instructions: 6, textureReads: 1, outputs: ['baseColor'] },
//   samplers: { used: 1, max: 16 }, textures: { used: 1, max: 2048 } }
```

- **`material.check(graph, { blend, lit })`** resolves to every refusal compiling the graph meets,
  as the pass of its domain compiles it: `{ node, output, message }` each, by node rank. `node` is
  the node whose own compile fails (a node that only reads a refused one is not named), `output` the
  output being compiled when it was found (none for a node refused for itself: an input left
  unwired, a property, a texture it lacks), `message` the refusal's words. The compile goes on past
  each refusal, so every refused node is named, each once. Empty where the graph compiles: a world
  then draws it. `blend` (`'opaque'` by default, `'mask'`, `'blend'`, `'alphaComposite'`,
  `'alphaHoldout'`) and `lit` (true by default) say how a surface wearing it reads it: an opaque
  surface reads no `opacity`, an unlit one its emission, opacity or mask and offsets alone, a
  blended one (`'blend'`, `'alphaComposite'`) is drawn by the transparent pass, which reads its
  refraction, and one that holds out (`'alphaHoldout'`) reads its opacity and offsets alone; every
  surface pass carries the vertex colour. A decal's graph is read as the decals' pass reads it, with
  no normal under `'alphaComposite'` ([decals](decals.md)).
- **Every `INVALID_MATERIAL` error of a graph names its node** in `details.node`: a node refused as
  it is added (the rank it would have taken), a saved graph's node out of order, the validation's
  refusals and the compile's — a type error names the node whose operation fails, a cast to an
  output's type the node wired to it.
- **`material.cost(graph, { blend, lit })`** resolves to the cost of the program it compiles to, as
  the reference's material stats show it: for the stage that places the vertices (the world position
  offset, the displacement) and the stage that shades the pixels (every other output read),
  `instructions` — the operations the compiled functions are written with, every branch counted,
  each operator, conversion and call one (a texture read, a noise each one call) —, `textureReads`
  — the reads of a texture they make, a coordinate evaluated again at the pixels beside a read's
  footprint reading again where it holds a read — and the `outputs` evaluated; `samplers` — the
  colour atlas's one sampler every texture is read through, against the sixteen a WebGPU stage is
  granted —; `textures` — the textures read, each once, against the atlas's 2048 slots. A graph that
  does not compile is refused (`INVALID_MATERIAL` naming its node).
- The compiler is fetched by the first check or cost, or by the first world whose scene holds a
  graph (the `materialGraph` family), not with the page's first module: a page that neither draws
  nor checks a graph never downloads it.
- What the passes refuse after a compile — a cutout or an offset that reads what a raster has not, a
  post-process graph that reads a texture — is not a refusal of the compile: it is named at the
  first image that draws it ([Compile failures and late joins](refusals.md)).

**The node table.** `MATERIAL_GRAPH_SCHEMA` (`trillion3d/llm`) lists every node kind with its input
wires (`inputs`, the `required` ones), the properties it starts with (`props`, a `const…` property
the constant of the input of that name), its outputs' component masks (`outputs`) and the sentence
of the call that adds it (`description`); every output with its type and fallback (`outputs`); and
the outputs each domain reads (`domains`).
