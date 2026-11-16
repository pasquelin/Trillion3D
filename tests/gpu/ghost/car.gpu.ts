// A car leaves nothing of itself where it no longer is (#1598), on its chart (`bench/kit/charts/car.ts`):
// a car of blocks driven along a grey ground before a grey wall, from the shade of a building into
// the sun, stopping by a light low wall, every pass a page leaves on — the street the owner saw a
// car smoke in. Its mark is the car's presence in every pass that lights the room (`Isolation`,
// `presence`), which rightly reaches the room far past the car — its bounce, the sky it hides —: it
// is held by the presence law (`presencePlay.ts`), not by a twin. Its light and shade follow it as a
// rough shape of it, nothing stays where it was, nothing comes and goes like smoke: at each instant
// read in motion, the image is that of a world that always stood at the pose it shows
// (`references.ts`), on every smooth surface, to two histories' residue — the pixels the car left,
// past the images any of the passes takes to follow a mover (none stated: none), and the room it
// never covered —; after the stop, against the world that always stood at the rest, the pixels it
// left, and from the slowest pass's forgetting images on every pixel (`ghostPasses.ts`,
// `lawOf('every')`). At rest the light wall takes some of the car's red: the bounce exists
// (`showsAt`). At 60 images a second, the car at its default speed and twice it, in both regimes:
// 6 cases a regime, 6 moved worlds and 12 fresh worlds at the instants read — no two cases read one
// pose —, the rest's the soundness pair's (where the twin law opened 12 worlds a regime). Red at
// 973cb7ae0f on the screen probes' lag, which the owner saw as smoke round the car: each pixel's
// history of its light, held near what moves to the fresh light's box, gone since b621f20ccd. The
// bounce's memory is now the probes', by direction (`lighting/bounce/screen/probeFilterWgsl.ts`):
// a direction the car's ray met shows that image's light alone, the image the car leaves it its
// still light again; one whose light the car changed with no ray of it meeting the car — the
// ground its shadow left, seen by a probe of the wall — follows at the accumulation share of the
// images it holds, which the proof allows none of (`ghostPasses.ts`, the bounce's `follows`).
//
// At each preset at which a pass runs by a row of its own, the bounce's owed one aside: smooth (no
// bounce), fine, max, cinematic; balanced owed, the irradiance field gathering the bounce there
// (`ghostPasses.ts`, `PassLaw.owed`).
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

await proveChart(
  'car',
  'a car that drove and stopped leaves nothing of itself on the ground and the walls, every pass on',
  {
    plans: {
      plain: [{ cadence: 60, speeds: SPEEDS }],
      page: [{ cadence: 60, speeds: SPEEDS }],
    },
  },
)
