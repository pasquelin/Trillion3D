<div align="center">

# Trillion3D

### Virtualized geometry for the web — a native Rust compiler and a WebGPU runtime in TypeScript.

[![npm](https://img.shields.io/npm/v/trillion3d?color=2b2d30&logo=npm&logoColor=cb3837)](https://www.npmjs.com/package/trillion3d)
[![WebGPU](https://img.shields.io/badge/WebGPU-page%20raster%20%2B%20compute-2b2d30?logo=webgpu&logoColor=6fa8dc)](#requirements)
[![TypeScript types](https://img.shields.io/badge/TypeScript-types%20included-2b2d30?logo=typescript&logoColor=3178c6)](#requirements)
[![Node 22](https://img.shields.io/badge/Node-%E2%89%A522.18-2b2d30?logo=node.js&logoColor=6da95f)](#requirements)
[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial-2b2d30)](#licence)

**[Site](https://www.trillion3d.com)** · **[Scene editor](https://editor.trillion3d.com)** · **[npm](https://www.npmjs.com/package/trillion3d)** · **[unpkg](https://unpkg.com/trillion3d@1/)** · **[Documentation](https://github.com/pasquelin/Trillion3D/blob/main/docs/README.md)** · **[Issues](https://github.com/pasquelin/Trillion3D/issues)**

</div>

---

Trillion3D draws models of any size in a browser: a native compiler cooks a model once into
streamable clusters, and a WebGPU runtime draws only what the frame sees, under a fixed memory
budget. The [site](https://www.trillion3d.com) has the guides, the API reference and examples; the
[scene editor](https://editor.trillion3d.com) builds a scene in a page.

## Quick start

```sh
npm install trillion3d
```

```js
import { createWorld, object, geometry, material, light } from 'trillion3d'

const world = createWorld('viewer') // the id of a canvas, or the element itself

const ball = object.mesh(geometry.sphere(1, 64, 32), material.meshStandard({ color: 0x8899aa }))
ball.position.set(0, 1, 0)
world.scene.add(ball)
world.scene.add(light.directional({ intensity: 3, position: [5, 10, 2] }))
world.scene.add(light.ambient({ intensity: 0.2 }))

world.camera.position.set(0, 3, 8)
world.camera.lookAt(0, 1, 0)
```

The world owns the scene, the camera, the renderer and the loop, and pauses once the image is
stable: [Create a world](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/create-a-world.md).
Without a bundler, see [the CDN page below](#three-ways-in).

## Three ways in

Every import is the one specifier `trillion3d`; the resolver picks the branch by condition
([Entry points](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/entry-points.md)).

| You are in               | You get                                                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A bundler (`browser`)    | `createWorld` and its families, with no `node:*` module reachable                                                                                |
| Node (`node`)            | `prepare`, `prepareMany`, `listNodes`, `createCompilationJob` and the `trillion3d-compile` command; no DOM or WebGPU                             |
| A worker, any other tool | the common maths, contracts, jobs and diagnostics                                                                                                |
| A page with no bundler   | `trillion3d/module`, the browser entry built as one module (`dist/trillion3d.module.js`), with its workers, chunks and WebAssembly under `dist/` |

A bundler takes `trillion3d` as the entry, the installed workers as module-worker entries, and
copies the WebAssembly modules beside the chunks that name them
([Installation and environment](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/installation-and-environment-api.md)).

**From a CDN, with no install.** [unpkg](https://unpkg.com/trillion3d@1/) serves the package; save
this as `index.html` and open it from a local server or an HTTPS site:

```html
<!doctype html>
<meta charset="utf-8" />
<style>
  html,
  body {
    margin: 0;
    height: 100%;
  }
  canvas {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
<canvas id="viewer"></canvas>
<script type="importmap">
  {
    "imports": { "trillion3d": "https://unpkg.com/trillion3d@1/dist/trillion3d.module.js" }
  }
</script>
<script type="module">
  import { createWorld, object, geometry, material, light } from 'trillion3d'

  const world = createWorld('viewer')
  world.scene.add(
    object.mesh(geometry.sphere(1, 64, 32), material.meshStandard({ color: 0x8899aa })),
  )
  world.scene.add(light.directional({ intensity: 3, position: [5, 10, 2] }))
  world.scene.add(light.ambient({ intensity: 0.2 }))
  world.camera.position.set(0, 1, 5)
  world.camera.lookAt(0, 0, 0)
</script>
```

To serve the module from your own site instead, copy the package's `dist/` whole: the module fetches
its workers and chunks beside it and its WebAssembly and data files from `dist/sdk-browser/src/`,
where the package ships their one copy.

`@1` follows the 1.x line; **pin an exact version in production** (`trillion3d@1.0.0`). jsDelivr
cannot serve the package for now, as it refuses any package over 150 MB
([#1617](https://github.com/pasquelin/Trillion3D/issues/1617)).

## Requirements

- **A WebGPU browser, on a secure context** (HTTPS or `localhost`). There is no fallback to an
  older graphics API: a machine that grants no WebGPU device is refused by name,
  `WEBGPU_UNAVAILABLE`, on `world.ready`
  ([What draws](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/what-draws.md)).
  Catch it to show your own page:

  ```js
  import { createWorld, EngineError } from 'trillion3d'

  const world = createWorld('viewer')
  try {
    await world.ready // resolves once the WebGPU device is granted
  } catch (error) {
    if (error instanceof EngineError && error.code === 'WEBGPU_UNAVAILABLE') showUnsupportedPage()
    else throw error
  }
  ```

  `probeWorldDevice()` asks for the device alone, before any world, and rejects the same way.

- **Node.js 22.18 or newer** for the compiler adapter (`engines.node`).
- **TypeScript types** ship with the package. A browser project enables the `browser` condition
  (`"customConditions": ["browser"]`) and installs `@webgpu/types`; a Node project uses `NodeNext`
  ([setup](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/installation-and-environment-api.md)).
- **Cross-origin isolation (COOP/COEP)** for physics threads and for compiling in the page; without
  it physics runs on one worker
  ([Physics](https://github.com/pasquelin/Trillion3D/blob/main/docs/PHYSICS.md)).
- **The compiler's platform package.** `npm install` takes the one for your machine: macOS arm64
  and x64, Linux arm64 and x64 (glibc), Windows x64
  ([Installing it](https://github.com/pasquelin/Trillion3D/blob/main/docs/compiler/installing-it.md#platform-packages)).
  A machine none serves (Linux on musl, an install without optional dependencies) fails with
  `COMPILER_PLATFORM_UNSUPPORTED`; a supported machine whose package is missing fails with
  `COMPILER_EXECUTABLE_MISSING`
  ([Using it from Node](https://github.com/pasquelin/Trillion3D/blob/main/docs/compiler/using-it-from-node.md)).

## From a model to the screen

1. **Compile once**, with the command or `prepare` from Node. The arguments are the source (a
   `.gltf`/`.glb` or another [input format](https://github.com/pasquelin/Trillion3D/blob/main/docs/compiler/input-formats.md)),
   the cache folder, the scope (`slice` or `full`), the triangle budget, and the URL prefix that
   serves the source's images:

   ```sh
   npx trillion3d-compile models/city.glb public/city full 150000 /city/
   ```

   ```js
   import { prepare } from 'trillion3d' // Node
   await prepare('models/city.glb', 'public/city', 'full', 150000, { resourceBaseUrl: '/city/' })
   ```

   The compiler's stdout names the file to load as `pointer`; it is
   `public/city/native/full/manifest.json`
   ([The pointer](https://github.com/pasquelin/Trillion3D/blob/main/docs/compiler/the-pointer.md),
   [Invocation](https://github.com/pasquelin/Trillion3D/blob/main/docs/compiler/invocation.md)).

2. **Serve the cache over HTTP**, as static files. Every read goes through one loader that retries
   and resumes a cut body with a `Range` request, so the server should answer `Range` and send a
   strong `ETag` or `Last-Modified`; a cache on another origin must allow CORS and expose
   `Content-Range, ETag, Last-Modified, Content-Encoding`
   ([Files over HTTP](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/create-a-world.md#files-over-http)).

3. **Load it** in the page, at the scope it was compiled at:

   ```js
   const city = await world.scene.load('/city/native/full/manifest.json', { scope: 'full' })
   ```

   The result is added to the scene like any object, and `onProgress` reports the load.

To compile in the page instead, with no server and no Node, use `prepareInBrowser`, then
`world.scene.load(compiled)`
([Compiling in a browser](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/compiling-in-a-browser.md)).
Another language spawns the compiler and reads the same cache
([Using it from any other host](https://github.com/pasquelin/Trillion3D/blob/main/docs/compiler/using-it-from-any-other-host.md)).

## API map

The scene is described by thirteen families: `geometry`, `material`, `object`, `light`, `camera`,
`math`, `texture` and `loader`, `helper`, `controls`, `animation`, `buffer`, `effect`, and the
constants (`blending`, `side`, `wrap`, `toneMapping`...).

- [Families](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/families.md): each family and an example.
- [Modules](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/modules.md): `world.modules`, the sky, stats, physics, path tracing and sampled lighting.
- [Lights](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/lights.md): only a declared light lights an opaque surface.
- [SDK guide](https://github.com/pasquelin/Trillion3D/blob/main/docs/SDK.md): the index of every section.
- [Migration from Three.js](https://github.com/pasquelin/Trillion3D/blob/main/docs/sdk/migration-from-threejs.md): no adapter ships; code is rewritten with the families.
- [Physics](https://github.com/pasquelin/Trillion3D/blob/main/docs/PHYSICS.md) and [maths](https://github.com/pasquelin/Trillion3D/blob/main/docs/MATHS.md).

Optional families (physics, particles, effects...) load as chunks on first use; a plain scene
fetches none.

## Versioning

`SDK_VERSION` (the API) and `FORMAT_VERSION` (the compiled cache) are separate constants, both
exported by `trillion3d`, and independent of the compiler's version
([SDK guide](https://github.com/pasquelin/Trillion3D/blob/main/docs/SDK.md),
[The version rule](https://github.com/pasquelin/Trillion3D/blob/main/docs/format/the-version-rule.md)).
A cache is read by the runtime that knows its format and refused otherwise (`UNSUPPORTED_FORMAT`,
`INVALID_CACHE`): after a format bump, compile the model again. Releases are published on
[npm](https://www.npmjs.com/package/trillion3d) and the repository's
[GitHub](https://github.com/pasquelin/Trillion3D) page.

## Why Trillion3D

The best desktop engines changed what a scene can hold: geometry streamed by clusters, one cut
through a DAG per frame, drawn through a visibility buffer, held under a fixed memory budget.
Trillion3D builds that for the web's constraints: no hardware ray tracing, bounded and unreadable
GPU memory, one browser frame. Memory in bytes and frame time in milliseconds are set, not
discovered on the machine; what stays on the GPU is what the frame read; a fixed camera redraws
nothing. How a world draws:
[ENGINE.md](https://github.com/pasquelin/Trillion3D/blob/main/docs/ENGINE.md); the compiler:
[COMPILER.md](https://github.com/pasquelin/Trillion3D/blob/main/docs/COMPILER.md); the cache:
[FORMAT.md](https://github.com/pasquelin/Trillion3D/blob/main/docs/FORMAT.md); shadows:
[SHADOWS.md](https://github.com/pasquelin/Trillion3D/blob/main/docs/SHADOWS.md).

## Current limits

- `scene.load` reads a compiled model; non-triangle primitives and non-standard glTF extensions are
  unsupported. A world built in code (`geometry`, `material`, `object`, `light`) does not go
  through the compiler.
- Specular environment-map IBL is not implemented.
- WebGPU only, with no fallback; a lost device is recovered without reloading the page.
- Physics threads need a cross-origin isolated page; without it physics runs on one worker.
- The compiler has no N-API binding: the executable and its streams (or `prepare` in Node) are the
  integration. The package is published on npm with the compiler for five platforms; no signed
  installer exists
  ([release work](https://github.com/pasquelin/Trillion3D/blob/main/packages/README.md#release-work-still-required)).

## Contributing

Building the repository, the tests and the measurements are in
[CONTRIBUTING.md](https://github.com/pasquelin/Trillion3D/blob/main/CONTRIBUTING.md); what each
package owns is in [packages/README.md](https://github.com/pasquelin/Trillion3D/blob/main/packages/README.md).

## Licence

Trillion3D is published under the [PolyForm Noncommercial License 1.0.0](https://github.com/pasquelin/Trillion3D/blob/main/LICENSE): free for
noncommercial use, study, research and personal projects. **Commercial use requires a separate
licence** from the copyright holder: open an [issue](https://github.com/pasquelin/Trillion3D/issues).

The required notice is in the [LICENSE](https://github.com/pasquelin/Trillion3D/blob/main/LICENSE) file.

The physics is [Jolt Physics](https://github.com/jrouwe/JoltPhysics) (MIT), built from its
official sources: see [THIRD_PARTY_NOTICES.md](https://github.com/pasquelin/Trillion3D/blob/main/THIRD_PARTY_NOTICES.md).
