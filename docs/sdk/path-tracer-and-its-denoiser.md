# Path tracer and its denoiser

`pathTracing` (`false`) draws the view with the path tracer, accumulating samples while the view
stands still. The path tracer is a module (`pathTracing`, [Modules](modules.md)), off by
default: this setting is the page's word on it, as `world.modules.set('pathTracing', on)` is, and a
stronger word (an editor's) holds over it; its code is fetched by the first image a view is traced
in. Switched off, every view lets go of what it gathered and is lit as without the tracer; back on,
it gathers from nothing. Each view (`world.addView`) accumulates its own, under its own camera and size; one
drawn beside another starts no accumulation over. A scene with no ray-tracing structure, read or to
come, is never path traced: its views are lit as without the tracer. Other settings are read only
when it is on.

Limits: a hit's material is read from the lit image where the surface shows, else from surface
atlas imprints; no glass, subsurface, cloth, hair lobes, capsule lights, light profiles, light
patterns, rectangle light textures; the spatial stage is the engine's edge-aware filter
(reference: external neural plug-in, not shipped); atmosphere and clouds are not traced.

Parts, one file per topic: read only the one you need.

- [Settings: samples, bounces, tiles, noise-driven sampling and progress](path-tracer-and-its-denoiser/sampling-and-progress.md): The first path tracing settings with defaults, and a sampling example.
- [Settings: the denoisers](path-tracer-and-its-denoiser/denoising.md): The spatial, neighbour and history (temporal) denoise settings and a denoiser example.
- [Settings: debug views, sample weighting, light grid](path-tracer-and-its-denoiser/debug-views-lights-and-weighting.md): The debug views, sample weighting, path clamp, emissive light, pixel filter, shown lights, the light grid, with examples.
- [Settings: the traced sky, the air and the clouds](path-tracer-and-its-denoiser/sky-air-and-clouds.md): The exact sky, the optical-depth table, the ground, transmittance, volume weighting and the cloud march, with examples.
