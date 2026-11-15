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
descriptors only: a descriptor draws in nothing past the core.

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

**Adding a module.** Declare its descriptor in `sdk-core/modules/<name>/descriptor.ts` (a
`summary`, no parts until its sub-features are separable), add it to `ENGINE_MODULES`, give its
hooks in `session/world/worldModules.ts` (a context field bound once what it starts exists), and
make its existing switch, if any, write the page's word on it. A row in the table of
[sdk/modules.md](../sdk/modules.md) follows.
