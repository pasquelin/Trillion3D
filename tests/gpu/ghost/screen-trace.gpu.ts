// The screen traces read no light from behind the last eye (#1676), on their chart
// (`bench/kit/charts/screen-trace.ts`): the camera backs out through a gate of glossy pillars over a
// polished floor, a glowing blue block beyond them, the reflections and the indirect light traced
// from the screen, the temporal resolve off. A point ahead of the eye closer than an image's step
// stood behind the last eye: it stood nowhere in the last image, so its reflection's hit, its
// histories and its share of the last image reduced read nothing of it (`surfaceStood`,
// `lighting/bounce/screen/vectorsWgsl.ts`). The screen traces read the block wherever it stands on
// the last image and bounce its light past its boxes (`ghostPasses.ts`, `SCREEN_TRACES`): the chart
// is read by the presence law, against worlds that always stood at the poses it shows
// (`presencePlay.ts`): in motion no smooth pixel — the pillars' faces among them — differs from a
// world that always stood there but by the two histories' residue and the display's dither, nor
// over a block by its mean past the residue; from the filter's and the accumulation's forgetting
// images after the stop on, every pixel is the rest's to that tolerance (`tolerance.ts`;
// `ghostProof.ts` asserts). The pillars' faces stood behind the last eye in the plain regime at 12
// images a second very fast, and in the page's at 60 very fast (the chart's header).
//
// At the one preset the screen traces run at by a path of their own, no preset writing their
// settings: cinematic.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/screen-trace.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/screen-trace.gpu.ts
//
// Mutant, red on the pillars' faces as the camera backs past them: a point behind the last eye
// taken as standing in the last image, divided by its negative depth, mirrored —
//   sed -i '' 's/let ahead=clip.w>1e-8;/let ahead=true;/' packages/sdk-browser/src/lighting/bounce/screen/vectorsWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'screen-trace',
  'a camera that backed out through a gate reads no light of the screen traces from behind its last eye',
)
