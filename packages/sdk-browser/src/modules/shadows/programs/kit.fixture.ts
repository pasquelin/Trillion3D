// The shadows' kit's fixtures that build whole programs as they load — the page world's code and its
// constructors, the projection's run with its code and scope —: a door of their own, so a test that
// reads the light kit (`../kit.fixture.ts`) builds none of them.
export { CODE, constructors } from '../pagedShadow/pageWorld.fixture.ts'
export {
  PROJECTION_CODE,
  PROJECTION_SCOPE,
} from '../pagedShadow/projection/projectionRun.fixture.ts'
