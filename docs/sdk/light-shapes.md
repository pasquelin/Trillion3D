# Light shapes

`world.lightShape` holds the light shape visualization's settings, each an option of `createWorld`
too. `visualizeLightShape` (`false`) draws every point, spot and rectangle light the view draws as a
wireframe of its reach over the lit image once the scene is on it: the sphere of its range for a
point light, the cone of a spot light up to its range, the box of a rectangle light between its barn
doors and the sphere of its range (doors that shade nothing are drawn at 88 degrees
and 20 centimetres). Each light is drawn in a hue of its own, from the
farthest light to the nearest, with an opacity of `lightShapeViewMaxOpacity` (`0.1`, `0` to
`1`) that falls to nothing where the surface behind the shape comes within a metre of it. Switching
the setting fades the shapes in or out over `lightShapeViewFadeTime` seconds (`0.5`, at
least `0`): they fade in later the nearer they are to the eye, up to `lightShapeViewMaxWait`
seconds (`2.5`, at least `0`) for a shape at the eye, within `lightShapeViewMaxWaitDistance`
centimetres of it (`4000`, at least `100`), so the far ones appear first, and they fade out
together. A fade of `0` seconds is instant. So is every fade of a world in
[reference mode](captures-and-image-checks.md). A fade that has run its length is over: a duration or a
delay written after it shapes the next switch's fade, and neither brings back shapes faded out nor
dims shapes faded in.

```js
const world = createWorld('viewer', { visualizeLightShape: true }) // the shapes fade in as the scene opens
world.lightShape = { visualizeLightShape: false } // they fade out together over half a second
world.lightShape = { visualizeLightShape: true, lightShapeViewMaxOpacity: 0.3 } // fainter than they can be, fuller than the default
world.lightShape = { lightShapeViewFadeTime: 2, lightShapeViewMaxWait: 4 } // a slower switch, the far shapes four seconds ahead
world.lightShape = { lightShapeViewMaxWaitDistance: null } // back to the default, 4000 centimetres
```
