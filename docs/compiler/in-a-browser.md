# In a browser

The compiler runs in a page too: the same Rust compiler built for WebAssembly (WASI preview 1 with
threads, `trillion3d-compiler.wasm`), with the same options, events, answer and folder as the
native one. `prepareInBrowser` (`trillion3d`, browser entry) takes the model's files as bytes and
returns `prepare`'s result and the compiled folder, file by file. Its run is the `browserCompiler`
family, fetched by the first call: a page that compiles nothing downloads none of it. It is the
engine's module `compiler`, on by default ([Modules](../sdk/modules.md)): a host may leave its files
out for a project that switches it off, and a host that leaves them out makes `prepareInBrowser`
and `listNodesInBrowser` fail with `FAMILY_LOAD_FAILED` — they name no world, so no world's switch
refuses them first. The page keeps the compiled module, by its address, once compiled.

```ts
import { prepareInBrowser } from 'trillion3d'

const files = new Map([
  ['scene.gltf', new Uint8Array(await (await fetch('/models/scene.gltf')).arrayBuffer())],
  ['scene.bin', new Uint8Array(await (await fetch('/models/scene.bin')).arrayBuffer())],
])
const compiled = await prepareInBrowser(
  { files, main: 'scene.gltf' },
  {
    resourceBaseUrl: '/assets/scene/',
    hlod: { levels: 3 },
    onProgress: (event) => bar.set(event.ratio ?? 0),
    signal: controller.signal,
  },
)
// compiled.files: Map<'native/full/<key>/clusters.json' | …, Uint8Array>, the cache folder
const model = await world.scene.load(compiled) // read from those bytes: no server, no request
```

| Option                 | Meaning                                                                                                                                          | Default                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| every `prepare` option | the same job options as the command line, `hlod` and `partitionGrid` among them                                                                  | as `prepare`                 |
| `scope`                | `full` or `slice`                                                                                                                                | `slice`                      |
| `triangleBudget`       | triangles the model keeps                                                                                                                        | `150000`                     |
| `threads`              | the compiler's threads, each a worker, at most `MAX_THREADS` (64)                                                                                | the page's cores, at most 64 |
| `ramBudgetMb`          | the admission's memory, at most `MAX_WASM_RAM_BUDGET_MB` (3584) of the 4 GiB a module addresses                                                  | `3072`                       |
| `cache`                | the folder a previous compilation of the model returned: what did not change is kept ([Reusing a compiled folder](reusing-a-compiled-folder.md)) | none                         |
| `signal`               | stops the compilation as a cancel line stops the native one ([Cancellation](cancellation.md))                                                    | none                         |
| `compilerModule`       | the module's address                                                                                                                             | beside the SDK's module      |

- **Progress.** `onProgress` receives the native compiler's events ([Events](events.md)), each with
  its `ratio`, a whole-job estimate from 0 to 1 that never goes backwards: a page's bar is
  `ratio × 100 %`. `peakRssBytes` is the module's memory.
- **Memory.** A job's memory ends at its `ramBudgetMb` and the room no budget counts: left out, at
  `3072` MB, 512 MB below the most a job may be given (`MAX_WASM_RAM_BUDGET_MB`, 3584). An
  allocation the module's memory cannot give is told by the compiler itself, an event
  `memoryRefused` with the bytes it asked (`asked`), the alignment it asked them at (`align`) and
  the bytes its memory had reached (`reached`), then the job stops: `COMPILER_MEMORY` when the
  allocation, with what its allocator adds at that alignment, did not fit within the job's end —
  its budget spent, raise it —, `MEMORY_REFUSED` when it did and the browser refused to grow the
  memory.
- **Files.** The sources lie under `/input/`, the cache under `/cache`, in a tree held in memory;
  the module reads and writes them through WASI. A path in a source (a glTF's buffer, an OBJ's
  library) is read beside `main`, as on a disk.
- **Threads.** Each thread is a worker on one shared memory: the page must be cross-origin isolated
  (`Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp` or
  `credentialless`), as threaded physics already asks.
- **GPU.** Every step the native compiler runs on its GPU — the HLOD's atlases and shells, a mesh's
  distance field where it [takes the GPU](distance-fields.md#distance-fields) — runs on a WebGPU device of the page's GPU, opened by the host worker: an HLOD
  builds in the browser as on a machine. A material graph the job names is translated before the
  run as `prepare` translates it, and baked by the same program ([Graph
  materials](hlod/graph-materials.md#graph-materials)). A distance field is the CPU's byte for byte either way, and a
  page does not learn that the processor emulates its GPU, which then measures the field all the same; a
  baked texel follows the GPU, as natively.
- **Errors.** A refusal or a failure rejects with an `EngineError` carrying the compiler's code
  and, for a code the compiler printed, its public id, cause and action in `details`, the id
  leading the message as the CLI prints it; a source path that leaves its folder (absolute, `.`,
  `..` or an empty name) with `INVALID_OPTIONS`; a cancelled compilation with `CANCELLED`.

## Listing a source's nodes

`listNodesInBrowser(source, options?)` lists the nodes of `source` as its compile would publish
them, compiling nothing: FBX, USD, OBJ and `.blend` converted as a compile converts them, each node's
`index` (its rank: what a rule's `match.index` names, as `{ "match": { "index": 12 } }` sets
`hlodInstance` for that object alone in `objectSettings`), `name` (`null` for none), `parent`,
`mesh`, `meshName`, `materials`, `extras` and `settings` ([Invocation](invocation.md#invocation)),
and the scene's `roots`. It takes `prepareInBrowser`'s options, `resourceBaseUrl` not
needed, and returns the cache folder beside the list, `files`: a converted source's scene lies in
it, which a `prepareInBrowser` of the same model handed it as `cache` does not convert again.

## Fitting a ragdoll

`ragdoll.refit(root, { source, ragdoll })` and `ragdoll.fitPart(root, bone, { source, asset })`
fit the ragdoll of a model, or of skinned meshes built from its file under `root`, in the page by
the compile's own fit (`--fit-ragdoll`, [Ragdoll](ragdoll.md#fit-at-run-time)), with
`listNodesInBrowser`'s options and run. On a root under the scene of a world whose `compiler` module
is off, both are refused (`MODULE_OFF`) before anything is fetched; switched off while the fit's code
arrives, its WebAssembly is fetched or its workers run, the fit is refused at once with the same
refusal, its run stopped as its own `signal` stops it.

## Building the module

`pnpm run build:compiler-wasm` builds it for `wasm32-wasip1-threads` and places it beside
`packages/sdk-browser/src/compiler/`. A local setup, as the other modules': `rustup target add
wasm32-wasip1-threads`, and [wasi-sdk](https://github.com/WebAssembly/wasi-sdk) (its C and C++
compilers and libraries, for ufbx, meshoptimizer and the physics cook), named by `WASI_SDK_PATH`.
