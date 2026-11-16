// The translucent light volume's kit, for a bench that reads its image alone: the reflection group the
// image binds (`reflectionGroupOf`), with no more of the bounce's code than it holds — apart from the
// bounce's kit (`../kit.fixture.ts`), which loads the family's whole code.
export { reflectionGroupOf } from './image.ts'
