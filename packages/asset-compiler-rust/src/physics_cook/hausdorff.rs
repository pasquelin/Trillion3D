//! The distance between the collision level and the drawn level 0, measured both ways: every
//! vertex, edge midpoint and centroid of one side to the nearest triangle of the other, the largest
//! kept (a sampled Hausdorff distance, published as such). Triangles are binned in a uniform grid
//! and a query widens ring by ring until no nearer cell can remain, passing over a triangle whose
//! box lies farther than the nearest found.
mod bounded;
mod grid;
mod level0;
#[cfg(test)]
pub(crate) mod reference;
use bounded::one_sided;
use grid::Grid;
pub(crate) use level0::Level0;

type P = [f64; 3];
