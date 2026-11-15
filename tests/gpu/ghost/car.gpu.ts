// A car leaves nothing of itself where it no longer is (#1598), on its chart (`bench/kit/charts/car.ts`):
// a car of blocks driven along a grey ground before a grey wall, from the shade of a building into
// the sun, stopping by a light low wall, every pass a page leaves on — the street the owner saw a
// car smoke in. Beside it its twin, whose car is drawn but kept from every pass that lights the
// room till the stop (`Isolation`, `presence`), on the same sequences (`ghostPlay.ts`): the wall and
// the ground hold nothing of the car — its shadow, its bounced red, its reflection — where it was,
// in motion and after the stop, past the images any of the passes takes to follow a mover (none
// stated: none), and from the slowest pass's forgetting images after the stop on the image is the
// twin's to two histories' residue (`ghostPasses.ts`, `lawOf('every')`). At rest the light wall
// takes some of the car's red: the bounce exists (`showsAt`). At 60 images a second, the car at its
// default speed and twice it, in both regimes. Red today on the screen probes' lag, which the owner
// saw as smoke round the car (`lighting/bounce/screen/temporalWgsl.ts`, `SP_TEMPORAL_HELD`).
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/car.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/car.gpu.ts
//
// Mutant, red on the ground the car's shadow left once the probes follow: a placement that moved
// no longer stales the pages of its old box —
//   sed -i '' 's/emitBox(wasBox,dynamicWas,ALL_VIEWS,wasWord,roots.disableSq);//' packages/sdk-browser/src/lighting/shadows/casters/castDiffWgsl.ts
import { SPEED } from '../../../bench/kit/charts/car.ts'
import { proveChart } from './ghostProof.ts'

/** The car's speeds, metres a second by name: its default, and twice it. */
const SPEEDS = { [`${SPEED}mps`]: 1, [`${2 * SPEED}mps`]: 2 }

proveChart(
  'car',
  'a car that drove and stopped leaves nothing of itself on the ground and the walls, every pass on',
  {
    plain: [{ cadence: 60, speeds: SPEEDS }],
    page: [{ cadence: 60, speeds: SPEEDS }],
  },
)
