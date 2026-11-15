# The two forms

Every reader takes either form: `prepare(..., { hlod })`, `prepareInBrowser`, `--hlod=` and a
batch's `jobs[].hlod`. The compiler writes the simple form out as the expert form it stands for
(`packages/asset-compiler-rust/src/hlod/options/simple.rs`), the cache keyed by that expert form:
a host that writes it itself keys the same, but under `hashSet` (the default): there the simple
form's level sizes are not read — each level streams on the main grid's grid doubled, whatever the
main grid —, while a host's layers stream on the sizes they name, under another key. `resolveHlod`
(`packages/sdk-core/src/contracts/hlodOptions.ts`) only writes a rule's patterns as JSON. String =
exact name; regex = `{ "regex": source, "flags": "i" }`. CLI: `trillion3d-compile
'--hlod={"levels":3}' …`. Refused: unknown fields, `levels` not a whole number 1..256, a simple
form's `default` other than `none`, `levels` beside `layers`.

Simple form `{ levels }`: HLOD 0 is `instanced`, coarser levels `merge` layers with the reference's
default settings, each mesh given a cluster DAG (`clusterDag`, a `merge` layer's default): every
level merges every object under its cell, the same triangles at each, and a coarser level, first
drawn twice as far, draws a coarser cut of them; the last is streamed (`spatiallyLoaded: false`
keeps it loaded). Unmarked objects go to the first rule of `assign` that matches them, else to
`hlod0`; a mark (`"extras": { "hlod": "hlod1" }`) names another layer:

```ts
await prepare(source, cache, 'slice', 150000, {
  resourceBaseUrl: '/assets/city/',
  hlod: { levels: 3 },
})
```

| Field | Meaning | Default |
| - | - | - |
| `levels` | Levels incl. HLOD 0, 1 to 256: first `instanced`, others `merge` | `4` |
| `default` | `none`: objects no mark or rule names have no HLOD | `hlod0` |
| `assign` | Rules `{ match, layer }` over the chain's layers, `hlod0` to `hlod{levels - 1}`, as the expert form's | none |

```ts
// Trees start a level up; the rest, unmarked, take hlod0.
hlod: { levels: 3, assign: [{ match: { node: { regex: '^Tree' } }, layer: 'hlod1' }] }
```

`{ levels: 3 }` stands for:

```ts
const merged = {
  builder: 'merge', lodSelection: 'lowest', mergeMaterials: true, textureSizing: 'drawDistance',
  allowDoubleSided: false,
  maps: { normal: true, roughness: true, metallic: true, specular: true, emissive: true },
}
hlod: {
  layers: [
    { name: 'hlod0', builder: 'instanced', parent: 'hlod1', cellSize: 256, loadingRange: 512 },
    { name: 'hlod1', ...merged, parent: 'hlod2', cellSize: 512, loadingRange: 1024 },
    { name: 'hlod2', ...merged, cellSize: 1024, loadingRange: 2048 },
    // To keep the top always loaded: { name: 'hlod2', ...merged, spatiallyLoaded: false }
  ],
  default: 'hlod0',
}
```

```ts
// One level.
hlod: { levels: 1 }
// stands for
hlod: {
  layers: [{ name: 'hlod0', builder: 'instanced', cellSize: 256, loadingRange: 512 }],
  default: 'hlod0',
}
// Never limit the view: the top layer always loaded.
hlod: {
  layers: [{ name: 'hlod0', builder: 'instanced', spatiallyLoaded: false }],
  default: 'hlod0',
}
```
