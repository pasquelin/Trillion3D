// A mirror's reflection leaves no trail (#1598), on its chart
// (`bench/kit/charts/mirror-reflection.ts`, the world of `reflection.ts`): a glowing blue block
// glides and stops over a mirror floor, the temporal resolve off. Its reflections' rays go on into
// the imprints its block lights, which a twin whose block is a grey has none of, and whose noise clock
// restarts after its mark shows at the stop (`ghostPasses.ts`, `REFLECTIONS`): the chart is read by
// the presence law, against worlds that always stood at the poses it shows (`presencePlay.ts`),
// the block's reflection boxed beside it (`mirrored`), so the pixels it left are read by age. Where
// the block's reflection left the pixel neither history is kept (`historyMover`): no pixel it left
// differs from a world that always stood there past the motion blur's streak but by the two
// histories' residue and the display's dither, and none over a block by its mean past the residue;
// from `imagesToForget` of the setting's images after the stop on, every pixel is the rest's to
// that tolerance (`tolerance.ts`; `ghostProof.ts` asserts).
//
// At each preset at which the reflections run by a row of their own (`REFLECTION_PRESET_LEVELS`):
// fine — balanced's row alike —, max, cinematic; none at smooth, which traces none.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/mirror-reflection.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/mirror-reflection.gpu.ts
//
// Mutant, red on the wake: a history that reflected the mover kept where its reflection left the
// pixel (both drops of `historyMover` removed) —
//   sed -i '' -e 's/if(fromSurface.mover){fromSurface.valid=false;}//' -e 's/if(fromHit.mover&&!moverHit){fromHit.valid=false;}//' packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'mirror-reflection',
  'a block that moved and stopped over a mirror leaves no reflection where it passed',
)
