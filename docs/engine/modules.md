# Modules

A module is a whole feature a scene, a quality preset, the page or the editor switches on or off:
the sky, the stats overlay, the physics. Each engine feature becomes one, the physics first. The
page's side is [sdk/modules.md](../sdk/modules.md).

**A descriptor, declared once.** A module is its descriptor (`sdk-core/modules/descriptor.ts`,
`ModuleDescriptor`), in its own folder under `sdk-core/modules/<name>/descriptor.ts`: its `name`,
its `summary` (one sentence, what an editor's list and the API reference show), `enabledByDefault`,
the modules it `requires`, its `parts` (sub-features, each switched alone) and the fields it reads
by identity (`data`). `defineModule` freezes it and refuses (`TypeError`) a blank summary, a part
named twice, a module that requires itself and data in no field of its parts.

**The table.** `sdk-core/modules/table.ts` holds `ENGINE_MODULES`, every descriptor in order (sky,
stats, physics), and `EngineModuleName`. It is the one list: a world's manager is built from it,
`world.modules.list()` reads it, and so do this page and an editor's module manager. It imports
descriptors only, each held module's through its `engine.ts` door (the sky's, whose border is not
read yet, from its descriptor): a descriptor draws in nothing past the core.

**The manager and its hooks.** `sdk-core/modules/manager.ts` holds one decision per source and runs
what is on. A module starts after the modules it requires, otherwise in the table's order; stops
are the reverse. Each module gives three hooks: `start` (it became enabled: made with its merged
parts), `stop` (it became disabled, or the manager is disposed), `update` (its merged parts changed
while it runs). A module without `update` takes its parts at its start alone — the stats, whose
collector is made for the tabs switched on —: it is stopped and started again on them, so a change
is never dropped. `apply` returns the modules it stopped, started or updated; a world asks its
lights to be written again only when one of them is drawn (the sky, the stats: `DRAWN`). A manager
disposed runs nothing more: a word written after it starts no module, and each reads off.
A world builds its manager in `session/world/worldModules.ts`; the hooks reach the
world's parts through a context bound once those parts exist (`bind` for the stats' world,
`bindPhysics` for the physics' life).

**Layered sources.** A module's value is the strongest source's that holds one, `editor > page >
quality > scene`, else its default; per part and per field the strongest word wins
(`mergeModuleParts`). A module another one requires runs, whatever a source says of it.
`state(name)` says whether it runs and who decided (`by`: a source, `'default'`, or
`{ requiredBy }`). The editor's word is `world.modules.editor` (`editorWords`), written with
source `'editor'` through the same `write` as the page's: an editor hosting the world switches a
module for its whole project; the page's word stays beneath it and holds again once it is cleared.
The restart after a fatal failure is the page's word alone.

**A module that is off holds nothing.** Its start is the only place its resources are made: the sky
has no lights and no parts off, the stats no collector, the physics no session, no worker, no
WebAssembly and no code fetched. What a page declared for it stays declared (the physics' bodies,
joints and settings) and is read again when it starts.

**One switch per feature.** A feature's own switch is the page's word on its module, never a
second mechanism beside it. `world.physics.enabled = on` is `world.modules.set('physics', on)`:
the physics module's `start` and `stop` (`PhysicsLife`, `physics/worldPhysics.ts`) are the only
callers of `enable` (`physics/worldPhysicsState.ts`) for a switch, and `createWorld`'s `physics`
writes the page's word at creation. `enabled` reads the simulation itself: false under a stronger
"off" (the editor's), and false after a fatal failure, which ends the session while the module
stays on; switched on again, it starts again. `dispose()` ends the session directly; the module's
stop that follows with the world's modules is harmless. A headless world's physics starts no
session, its module on or off.

**Doors.** A module is a work border too: code outside reaches it through its doors alone, each
a file of a fixed name at the root of one of the module's folders or of one of their direct
sub-folders. A sub-folder is a part of the module (the physics' `soft/`, `ragdoll/`, `cooked/`,
`session/`…): a part has its own doors, so reading one part moves no other. A door's name deeper
than that is no door. The engine's source reads a module through its `engine.ts` doors alone,
types as values, each name through the narrowest door that holds it (a part's before the root's):
the public face holds every public file of the module, and a program that starts at a scene node
would hold them all through it.

| Door | What it holds | Who may import it |
| - | - | - |
| `index.ts` | The public face: what a page gets (the public indexes re-export it). | The packages' public indexes (`sdk-core/src/index.ts`, `sdk-core/src/namedTypes.ts`, `sdk-browser/src/index.ts`), a test or a fixture, and files under `bench/`, `scripts/`, `tests/`; no engine source. |
| `engine.ts` | What the rest of the engine reads of the module or the part, types included, and nothing more. | Any file. |
| `kit.fixture.ts` | What tests and tools read beyond those: fixtures, the heavy internals (a session's host, the WebAssembly host), the layouts' words a test writes. | A test or a fixture, and files under `bench/`, `scripts/`, `tests/`; a build generator (`scripts/build/`) for the fixtures it re-exports alone. |
| `generators.ts` | What the build's generators read of the module: product values no engine source reads through a door. | Files under `scripts/build/`, their tests included. |
| `llm.ts` | The module's face to the LLM kit. | Files under `sdk-core/src/llm/`. |

`index.ts` and `engine.ts` are light: neither reaches by a static value import, through the
module's files, its code — a file the code families or a worker load on demand, a worker's entry,
a `*Code.ts` file; a type-only import or re-export reaches nothing. Each holds what is read through
it, no more (`check:unused`), and only files the importer's bundle already reaches, so a door moves
no weight: the physics' root `sdk-core/src/physics/engine.ts` holds only the gravity, the water's
density, the world's budget and the layouts' words the physics worker already reads, and the
body's declarations, which stand at the core root until the tree move, have their part's door
(`sdk-core/src/physics/body/engine.ts`). The kit is named as a fixture because it is test code: the
build's `tsconfig*.json`, `knip.production.config.ts`, `check:cycles` and `isTestModule` already
leave `*.fixture.ts` out, so no bundle and no production gate reads it. A build generator writes
product files, which the production gates read: it takes a product value through the module's
`generators.ts` (one at each package's root of the module, re-exporting from its parts), and of a
kit the fixtures alone (`check:module-borders`). `generators.ts` is never bundled, so it need not
be light; an `engine.ts` stands in the core's graph, where a value a generator alone reads would
move a file into the core chunk, so no generator reads one there. The module's code goes
through its code doors: a file `session/host/families.ts` or a worker's entry loads with an
`import()` (or a file beside it), and a `*Code.ts` file — code another family composes, which only a
file the code families load (`api/fieldsCode.ts`) may import statically. Inside, files import each
other directly, never through a door of their own module, which would close a ring through it; a
test inside may test a door. The generated public facade (`packages/sdk/`, written by
`scripts/sdkApi/generate-sdk-facade.ts`) is exempt: it re-exports each public name from the file
that declares it, and no hand writes it. `check:module-borders` holds every module of its table to
these doors (the stats, the physics and the terrain); a crossing fails it.

**Adding a module.** Declare its descriptor in `sdk-core/modules/<name>/descriptor.ts` (a
`summary`, no parts until its sub-features are separable), add it to `ENGINE_MODULES`, give its
hooks in `session/world/worldModules.ts` (a context field bound once what it starts exists), and
make its existing switch, if any, write the page's word on it. A row in the table of
[sdk/modules.md](../sdk/modules.md) follows.
