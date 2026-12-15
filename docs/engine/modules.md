# Modules

A module is a whole feature a scene, a quality preset, the page or the editor switches on or off:
the sky, the stats overlay, the physics, the terrain, the particles, the audio, the animation, the
post effects, the hardware benchmark, the guides, the path tracing, the browser compiler, the
density volumes, the decals, the subsurface scattering, the sampled lighting, the
thin water, the GPU deformation, the ambient occlusion, the hair strands, the fog, the
translucent light volume, the cube captures, the planar reflections, the light profiles, the light patterns, the automatic exposure, the rect light pictures, the
displaced relief, the virtual textures' streaming, the baked light, the foliage, the instruments, the glTF export, the avatar, the world
grid's page control, the sorted translucency, the traced reflections, the light that bounces, the shadows, the vehicles' sounds. Each
engine feature becomes one, the physics first. The page's side is [sdk/modules.md](../sdk/modules.md).

Parts, one file per topic: read only the one you need.

- [The descriptor, the table, the manager and layered sources](modules/descriptor-table-and-manager.md): How a module is declared (`ModuleDescriptor`), the table `ENGINE_MODULES`, the manager and its `start`/`stop`/`update` hooks, the order of sources. Read to add or change how modules start and stop.
- [A module that is off holds nothing: the first lives](modules/off-holds-nothing-and-first-lives.md): The rule that an off module holds nothing, then how the stats, physics, terrain, particles, audio and vehicle sounds keep it.
- [How animation, effects, benchmark and guides keep it](modules/lives-animation-to-guides.md): The off rule applied to the animation, the effect chain, the hardware benchmark and the guides.
- [How path tracing, volumes, decals, subsurface, sampled lighting, water, deformation and ambient occlusion keep it](modules/lives-path-tracing-to-ambient-occlusion.md): The off rule applied to those eight modules (slot gates and lives).
- [How hair, the compiler, light profiles, light patterns, rect light pictures and auto exposure keep it](modules/lives-hair-compiler-and-light-pictures.md): The off rule applied to those six modules.
- [How displaced relief, virtual textures, baked light and foliage keep it](modules/lives-displacement-textures-baked-light-foliage.md): The off rule applied to those four modules.
- [One switch per feature, and the files a host may leave out](modules/switches-and-files.md): A feature's own switch against the module word; which files an off module asks for and what a host may omit from its build.
- [Settings families](modules/settings-families.md): Which settings families act through one module alone and what they read while it is off.
- [Doors and the hair strands' border](modules/doors-and-the-hair-border.md): The code border of a module (`index.ts`, `engine.ts`, doors) and the hair module's folders and passes. Read before importing across a module.
- [Borders of the fog, translucent light volume, cube captures, planar reflections and sorted translucency](modules/borders-fog-to-sorted-translucency.md): The folders, passes and doors of those five modules.
- [Borders of the traced reflections, the light that bounces and the shadows](modules/borders-reflections-bounce-and-shadows.md): The folders, passes and doors of those three modules.
- [Borders of the sky, instruments, glTF export, avatar and world grid](modules/borders-sky-instruments-export-avatar-grid.md): The folders, passes and doors of those five modules.
- [Adding a module](modules/adding-a-module.md): The steps to declare and register a new module.
