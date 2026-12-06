// A history that carries the image before tells it by one test, `followsLast`
// (`packages/sdk-browser/src/frame/loop/imageNumber.ts`), on the drawn view's own numbers
// (`run.viewImages`, `run.viewFrames`): the session's (`run.images`, `run.frame`) count the images
// every view drew, and a view drawn beside another one would find no image before at each of its
// own (#1678). Its comparison written by hand on a runtime's count, `last === run.frame - 1`, is one
// AST selector of `no-restricted-syntax` (`eslint.config.ts`), refused in every file.
// `scripts/lint/lint-image-before.test.ts` plants each form and lints it through the config.

/** A runtime's count: `frame`, `images` or the view's own, of `run` or of `….run`. */
const COUNT =
  "MemberExpression[property.name=/^(frame|images|viewFrames|viewImages)$/]:matches([object.name='run'], [object.property.name='run'])"

/** The `no-restricted-syntax` entries of a comparison with the image before written by hand. */
export const IMAGE_BEFORE = [
  {
    selector: `BinaryExpression[operator=/^[!=]==?$/] > BinaryExpression[operator='-'][right.value=1] > ${COUNT}.left`,
    message:
      'Whether a history follows the image before is `followsLast` (`frame/loop/imageNumber.ts`), on the view’s own numbers (`run.viewImages`, `run.viewFrames`).',
  },
]
