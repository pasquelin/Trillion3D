# A see-through surface casts no shadow

A blended material (`transparent: true`) lets light pass, as glass, smoke and a light beam do, and
draws nothing into the shadow maps: `material.meshStandard({ transparent: true, opacity: 0.5 })` casts
no shadow, whatever its opacity. An opaque or cutout surface behind it still casts its own.

## Asking for one: `transparentShadow`

`transparentShadow: true` asks for a shadow as dark as the surface is opaque: opacity 0.5 casts half
a shadow, opacity 1 a full one. The shadow is grey, not tinted by the surface's colour.

```ts
material.meshStandard({ transparent: true, opacity: 0.5, depthWrite: false, transparentShadow: true })
```

The caster goes down the cutout path of the virtual shadow maps, kept where its alpha (`opacity`
times the map's alpha) is above a noise of the map's pixel; the soft-shadow
rays, the denoise and the temporal pass average the kept share into the right darkness. Opacity may
change at run time. The option counts only with `blending: 'normal'`; an additive, subtractive,
multiply, transmissive (`transmission` above 0) or water surface never casts by it, nor does a sky,
a shadow catcher, a displaced surface or a surface that wears a graph. An object that also asks
`castVolumetricTranslucentShadow` casts both shadows.
A surface that does not ask pays nothing. Changing the option itself at run time lays the scene out
again, as `transparent` does.
