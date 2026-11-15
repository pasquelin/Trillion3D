# Modules

The engine's whole features are modules, each off until a source switches it on, and free while
off. `world.modules` is the page's word on them; it holds over the quality preset's and the
scene's, under the editor's. Internals: [engine/modules.md](../engine/modules.md).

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

| Module | What it is | Parts | Default |
| - | - | - | - |
| `sky` | The air, the sun, the sky light, the height fog, the clouds and a backdrop ([Sky module](lights/sky-module.md)). | `atmosphere`, `sun`, `skyLight`, `heightFog`, `clouds`, `backdrop` | off |
| `stats` | The profiler overlay and the report behind it. | `page`, `gpu`, `cpu`, `shadows`, `memory`, `scene`, `why`, `panel` | off |
| `physics` | The simulation of bodies, joints, vehicles, ragdolls and water, in a worker ([PHYSICS.md](../PHYSICS.md)). `world.physics.enabled` is the page's word on it; `createWorld`'s `physics` writes it at creation. Off, nothing is fetched and nothing runs; what was declared stays and is simulated again when it is back on. After a fatal error `enabled` reads false while the module stays on: written `true` again, it starts again. | none | off |
