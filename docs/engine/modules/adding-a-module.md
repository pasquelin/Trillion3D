# Adding a module

Part of [Modules](../modules.md).

**Adding a module.** Declare its descriptor in `sdk-core/modules/<name>/descriptor.ts` (a
`summary`, no parts until its sub-features are separable), add it to `ENGINE_MODULES`, give its
hooks in `session/world/worldModules.ts` (a context field bound once what it starts exists), and
make its existing switch, if any, write the page's word on it. Write its row of `MODULE_FILES`
(`scripts/build/module-files.ts`: the families, workers and resources it alone asks, each with a
test that a world whose module is off never asks for it; empty lists where it has none), and tag
in `MODULE_SETTING_FAMILIES` the settings families that act through it alone, and in its
`switches` the settings it is a switch over, read in `moduleSwitches.test.ts`. A row in the table
of [sdk/modules.md](../../sdk/modules.md) follows.
