# Local lights' shadow gates and distant lights

Four gates, in order, for each casting local light the view sees
(`lighting/shadows/pagedShadow/localGate.ts`, `modules/shadows/pagedShadow/frame/pagedShadowPlan.ts`). A failing light takes
no map, page or projection that frame:

1. `shadowPointLightShadows` (`true`): point or rectangle lights take a shadow. Spots excluded.
2. `shadowResolutionScaleZeroDisables` (`true`): `shadowResolutionScale` 0 takes none.
3. `shadowPointLightCubemaps` (`true`): point or rectangle lights take a cube; off, none.
4. The fade. Resolution = radius in pixels (spot: sphere inscribed in the cone's end; eye distance
   at least 1 cm) times texels per pixel (`shadowTexelsPerPixelPoint` 1.27324,
   `shadowTexelsPerPixelSpot` 2.54648, `shadowTexelsPerPixelRect` 1.27324), bounded by its scale and
   `shadowMaxResolution` (2048, less a spot's 4-texel border each side; a smaller cap leaves a spot
   no shadow). Whole above `shadowFadeResolution` (64), gone at or below
   `shadowMinResolution` (32), fading by `shadowFadeExponent` (0.25) between; a fade of 1/256 or
   less takes no shadow. `shadowFadeUsesResolutionScale` (`true`): fade reads the scaled resolution.

Quality levels set `shadowMaxResolution` (512, 1024, 1024, 2048).

```js
const world = createWorld('viewer', { shadowMinResolution: 16, shadowFadeResolution: 32 }) // keep small far lamps longer
world.shadows = { shadowPointLightCubemaps: false } // point and rectangle lights take no shadow; spots keep theirs
world.shadows = { shadowPointLightCubemaps: null } // back to the default
```

A rectangle light takes a point light's six cube faces, as deep as its `range`; penumbra traced
toward its centre through a cone of half its width; a surface behind its plane is lit.

## Distant lights

A local light whose finest needed mip is the last (map fits one page) is distant
(`shadowDistantLightMode`, `1`; `2` every local light, `0` none; `modules/shadows/pagedShadow/distantLights.ts`). It takes
the last mip alone, page always marked (whatever `shadowMarkCoarsePagesLocal` says). Drawn once,
then kept (caster invalidations skip it); redrawn on its turn or when its key changes (moved,
turned, resized). A turn is given only to a light that owes one — what its map would draw changed
since it was drawn — and only by a plan that draws it: each view's plan, once per scene frame (the
main view's image), gives `shadowMaxDistantUpdatePerFrame` (`1`) of its own lights a turn,
longest-waiting first (`-1` all, `0` none: key change only); a light two views see is drawn by the
first. A light owes a turn where what its map would draw changed since it was drawn
(`modules/shadows/pagedShadow/distantWorld.ts`): the gate's scene or resources
revision, a page or a texture tile landed, the pool's resolution bias, a deformation, the casts'
diff asked, a change box, a cut not yet taken under the view's poses, a moving clock read by a
raster output of a resident caster's graph (an offset, a cutout, a depth offset or a height, a
frosted blended caster's as an opaque one's; a caster that left the pool reads none), an animation
bank's crowd posed otherwise than by the image
before (a track playing or looping, a crowd switched to its rest pages or back; never a track
finished, paused or stopped), the view's own revision and camera
(each view against its own last plan, so two views drawn in turn rest), or the light's own bias and
flags. A still world owes no turn, so a still view rests; while the world changes, every light owes
one and the turns go round. A lamp in view left stale by a change is owed its turn, and a still
view is not held before a turn of its own view's plans has drawn it (`0` gives none, and none is
waited for).

```js
world.shadows = { shadowDistantLightMode: 0 } // no light is distant: every local light follows its casters
world.shadows = { shadowMaxDistantUpdatePerFrame: 4 } // up to four distant lights a frame
```
