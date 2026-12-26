// The rows of the engine modules that draw in the renderer's image through its pass slots
// (`RENDERER_MODULES`): their passes behind the renderer's pass slots (`frame/slots/`), their doors
// the renderer's and the world's word on their images. `MODULES` (`module-rows.ts`) takes them in
// among its own rows, beside the modules whose code rides with the renderer
// (`module-rows-riding.ts`), which `check-module-borders.ts` reads.
import type { BorderedModule } from './module-rows.ts'

/** The modules that draw in the renderer's image through its pass slots, each held to its border
 *  as every module is (`BorderedModule`). */
export const RENDERER_MODULES = [
  // The ambient occlusion, a drawing module behind the renderer's pass slots (`frame/slots/`): its
  // code the `ambientOcclusion` family, its doors the slots' row and the world's word on its images
  // (`world/`).
  {
    name: 'ambientOcclusion',
    folders: [
      'packages/sdk-browser/src/modules/ambientOcclusion/',
      'packages/sdk-core/src/modules/ambientOcclusion/',
    ],
    held: true,
  },
  // The thin water, a drawing module behind the renderer's pass slots too: its code two
  // families: `water` (`passes/`), which the renderer asks at the first image that may draw water,
  // and `waterSight` (`sight/`), which a world asks at its first frame whose water moves
  // (`waterSightOf`, `session/world/worldParts.ts`), a sheet of any material on its waves included.
  // Its doors what the renderer reads of it and the world's word on its images (`world/`).
  {
    name: 'water',
    folders: ['packages/sdk-browser/src/modules/water/', 'packages/sdk-core/src/modules/water/'],
    held: true,
  },
  // The path tracing, a drawing module behind the renderer's pass slots too: its code the
  // `pathTracing` family, its doors the slots' row and the world's word on its views.
  {
    name: 'pathTracing',
    folders: [
      'packages/sdk-browser/src/modules/pathTracing/',
      'packages/sdk-core/src/modules/pathTracing/',
    ],
    held: true,
  },
  // The density volumes, behind the renderer's pass slots too: their code the `volumes`
  // family; their doors the slots' row with the read side the renderer binds, the world's word on
  // them (`world/`) and a session's reader of their file (`file/`).
  {
    name: 'volumes',
    folders: [
      'packages/sdk-browser/src/modules/volumes/',
      'packages/sdk-core/src/modules/volumes/',
    ],
    held: true,
  },
  // The decals, behind the renderer's pass slots too: their code the `decals` family; their doors
  // the slots' row and the world's word on them and its life (`world/`).
  {
    name: 'decals',
    folders: ['packages/sdk-browser/src/modules/decals/', 'packages/sdk-core/src/modules/decals/'],
    held: true,
  },
  // The tyre marks, behind the renderer's pass slots too: their code the `marks` family; their
  // doors the slots' row, the world's word on them, their binding to the world (`world/`), and the
  // ring the vehicles lay in (`ring/`, in the core).
  {
    name: 'marks',
    folders: ['packages/sdk-browser/src/modules/marks/', 'packages/sdk-core/src/modules/marks/'],
    held: true,
  },
  // The subsurface scattering, behind the renderer's pass slots too: its code the `subsurface`
  // family; its doors the slots' row and the world's word on it (`world/`).
  {
    name: 'subsurface',
    folders: [
      'packages/sdk-browser/src/modules/subsurface/',
      'packages/sdk-core/src/modules/subsurface/',
    ],
    held: true,
  },
  // The sampled lighting, behind the renderer's pass slots too: its code the `sampledLights`
  // family; its doors the slots' row with the read side the renderer reads, and the world's word
  // on it (`world/`).
  {
    name: 'sampledLights',
    folders: [
      'packages/sdk-browser/src/modules/sampledLights/',
      'packages/sdk-core/src/modules/sampledLights/',
    ],
    held: true,
  },
  // The volumetric fog and the fog spheres, behind the renderer's pass slots too: their code
  // the `fog` family; their doors the slots' row with the volume the code lends the renderer's
  // encode of the fog, and the world's word on their images (`world/`); tests read the rest
  // through the kit.
  {
    name: 'fog',
    folders: ['packages/sdk-browser/src/modules/fog/', 'packages/sdk-core/src/modules/fog/'],
    held: true,
  },
  // The translucent light volume's own passes, behind the renderer's pass slots too: their
  // code the `translucentLightVolume` family; their doors the slots' row with the marks the code lends
  // the renderer's light step and the fetch of their code for the layers that join, and the world's
  // word on their images (`world/`); tests read the rest through the kit.
  {
    name: 'translucentLightVolume',
    folders: [
      'packages/sdk-browser/src/modules/translucentLightVolume/',
      'packages/sdk-core/src/modules/translucentLightVolume/',
    ],
    held: true,
  },
  // The cube captures' passes, behind the renderer's pass slots too: their code the
  // `cubeCaptures` family; their doors the slots' row with the look and the start their code
  // lends the sky light step and the page's ask to capture again, and the world's word on their
  // images (`world/`); tests read the rest through the kit.
  {
    name: 'cubeCaptures',
    folders: [
      'packages/sdk-browser/src/modules/cubeCaptures/',
      'packages/sdk-core/src/modules/cubeCaptures/',
    ],
    held: true,
  },
  // The planar reflections, behind the renderer's pass slots too: their code the
  // `planarReflections` family; their doors the slots' row with the four calls the renderer makes
  // where it made them before, each the code's once it arrived, and the world's word on their
  // images (`world/`); tests read the rest through the kit.
  {
    name: 'planarReflections',
    folders: [
      'packages/sdk-browser/src/modules/planarReflections/',
      'packages/sdk-core/src/modules/planarReflections/',
    ],
    held: true,
  },
  // The traced reflections' trace, behind the renderer's pass slots too: its code the `reflections`
  // family; its doors the slots' row with the reading of its code the renderer calls where it
  // called it before, and the types of what the lighting holds for it; tests read the rest through
  // the kit.
  {
    name: 'reflections',
    folders: [
      'packages/sdk-browser/src/modules/reflections/',
      'packages/sdk-core/src/modules/reflections/',
    ],
    held: true,
  },
  // The sorted translucency's own passes, behind the renderer's pass slots too: their code the
  // `sortedTranslucency` family; their doors the slots' row with the reading of their code the
  // renderer calls where it called it before, and the world's word on their images (`world/`);
  // tests read the rest through the kit.
  {
    name: 'sortedTranslucency',
    folders: [
      'packages/sdk-browser/src/modules/sortedTranslucency/',
      'packages/sdk-core/src/modules/sortedTranslucency/',
    ],
    held: true,
  },
  // The hair strands — grooms drawn strand by strand —, behind the renderer's pass slots too: their
  // code the `hair` family; their file's format and parser in the core named in place (the
  // session's reader of the file is `strandsLoad.ts`, behind `file/`). Their doors the
  // renderer's (`engine.ts`), the passes' that read a drawn view (`view/`) and its words
  // (`visibility/`), a session's reader of their file (`file/`), the ambient occlusion's pass over
  // them (`skyAo/`), the instruments' debug lines (`debugLines/`) and the world's word on their
  // images (`world/`).
  {
    name: 'hair',
    folders: [
      'packages/sdk-browser/src/modules/hair/',
      'packages/sdk-core/src/hair/',
      'packages/sdk-core/src/modules/hair/',
    ],
    held: true,
  },
  // The automatic exposure — the measure of the image the exposure adapts to —, behind the
  // renderer's pass slots too: its code the `autoExposure` family. Its doors the renderer's
  // (`engine.ts`: its row), the view's meter's (`meter/`: the measure its code lends) and the
  // world's word on its images (`world/`); tests read the rest through the kit.
  {
    name: 'autoExposure',
    folders: [
      'packages/sdk-browser/src/modules/autoExposure/',
      'packages/sdk-core/src/modules/autoExposure/',
    ],
    held: true,
  },
  // The tessellation of the displaced surfaces, behind the renderer's pass slots too: its code the
  // `displacement` family. Its doors the renderer's (`engine.ts`: its row and the follow of a
  // raster's instance its code lends), the shadow maps' (`shadows/engine.ts`: the chain its code
  // lends) and the core's (its descriptor); tests read the rest through the kit.
  {
    name: 'displacement',
    folders: [
      'packages/sdk-browser/src/modules/displacement/',
      'packages/sdk-core/src/modules/displacement/',
    ],
    held: true,
  },
  // The light that bounces — the probes and their pool, the probe cache, the view probes, the
  // diffuse grid, the resampled gather and the translucent light volume —, behind the renderer's pass
  // slots too: its code the `bounce` family. Its doors the renderer's (`engine.ts`: its row, the
  // fetch of its code and the reading of it the renderer calls where it called it before, and the
  // types of what the lighting and the frame hold for it) and the world's word on its images
  // (`world/`); tests, proofs and the bench read the rest through the kit. The read side stays in `lighting/bounce/` and
  // `lighting/translucentBounce/`.
  {
    name: 'bounce',
    folders: ['packages/sdk-browser/src/modules/bounce/', 'packages/sdk-core/src/modules/bounce/'],
    held: true,
  },
  // The shadows — the shadow maps, the classic atlas and the field shadows, the capsule, contact,
  // first-person, per-object and ray-traced shadows —, behind the renderer's pass slots too: their
  // code the `shadows` family. Their door the renderer's (`engine.ts`:
  // their row, the fetch of their code, the preparation's wait for it and the reading of it the
  // renderer calls where it called it before, and the types of what the lighting, the frame, the
  // blends and the other modules hold for them; the water's and the strands' code read their share
  // of the suns' shadows through the reading of the code) and the displaced relief's chain's
  // (`pagedShadow/engine.ts`: the maps' texts, groups' entries and raster context it composes and binds);
  // tests read the rest through the kits (`kit.fixture.ts`, `pagedShadow/kit.fixture.ts`). The read side
  // stays in `lighting/shadows/`, `lighting/bodyShadows/` and `lighting/contactShadow/`. Their
  // descriptor is the core's.
  {
    name: 'shadows',
    folders: [
      'packages/sdk-browser/src/modules/shadows/',
      'packages/sdk-core/src/modules/shadows/',
    ],
    held: true,
  },
  // The instruments — the debug views drawn over the composed image —, behind the renderer's pass
  // slots too: their code the `debugViews` family. Their doors the renderer's (`engine.ts`: their
  // row and each view's choice, which the views' encoders, standing with the owners of what they
  // show, read) and the world's word on their images (`world/`), which the read sides that work for
  // the views read too. The rest of the instruments (`diagnostic/`) stands outside the border.
  {
    name: 'instruments',
    folders: [
      'packages/sdk-browser/src/modules/instruments/',
      'packages/sdk-core/src/modules/instruments/',
    ],
    held: true,
  },
  // The sky — the sky light's capture, the clouds, their shadow maps, the backdrop —, behind the
  // renderer's pass slots too: its code the `sky` family. Its doors the renderer's (`engine.ts`:
  // its row, the word kept for its code and the reading of it), the read side's every lit pass,
  // ray, cache and blend binds whatever the module says (`read/engine.ts`: the sky light's read,
  // layout, cube texts and stand-in, the clouds' read for the blends, whether its parts are
  // shown), the core's (the
  // descriptor's parts, the quality settings and the light fields), the world's word on its images
  // (`world/`), and the parts' the other families' code composes and no frame of the renderer reads:
  // the clouds' material and maps' debug text, which the path tracer and the instruments compose
  // (`clouds/engine.ts`), and the sky light's capture, which the cube captures compose
  // (`skyLight/engine.ts`). Tests read the rest through the kits
  // (`kit.fixture.ts`, `clouds/kit.fixture.ts`).
  {
    name: 'sky',
    folders: ['packages/sdk-browser/src/modules/sky/', 'packages/sdk-core/src/modules/sky/'],
    held: true,
  },
] as const satisfies readonly BorderedModule[]
