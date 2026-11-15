# Modules

The engine's whole features are modules, each off until a source switches it on — but a feature a
page used before it was one, on by default (the terrain, the particles) —, and free while off.
`world.modules` is the page's word on them; it holds over the quality preset's and the scene's,
under the editor's. Internals: [engine/modules.md](../engine/modules.md).

```js
world.modules.set('physics', true) // the same word as world.physics.enabled = true
world.modules.set('sky', { clouds: false }) // on, with a part switched off
world.modules.state('physics') // { enabled: true, by: 'page', parts: {} }
world.modules.clear('physics') // the word back to the scene, the quality and the default
for (const { name, summary, state } of world.modules.list()) console.log(name, state.enabled, summary)
```

| Member | What it does |
| - | - |
| `set(name, value)` | Writes the page's word: `true` (every part at its default), `false`, or an object of parts, each `true`, `false` or its settings. Applied at once; a refused value (`INVALID_MODULE_OPTION`, a part's own refusal) changes nothing. |
| `clear(name)` | Takes the page's word back: a weaker source's word, or the module's default, holds again. |
| `state(name)` | Whether the module runs (`enabled`), who decided (`by`: `'editor'`, `'page'`, `'quality'`, `'scene'`, `'default'`, or `{ requiredBy }`), and each part off (`false`) or its merged fields. |
| `editor.set(name, value)` | Writes the editor's word, the same values as `set`: written by an editor hosting the world, never by a game. It holds over every other source's for the whole project; the page's word stays beneath it. |
| `editor.clear(name)` | Takes the editor's word back: the page's, the quality's or the scene's word, or the default, holds again. |
| `list()` | Every module of the engine, in its order, as a frozen snapshot (`ModuleInfo`): `name`, `summary`, `parts`, `requires`, `enabledByDefault` and its `state` now. What an editor's module manager lists. |

A stronger source wins: under the editor's "off", `world.modules.set('physics', true)` (or
`world.physics.enabled = true`) is kept as the page's word, reads off, starts nothing and fetches
nothing; the editor's word cleared, the page's holds again and the simulation starts.

```js
// An editor hosting a game's world: the physics off for the whole project, whatever the game says.
world.modules.editor.set('physics', false)
world.physics.enabled = true // the game's word, kept: still off
world.modules.state('physics') // { enabled: false, by: 'editor', parts: {} }
world.modules.editor.clear('physics') // the game's word holds again: the simulation starts
```

**Files a host may leave out.** A module that is off fetches none of its files. Beside the CDN
module, `dist/trillion3d.module.js.modules.json` lists every file of `dist/` that only modules ask,
each with the modules that ask it; a file it does not list is one any world may ask. A host
serving the engine leaves a file out when every module listed for it stays off for every world it
serves — no word of the editor, the page, the quality or the scene turns it on, and no module on
requires it (`requires`) —, and the file's source map (`<file>.map`) with it. A chunk two modules
share alone lists both, and stays while either may run.

```js
// trillion3d.module.js.modules.json (chunk hashes shortened)
{ "cloudNoise.bin": ["sky"], "cloudPattern.bin": ["sky"], "joltPhysics.wasm": ["physics"],
  "joltPhysicsThreads.wasm": ["physics"], "physicsWorker.js": ["physics"],
  "trillion3d-grassCode-X.js": ["terrain"], "trillion3d-panel-X.js": ["stats"],
  "trillion3d-particleCode-X.js": ["particles"], "trillion3d-session-X.js": ["physics"],
  "trillion3d-terrainCode-X.js": ["terrain"] }
```

A page that turns on a module whose files were left out gets what an absent file gives: its code
family is asked twice, then refused with `FAMILY_LOAD_FAILED` (`T3D-E090`, naming the family) on
`world.diagnostic.error`, what waits for it keeps waiting, and the next ask tries again; a worker
or a resource left out fails the module's start as a file that does not answer does. An editor
reads the same split for its own build from `scripts/build/module-files.ts`
([engine/modules.md](../engine/modules.md), "Files"), and hides a setting whose family acts
through a module that is off: `WORLD_SETTINGS_SCHEMA[name].module` (`trillion3d/llm`).

| Module | What it is | Parts | Default |
| - | - | - | - |
| `sky` | The air, the sun, the sky light, the height fog, the clouds and a backdrop ([Sky module](lights/sky-module.md)). | `atmosphere`, `sun`, `skyLight`, `heightFog`, `clouds`, `backdrop` | off |
| `stats` | The profiler overlay and the report behind it. | `page`, `gpu`, `cpu`, `shadows`, `memory`, `scene`, `why`, `panel` | off |
| `physics` | The simulation of bodies, joints, vehicles, ragdolls and water, in a worker ([PHYSICS.md](../PHYSICS.md)). `world.physics.enabled` is the page's word on it; `createWorld`'s `physics` writes it at creation. Off, nothing is fetched and nothing runs; what was declared stays and is simulated again when it is back on. After a fatal error `enabled` reads false while the module stays on: written `true` again, it starts again. | none | off |
| `terrain` | The height-field landscapes `terrain.create` makes, their levels, painted layers and collision, and the grass `terrain.grass` grows on them ([Terrain](terrain.md)). Off, `terrain.create` and `terrain.grass` are refused (`MODULE_OFF`) and nothing is fetched; every terrain made lets go of all it built and stays in the scene, built again as it was when the module is back on; a saved scene's terrain is kept as read. The part `grass` off refuses `terrain.grass` and lets the grass alone go. | `grass` | on |
| `particles` | The particle emitters `world.particles.add` makes, their pools stepped and drawn on the GPU ([Particles](canvas-camera-and-teardown/particles-emitters-spawning-with-the-worlds-frames.md)). Off, `world.particles.add` still checks its spec and returns a handle, held declared: no pool steps or draws, no frame is asked and nothing is fetched; a handle takes its updates, a `burst` or an `advance` is checked and dropped, `alive` reads 0. Switched off, every emitter lets go of its particles and of all the GPU held for them; back on, each starts again from its beginning — its warm-up asked —, in the order added. | none | on |
