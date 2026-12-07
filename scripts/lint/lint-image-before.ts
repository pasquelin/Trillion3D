// A history that carries the image before tells it by one test, `followsLast`
// (`packages/sdk-browser/src/frame/loop/imageNumber.ts`), on the drawn view's own numbers
// (`run.viewImages`, `run.viewFrames`): the session's (`run.images`, `run.frame`) count the images
// every view drew, and a view drawn beside another one would find no image before at each of its
// own (#1678). Its comparison written by hand on a runtime's count, `last === run.frame - 1`, is
// refused in every file (`IMAGE_BEFORE`); in the engine's browser sources, where the views are
// drawn, so is every comparison with a neighbour — `a === b - 1`, `a !== b - 1`, `a + 1 === b`,
// either way round — on a number named a frame or an image (`frame`, `lastImage`, `viewFrames`, …,
// the operand of the one or the other side; `IMAGE_BEFORE_NAMED`). A neighbour test on any other
// number — an index against a length less one, a stamp, an epoch — is no image's: the name says
// which. A number named so that is no image of a view (a physics step's frames, the GPU timing's
// session frames) says why at its site, its comparison let pass there alone. Each is one AST
// selector of `no-restricted-syntax` (`eslint.config.ts`);
// `scripts/lint/lint-image-before.test.ts` plants each form and lints it through the config.

/** What the rule says of a comparison it refuses. */
const MESSAGE =
  'Whether a history follows the image before is `followsLast` (`frame/loop/imageNumber.ts`), on the view’s own numbers (`run.viewImages`, `run.viewFrames`).'

/** A runtime's count: `frame`, `images` or the view's own, of `run` or of `….run`. */
const COUNT =
  "MemberExpression[property.name=/^(frame|images|viewFrames|viewImages)$/]:matches([object.name='run'], [object.property.name='run'])"

/** The `no-restricted-syntax` entries of a comparison with the image before written by hand on a
 *  runtime's count, refused in every file. */
export const IMAGE_BEFORE = [
  {
    selector: `BinaryExpression[operator=/^[!=]==?$/] > BinaryExpression[operator='-'][right.value=1] > ${COUNT}.left`,
    message: MESSAGE,
  },
]

/** The engine's browser sources, where every comparison with a neighbour on a frame or image
 *  number is refused (`IMAGE_BEFORE_NAMED`). */
export const VIEW_SOURCES = 'packages/sdk-browser/src/**/*.{ts,mts}'

/** A name of a frame or image number: `frame`, `images`, or one ending so (`lastFrame`,
 *  `viewImages`). */
const NAME = '/(^|[a-z])([Ff]rames?|[Ii]mages?)$/'

/** The node at `path` is a name of a frame or image number, read bare or as a member's property. */
const named = (path: string) => [`[${path}.name=${NAME}]`, `[${path}.property.name=${NAME}]`]

/** The comparison's side `side` adds one to or takes one from a number, the other side `other`:
 *  the conditions on the comparison where that number or the other side is named an image's. */
function nearOne(side: string, other: string) {
  const less = `[${side}.type='BinaryExpression'][${side}.operator=/^[-+]$/][${side}.right.value=1]`
  const more = `[${side}.type='BinaryExpression'][${side}.operator='+'][${side}.left.value=1]`
  return [
    ...[...named(`${side}.left`), ...named(other)].map((name) => `${less}${name}`),
    ...[...named(`${side}.right`), ...named(other)].map((name) => `${more}${name}`),
  ]
}

/** The `no-restricted-syntax` entries of a comparison with a neighbour on a frame or image number,
 *  refused in the engine's browser sources (`VIEW_SOURCES`) in place of `IMAGE_BEFORE`, which it
 *  holds. */
export const IMAGE_BEFORE_NAMED = [
  {
    selector: `BinaryExpression[operator=/^[!=]==?$/]:matches(${[
      ...nearOne('left', 'right'),
      ...nearOne('right', 'left'),
    ].join(', ')})`,
    message: MESSAGE,
  },
]
