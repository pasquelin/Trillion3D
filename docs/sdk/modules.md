# Modules

The engine's whole features are modules, each with a switch, free while off, and, where it has code of
its own, fetched only while it runs. Five are off until a source switches them on: the sky, the stats, the physics,
the path tracing and the sampled lighting. Every other module is on by default, because a page used
its feature before it was a module, and is off only where a word switches it off.
`world.modules` is the page's word on them; it holds over the quality preset's and the scene's,
under the editor's. Internals: [engine/modules.md](../engine/modules.md).

Parts, one file per topic: read only the one you need.

- [Switching a module and the files a host may leave out](modules/switching-and-files.md): `world.modules` members, which source wins, the files a module that is off asks for and what happens when a page turns on a module whose files were left out, the descriptor fields.
- [The module table: sky, stats, physics, terrain, particles, audio, animation, effects, benchmark, guides, path tracing, compiler](modules/table-sky-to-compiler.md): One row each: what the module is, what it requires, its default.
- [The module table: volumes, decals, marks, subsurface, sampled lights, deformation, water, ambient occlusion, hair, fog](modules/table-volumes-to-fog.md): One row each: what the module is, what it requires, its default.
- [The module table: translucent light volume, cube captures, planar reflections, light profiles, light patterns, auto exposure, rect light pictures, displacement, virtual textures, baked light](modules/table-translucent-volume-to-baked-light.md): One row each: what the module is, what it requires, its default.
- [The module table: foliage, instruments, glTF export, avatar, world grid, sorted translucency, reflections, bounce, shadows, vehicle sounds](modules/table-foliage-to-vehicle-sounds.md): One row each: what the module is, what it requires, its default.
