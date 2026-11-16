# Contact shadows

Beside the receiver's screen ray, the lit passes cast a **contact shadow** per light, in the light's term
(`lighting/contactShadow/contactShadowWgsl.ts`, the march `contactMarchWgsl.ts`): eight reads of the
scene's depth from the pixel toward the light, no noise, the first place the ray goes behind the depth
found to a pixel. It meets what it goes through where it crosses it, and what it goes behind over a
caster's edge where it comes onto the caster's first pixel (the depth image's edge), if it is within
four steps' depth of it there and the thing holds it a step further (the pixel a step past where the
ray came into the caster's first pixel), so a still image shows one steady shadow with no teeth along
its edges. The march meets a caster only where its pixels hold the ray for a step, which its reads a
step apart find from every start: a caster whose pixels hold it for less than an eighth of the ray, or
the corner of one the ray clips in less, casts none — a rod under a pixel wide crossed by the ray among
them — the wavefront
below is the exact one. The far end fades over its last eighth. Its length is the light's
`contactShadowLength` (a share of the screen's height, or
metres with `contactShadowLengthInWorldSpace`; 0 casts none), and only a light that casts a shadow
casts it, while the shadow quality is above 0. It multiplies the light's surface and transmission terms
by `1 − intensity`: the light's casting intensity where the ray meets a surface that casts contact
shadows, its non-casting intensity where it meets an eye or a pixel of an object that sets
`castContactShadow = false` (the per-object bit, on by default).

With `contactShadowMethod` 1 the lights' rays are the wavefront's (`bendWgsl.ts`), made before the
lighting into a layer a light (`contactShadowMaxLights`, the suns first, then the local lights nearest
the eye; the others cast the ray above). A workgroup holds a line of pixels toward the light's place on
the screen and every pixel's ray reads every pixel it passes: none is stepped over. A point of the line
takes the depth under it (exact on a plane). A ray meets what it goes through between two pixels of one
surface, however steeply, and what it passes behind by less than twice `contactShadowSurfaceThickness`
(a share of that surface's depth); over a caster's edge, the caster's depth is the depth image's — so
a ray that passes behind an object is met or not by the object alone, one answer for a whole zone,
wherever the line falls on the pixels. A pixel takes its ray's first hit, faded as the ray above; it
reaches as far as the light's own ray (`contactShadowLength`, projected on the screen), 512 pixels at
most. Its waves write every pixel the light reaches: no layer is cleared first.

- The eye model casts half a centimetre toward any light; the hair model a fifth of the half height of
  the screen under a light with no shadow, whatever the switch says.
- The view's `contactShadows` takes the lights' rays away; the four `contactShadowOverride…` settings
  replace the lights' own ([SDK.md](../sdk/lights/contact-shadows.md#contact-shadows)).
- A see-through surface whose material sets `contactShadows` and is lit with
  `translucencyLighting: 'forward'` (or is transmissive) is shaded by a ray of a fifth of the half height
  of the screen, toward every light, through the opaque depth (level 0 of the depth pyramid), whatever
  the light and the view's switch say.

```js
const lamp = light.spot({ position: [0, 3, 0], castShadow: true, contactShadowLength: 0.03 })
const world = createWorld('viewer', { contactShadowOverrideCastingIntensity: 0.5 })
statue.castContactShadow = false // its pixels stop no ray
const pane = material.meshStandard({
  transparent: true,
  opacity: 0.3,
  translucencyLighting: 'forward',
  contactShadows: true,
})
```
