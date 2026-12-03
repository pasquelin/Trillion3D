// The shadow cache leaves no trail (#1598), on its chart (`bench/kit/charts/shadow-cache.ts`): a
// self-lit white block glides and stops above a white mat under the sun and a lamp overhead, both
// casting shadows — the clipmap's cache and a local light's —, the temporal resolve off. The maps'
// filters carry a shadow's faint tail past any footprint the chart boxes, which a twin whose block
// casts none has none of (`ghostPasses.ts`, `SHADOW_MAPS`): the chart is read by the presence law,
// against worlds that always stood at the poses it shows (`presencePlay.ts`). The maps keep pages,
// no image: a moved placement's old and new boxes are staled and drawn again the image it moves, so
// no pixel a shadow left differs from a world that always stood there, in motion and after the
// stop, but by the display's dither — the references draw theirs at images of their own — per
// pixel and by a display step over a block, by its mean (`tolerance.ts`, a pass that keeps no
// history: `ghostProof.ts` asserts). The lamp proof (`tests/gpu/paged-shadow/animated-caster-trails.gpu.ts`) stays as it is.
//
// At each preset, the shadows' row its own (`SHADOW_PRESET_LEVELS`, `max` the defaults'): smooth,
// balanced, fine, max, cinematic.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/shadow-cache.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/shadow-cache.gpu.ts
//
// Mutant, red on the wake: a placement that moved no longer stales the pages of its old box, its
// shadow kept where it was —
//   sed -i '' 's/emitBox(wasBox,dynamicWas,ALL_VIEWS,wasWord,roots.disableSq);//' packages/sdk-browser/src/lighting/shadows/casters/castDiffWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'shadow-cache',
  'a block that moved and stopped leaves none of its shadows, the sun’s or a lamp’s, where they fell',
)
