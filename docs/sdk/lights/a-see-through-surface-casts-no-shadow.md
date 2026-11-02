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

The object casts a translucent object shadow, under the virtual shadow maps as under the classic
ones: its opacity (`opacity` times the map's alpha) is drawn from the light into a small map of its
own, whose frame follows the object's edges, and laid into the light's mask (after the shadow denoise for
a sun and for a local light shaded alone; with `shadowOnePassProjection`, a local light's share is
packed before it).
The shadow is smooth, its edges straight, and the same at every image: a scene that does not move is
not drawn again. Opacity may change at run time. The shadow fades out as the object grows small on
screen, from about 100 pixels across to none under 50, as every object shadow does. The option counts only with
`blending: 'normal'`; an additive, subtractive, multiply, transmissive (`transmission` above 0) or
water surface never casts by it, nor does a sky or a shadow catcher; a surface that wears a graph
casts by the opacity its graph gives. On an object that also asks `castVolumetricTranslucentShadow`, the surfaces that
ask `transparentShadow` cast by their opacity, and the others by their volumetric settings where the
volumetric shadows are cast (`translucentObjectShadows` on, with the classic maps), in one shadow. A surface that does not ask pays nothing. Changing the option itself at run time lays the
scene out again, as `transparent` does.
