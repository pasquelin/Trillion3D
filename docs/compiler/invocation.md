# Invocation

```
trillion3d-compiler source cache slice|full triangleBudget resourceBaseUrl
trillion3d-compiler source cache slice|full triangleBudget threads ramBudgetMb resourceBaseUrl
trillion3d-compiler source cache slice|full triangleBudget threads ramBudgetMb resourceBaseUrl simplification
trillion3d-compiler --args FILE
trillion3d-compiler --jobs FILE|-
trillion3d-compiler --list-nodes source cache slice|full triangleBudget resourceBaseUrl …
trillion3d-compiler --fit-ragdoll[=[ranks]] source cache slice|full triangleBudget resourceBaseUrl …
trillion3d-compiler --version
trillion3d-compiler --build-inputs
```

5, 7 or 8 positional arguments plus the flags below anywhere, the last of each kept
(`compiler/args.rs`). Flags are a job's fields in `JOB_FIELDS` order
(`packages/sdk-core/src/contracts/compilerAbi.ts`, printed into `shared_math/abi.rs`;
`meshBuildAbi.ts`, `objectAbi.ts` into `shared_math/abi/meshes.rs`). Invalid JSON or an out-of-range
value: `INVALID_OPTIONS` naming the field (`compiler/validate.rs`). Another argument count: usage,
`INVALID_ARGS`, exit 2. `--args FILE` reads the command line — any form above but `--args`
itself — from `FILE`, a JSON array of strings: a job's options grow with what they name (a material
graph's translation carries its code) past what a system lets a command line hold (32,767
characters on Windows), so Node's `prepare` and `listNodes` always hand a job over in a file
(`ARGUMENTS_FILE_OPTION`, `sdk-node/src/compiler/process.mts`); a file that does not read as such
an array: `INVALID_ARGS` naming it, exit 2. `--list-nodes` before a job's arguments lists its source's nodes rather
than compiling it: the scene the compile would publish — converted by its driver, its instances,
splines and assemblies laid out —, printed on the output as
`{ "status": "ready", "nodes": [{ "index", "name", "parent", "mesh", "meshName", "materials",
"extras", "settings" }], "roots" }`, each node's `index` its rank, which a rule's `match.index`
names, `materials` its primitives' material names in order, `extras` as written, and `settings` the
job's `objectSettings` resolved for it as the compile reads them, with `hlod` the layer its object
enters (`null` for none); a node whose own settings do not read has `settings: null` and the
refusal's `code` and `message` in `refusal` (`compiler/build/listing.rs`; Node's `listNodes`, the
page's `listNodesInBrowser`). `--fit-ragdoll` before them fits the source's ragdoll rather than
compiling it, the compile's own fit with the job's `--ragdoll=` ([Ragdoll](ragdoll.md#ragdoll)):
`{ "status": "ready", "ragdoll": … | null }`; `--fit-ragdoll=[12,40]` makes the bones of those node
ranks parts too (`compiler/build/fitting.rs`; the page's `ragdoll.refit` and `ragdoll.fitPart`).
`--version` prints versions, drivers and platform as
JSON. `--build-inputs` prints the files hashed into the implementation hash (`build_inputs.rs`).

| Argument | Meaning | Default |
| --- | --- | --- |
| `source` | Folder with `manifest.json`, a `.gltf`/`.glb`, a file of [Input formats](input-formats.md#input-formats), or a folder of such files merged into one scene | required |
| `cache` | Output folder, created if missing; one source per cache (pruned after each compile) | required |
| `scope` | `slice` keeps whole mesh instances up to the triangle budget, the smallest one alone when none fits; `full` keeps everything; a source showing no mesh is `IMPORT_EMPTY` in either | required |
| `triangleBudget` | Positive; `slice` only | required |
| `threads` | Worker threads, 1–64 | auto (every core; cores / workers in a batch) |
| `ramBudgetMb` | Admission budget, at least 64; a job estimated above it: `RAM_ADMISSION_BUDGET_EXCEEDED` | `4096` |
| `resourceBaseUrl` | URL prefix serving the source folder; relative image URIs rewritten against it, an image address leaving the source folder (absolute, remote or climbing out) published `null` | required |
| `simplification` | `qem-endpoints`: coarser levels above exact clusters; `none`: exact clusters alone, each a root; HLOD builds either way | `qem-endpoints` |
| `--textures-format=` | `all`, `bc7`, `astc` or `etc2`: GPU block families cooked beside stored BC, kept where they pass the quality gate ([FORMAT.md](../format/textures.md#textures)) | `bc7` |
| `--hlod=` | HLOD layers and assignment rules, JSON, simple form `{ "levels", "default", "assign" }` or expert form ([HLOD](hlod.md#hlod)) | none |
| `--temporal-antialiasing=` | `off`, `low`, `medium`, `high`, `max`, `true` / `false` ([Temporal anti-aliasing](temporal-antialiasing.md#temporal-anti-aliasing)) | none |
| `--responsive=` | Objects with responsive materials, JSON: exact node name, `{ "regex", "flags" }`, or a match | none |
| `--materials=` | By material name, JSON `{ "name": { "responsive": "medium", "sky": true, "graph": … } }` ([A sky material](a-sky-material.md#a-sky-material); `graph`, a graph's translation by the job's host, [Graph materials](hlod/graph-materials.md#graph-materials)) | none |
| `--voxelize=` | Objects voxelized far away, same forms as `--responsive=` ([Voxels far away](voxels-far-away.md#voxels-far-away)) | none |
| `--partition-scheme=` | `hashSet`, `spatialHash` or `true` ([The partition's grids](the-partitions-grids.md#the-partitions-grids)) | `hashSet` |
| `--partition-grid=` | Main grid, JSON: `{ "cellSize", "loadingRange", "priority", "origin" }` and scheme settings; `true` defaults, `false` streaming off | 128 m cells loaded within 256 m, priority 0, centred on origin |
| `--partition-grids=` | JSON list of `partitionGrid` settings each with a `name`, first is default, not beside `--partition-grid=` ([Several streaming grids](the-partitions-grids.md#several-streaming-grids-partitiongrids)) | one grid |
| `--mesh-build=` | JSON: `{ "storedTangents", "keptTriangles", "trimmedError", "dropNearCollapsed", "alwaysResidentKib", "recomputeNormals", "recomputeTangents", "useMikkTSpace", "computeWeightedNormals", "skinnedWeldPosition", "skinnedWeldNormal", "skinnedWeldTexture", "positionPrecision", "normalPrecision", "tangentPrecision", "voxelRays", "voxelLevel", "voxelBackUp", "voxelSeparable", "voxelNdf", "voxelOpacity", "allowMeshAssemblies", "distanceField", "distanceFieldScale", "distanceFieldTwoSided", "distanceFieldDensity", "distanceFieldMaxResolution", "maxMeshImprints", "meshImprintMinDensity", "meshImprintNormalThreshold", "objects" }` ([Mesh build settings](how-a-mesh-coarsens.md#mesh-build-settings)) | no stored tangent, all triangles kept, no near-collapsed drop, one root page resident, normals rebuilt, MikkTSpace, skinned weld 200 nm, 2·10⁻⁵, 1/1024, density-following position grid, normals 8 bits an axis, tangents 7 bits, 64 voxel rays |
| `--lightmap-bake=` | JSON: `true` defaults, `false` none, or `{ "detailCellSize", "qualityMultiplier", "giSamples", "maxRefinementLevels", "irradianceCaching", "irradianceCacheQuality", "irradianceCacheSpacing", "irradianceCacheCornerRejection", "automaticVolumeExpand", "automaticVolumeLimit", "maximumBrickMemory", "sphericalHarmonicSmoothing", "loadingCellSize", "minBrickError", "skyLight", "volumes" }` ([Baked light volume](baked-light-volume.md#baked-light-volume)) | no bake |
| `--ragdoll=` | JSON: `true` defaults, `false` none, or `{ "minBoneSize", "minWeldSize", "minVertices", "vertexWeight", "bodyForAll", "radiusPercentile", "mass", … }` and every other number of the fit's laws ([Ragdoll](ragdoll.md#ragdoll)) | fitted to every skinned model |
| `--object-settings=` | JSON: `{ "spatiallyLoaded", "skinnedInstance", "drawDistance", "runtimeGrid", "farField", "hlodInclude", "hlodInstance", "objects" }` ([Object settings](the-partitions-grids.md#object-settings)) | every object streams, no skinned instance |

```sh
trillion3d-compiler scenes/city/city.obj cache/city full 150000 8 8192 /assets/city/ qem-endpoints
```

A busy cache is waited for, then refused (`CACHE_LOCKED`); `TRILLION3D_CACHE_LOCK_WAIT_MS`, the only
environment variable read, sets the wait (ms; `0` refuses at once).
