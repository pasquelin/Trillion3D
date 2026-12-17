//! The walk of a `RayTree`, nearest box first, and the proof its answer is the scene's tree's.
use super::{Node, RayTree, Vec3, COUNT_BITS};
use crate::hlod::flatten::bake::tree::{beats, beyond, entered, Tree};
use crate::ray_tracing::abi::RAY_TRACING_WIDTH;
use trillion3d_math::geometry::ray_box::inverse;
use trillion3d_math::geometry::triangle::TriangleRay;
use trillion3d_math::vector::vec3::point;

/// A child waiting: where the ray enters it, and its word (`Node::children`).
type Pending = (f32, u32);

/// A meeting's `t` and its slot in the scene's tree.
type Meeting = (f64, usize);

/// A ray as single precision reads it. Its reciprocals are finite: past this bound, a ray along an
/// axis meets the same boxes.
pub(super) struct Ray {
    origin: [f32; 3],
    inverse: [f32; 3],
    /// Per axis, the side of a box the ray enters it by.
    entered_by: [usize; 3],
}

impl Ray {
    pub(super) fn of(origin: Vec3, ray: Vec3) -> Self {
        let inverse = ray.map(|d| ((1.0 / d) as f32).clamp(-1.0e30, 1.0e30));
        Self {
            origin: origin.map(|c| c as f32),
            inverse,
            entered_by: inverse.map(|i| usize::from(i < 0.0)),
        }
    }
}

/// `t` in single precision, never below it: what the walk holds its reach at. A box is refused only
/// when the ray enters it past that, so the walk sees every meeting up to it.
pub(super) fn upward(t: f64) -> f32 {
    (t as f32).next_up()
}

/// Where `ray` enters each child of `node`, and a bit for each it meets before `reach`. Reading
/// `(side - origin) · inverse` in single precision moves a side along the ray by under half the
/// margin of a box (`MARGIN`): a child is taken at any `t` where the ray lies in its box, the margin
/// aside, and entered no later.
#[inline]
pub(super) fn spans(node: &Node, ray: &Ray, reach: f32) -> ([f32; RAY_TRACING_WIDTH], u32) {
    let (mut entry, mut exit) = ([0.0f32; RAY_TRACING_WIDTH], [reach; RAY_TRACING_WIDTH]);
    for axis in 0..3 {
        let sides = &node.sides[axis];
        let (near, far) = (
            &sides[ray.entered_by[axis]],
            &sides[1 - ray.entered_by[axis]],
        );
        let (origin, inverse) = (ray.origin[axis], ray.inverse[axis]);
        for lane in 0..RAY_TRACING_WIDTH {
            entry[lane] = entry[lane].max((near[lane] - origin) * inverse);
            exit[lane] = exit[lane].min((far[lane] - origin) * inverse);
        }
    }
    let mut met = 0;
    for lane in 0..RAY_TRACING_WIDTH {
        met |= u32::from(entry[lane] <= exit[lane]) << lane;
    }
    (entry, met)
}

impl RayTree {
    /// The corners of `triangle`, widened.
    pub(super) fn corners(triangle: &[f32; 9]) -> [Vec3; 3] {
        [0, 1, 2].map(|k| point(triangle, k))
    }

    /// The meeting `beats` prefers among all those of `origin + t·ray` with the triangles for
    /// `0 < t < 1`, and the least `t` of the others it has seen, which are all those up to `upward`
    /// of it. `pending` lends the walk its stack: a surface area tree has no bound on its depth.
    pub(super) fn walk(
        &self,
        (origin, ray): (Vec3, Vec3),
        pending: &mut Vec<Pending>,
    ) -> (Option<Meeting>, f64) {
        let single = Ray::of(origin, ray);
        let sighted = TriangleRay::new(origin, ray);
        let mut found: Option<Meeting> = None;
        let mut rival = f64::INFINITY;
        let mut reach = upward(1.0);
        pending.clear();
        pending.push((0.0, 0));
        while let Some((entry, word)) = pending.pop() {
            if entry > reach {
                continue;
            }
            let (count, at) = (
                (word & ((1 << COUNT_BITS) - 1)) as usize,
                (word >> COUNT_BITS) as usize,
            );
            if count == 0 {
                let node = &self.nodes[at];
                let (entries, mut met) = spans(node, &single, reach);
                let base = pending.len();
                while met != 0 {
                    let lane = met.trailing_zeros() as usize;
                    met &= met - 1;
                    // The nearest goes last: it is entered first.
                    let place = pending[base..].partition_point(|held| held.0 >= entries[lane]);
                    pending.insert(base + place, (entries[lane], node.children[lane]));
                }
                continue;
            }
            for triangle in at..at + count {
                let corners = Self::corners(&self.triangles[triangle]);
                let Some((t, _)) = sighted.hit(corners, (0.0, 1.0)) else {
                    continue;
                };
                let met = (t, self.slots[triangle] as usize);
                if beats(found, met) {
                    rival = found.map_or(rival, |(held, _)| rival.min(held));
                    found = Some(met);
                    reach = upward(t);
                } else {
                    rival = rival.min(t);
                }
            }
        }
        (found, rival)
    }

    /// Whether the walk of `tree` reaches `found`, the meeting of `line` nearest of all (the module's
    /// second and third reasons), `rival` the next: its leaf is entered up to `beyond` its `t`, as
    /// that walk enters a box while it holds a meeting there, or before any rival.
    pub(super) fn reached(
        &self,
        tree: &Tree,
        line: (Vec3, Vec3),
        (found, rival): (Meeting, f64),
    ) -> bool {
        let (t, slot) = found;
        let leaf = &tree.nodes[self.leaves[slot] as usize];
        let spanned = (line.0, inverse(line.1));
        entered(leaf, spanned, (0.0, 1.0)).is_some_and(|entry| {
            entry <= beyond(t) || (entry <= f64::from(upward(t)) && rival > entry)
        })
    }

    /// What `tree.first_hit_beyond(line, 0.0, None)` gives, `tree` being the one this was built from,
    /// for a ray along one of the tree's directions.
    pub(in crate::distance_field) fn first_hit(
        &self,
        tree: &Tree,
        (origin, ray): (Vec3, Vec3),
        pending: &mut Vec<Pending>,
    ) -> Option<Meeting> {
        let within = (0..3).all(|k| origin[k].abs() + ray[k].abs() <= self.bound);
        if within {
            let (found, rival) = self.walk((origin, ray), pending);
            match found {
                None => return None,
                Some(met) if self.reached(tree, (origin, ray), (met, rival)) => return found,
                Some(_) => {}
            }
        }
        tree.first_hit_beyond((origin, ray), 0.0, None)
    }
}
