//! The tree a voxel's rays walk on the CPU, beside the scene's `Tree`: the surface area tree the ray
//! tracing builds (`ray_tracing::bvh`, `ray_tracing::wide`), eight children a node, their boxes side
//! by side in single precision. Its walk answers what `Tree::first_hit_beyond` answers, the `t` and
//! the slot of a meeting bit for bit, for three reasons:
//!
//! 1. It sees every meeting. `ray_triangle` rounds, so a meeting it reports may lie off its triangle:
//!    by `stray` at most, for a ray along the tree's directions. A triangle's box is grown by that and
//!    by `MARGIN`, which the walk's own rounding stays under (`walk::spans`), so a box is refused only
//!    when no meeting in it comes before the reach. The walk ends on the meeting `beats` prefers among
//!    all those of the scene's triangles, and has seen every other up to `upward` of it.
//! 2. The scene's walk reaches that meeting if the leaf holding it accepts the ray up to it. Rounding
//!    keeps order: of two boxes, one holding the other, `ray_span` enters the larger no later and
//!    leaves it no sooner. So every node above that leaf accepts the ray too, at any reach the walk
//!    holds, and its reach is never below the nearest meeting.
//! 3. The ray can enter that leaf just past the meeting, a triangle lying on the box's face and the
//!    two rounded apart. The scene's walk enters a box up to `beyond` the meeting it holds, a slack
//!    past it, so it still reaches that leaf when the entry lies within that slack of the meeting, a
//!    tie at its `t` among them, or when no other meeting lies at or before the entry: nothing else
//!    can bring its reach below it. Failing both, which of the two it keeps depends on the order it
//!    enters boxes, and `first_hit` asks that walk itself (`walk::reached`).
//!
//! The first reason needs the rays' directions when the tree is built, to grow the box of a triangle
//! they run along, so `Scene::hit`'s rays, along any direction, walk the scene's tree.
use crate::hlod::flatten::bake::tree::Tree;
use crate::ray_tracing::abi::{RAY_TRACING_LEAF_TRIANGLES, RAY_TRACING_WIDTH};
use crate::ray_tracing::bvh::{build, Item, BINARY_NODE_BYTES};
use crate::ray_tracing::wide::{collapse, Opening, Slot, WideNode};
use rayon::prelude::*;
use trillion3d_math::geometry::aabb::aabb_of_f32;
use trillion3d_math::geometry::triangle::triangle_cross;
use trillion3d_math::vector::vecn::{dot, length, sub};
#[cfg(test)]
mod tests;
mod walk;

type Vec3 = [f64; 3];

/// The bits of a child's word that count its triangles (`Node::children`).
const COUNT_BITS: u32 = RAY_TRACING_LEAF_TRIANGLES.ilog2() + 1;

/// What a box is grown by, as a share of the largest coordinate a ray or a triangle holds (`bound`):
/// about twice what the single-precision test of a box may round its way past (`walk::spans`).
const MARGIN: f64 = 1.0 / (1u64 << 20) as f64;

/// A bound of `ray_triangle`'s rounding, twice what its operations add up to: 128 units of `2⁻⁵³` of
/// the longest vector it reads, for each `|e₀||e₁| / |d·(e₀×e₁)|` (`stray`).
const ROUNDING: f64 = 1.0 / (1u64 << 45) as f64;

/// The bytes a triangle holds in a `RayTree`: its corners, its two ranks and its share of the nodes,
/// one for four triangles; and while the tree is built, its item, its place in the build's order,
/// a binary node and its share of the wide ones.
pub(super) const RAY_TREE_TRIANGLE_BYTES: usize = size_of::<[f32; 9]>()
    + 2 * size_of::<u32>()
    + size_of::<Node>() / 4
    + size_of::<Item>()
    + size_of::<usize>()
    + BINARY_NODE_BYTES
    + size_of::<WideNode>() / 4;

/// A node: its children's boxes, the low then the high side of each axis, lane by lane, and a word
/// for each child: the rank of a node, or that of its first triangle over the count of its triangles
/// in the `COUNT_BITS` below. An empty child's box is inverted and accepts no ray. It starts a cache
/// line of Apple silicon, the two lines it fills read at once.
#[repr(align(128))]
struct Node {
    sides: [[[f32; RAY_TRACING_WIDTH]; 2]; 3],
    children: [u32; RAY_TRACING_WIDTH],
}

impl Node {
    fn of(wide: &WideNode) -> Self {
        let mut node = Self {
            sides: [[
                [f32::INFINITY; RAY_TRACING_WIDTH],
                [f32::NEG_INFINITY; RAY_TRACING_WIDTH],
            ]; 3],
            children: [0; RAY_TRACING_WIDTH],
        };
        let mut next = wide.child_base;
        for (lane, slot) in wide.slots.iter().enumerate() {
            let Some((low, high)) = slot.bounds() else {
                continue;
            };
            for axis in 0..3 {
                node.sides[axis][0][lane] = low[axis];
                node.sides[axis][1][lane] = high[axis];
            }
            node.children[lane] = match *slot {
                Slot::Leaf { count, offset, .. } => {
                    (((wide.triangle_base + offset) as u32) << COUNT_BITS) | count as u32
                }
                _ => {
                    next += 1;
                    ((next - 1) as u32) << COUNT_BITS
                }
            };
        }
        node
    }
}

/// How far off `triangle` a meeting `ray_triangle` reports may lie for a ray along one of
/// `directions`, `bound` the largest coordinate of a ray or a triangle. The test is watertight (Woop,
/// Benthin and Wald 2013): it takes the corners from the origin and shears them across the ray, each
/// rounded by some units of the longest vector it reads. A ray that meets the triangle passes within
/// it, so across the ray each corner lies within the triangle's edges of it, and the origin's side of
/// an edge, a product of two such corners, rounds by some units of that vector times the edges. Once
/// divided by the sum of the three — the triangle's area across the ray, `|d·(e₀×e₁)|` over the
/// ray's longest component —, that many units of the longest vector, times `|e₀||e₁| / |d·(e₀×e₁)|`.
/// It holds from far off as near (`tests::bounds`). A ray along the triangle's plane has no such
/// bound: what it reports may lie anywhere rays reach, four `bound`s across.
fn stray(triangle: &[f32; 9], directions: &[Vec3], bound: f64) -> f64 {
    let [a, b, c] = RayTree::corners(triangle);
    let cross = triangle_cross(a, b, c);
    let square = length(sub(b, a)) * length(sub(c, a));
    let facing =
        (directions.iter()).fold(f64::INFINITY, |least, &d| least.min(dot(d, cross).abs()));
    (ROUNDING * 4.0 * bound * square / facing).min(4.0 * bound)
}

/// What the tree is built from for `triangle`: its box, grown by what `first_hit` needs of it.
fn item(triangle: &[f32; 9], directions: &[Vec3], bound: f64) -> Item {
    let (low, high) = aabb_of_f32(triangle.as_chunks::<3>().0.iter().copied());
    let grown = (stray(triangle, directions, bound) + MARGIN * bound) as f32;
    Item::of_bounds((low.map(|v| v - grown), high.map(|v| v + grown)))
}

/// Per leaf slot of `tree`, the rank among its nodes of the leaf holding it.
fn leaves_of(tree: &Tree) -> Vec<u32> {
    let mut leaves = vec![0; tree.order.len()];
    for (rank, node) in tree.nodes.iter().enumerate() {
        if node.children().is_empty() {
            leaves[node.first..node.first + node.count].fill(rank as u32);
        }
    }
    leaves
}

/// The tree of a scene's triangles for rays along `directions`.
pub(super) struct RayTree {
    directions: Vec<Vec3>,
    /// The largest coordinate a ray may reach: past it, the boxes' margin proves nothing.
    bound: f64,
    nodes: Vec<Node>,
    /// The triangles, as the leaves take them.
    triangles: Vec<[f32; 9]>,
    /// Per triangle, its slot in the scene's `Tree`.
    slots: Vec<u32>,
    /// Per slot of the scene's `Tree`, the rank of its leaf among that tree's nodes.
    leaves: Vec<u32>,
}

impl RayTree {
    /// The tree of `tree`'s triangles, of which there is at least one, for rays along `directions`.
    pub(super) fn of(tree: &Tree, directions: &[Vec3]) -> Self {
        let (triangles, _) = tree.triangles.as_chunks::<9>();
        let largest = (tree.triangles.iter()).fold(0.0f32, |most, c| most.max(c.abs()));
        let bound = 4.0 * f64::from(largest);
        let items: Vec<Item> = (triangles.par_iter())
            .map(|triangle| item(triangle, directions, bound))
            .collect();
        let wide = collapse(&build(&items, false), Opening::Widest);
        Self {
            directions: directions.to_vec(),
            bound,
            nodes: wide.nodes.iter().map(Node::of).collect(),
            triangles: wide.triangles.iter().map(|&t| triangles[t]).collect(),
            slots: wide.triangles.iter().map(|&t| t as u32).collect(),
            leaves: leaves_of(tree),
        }
    }

    /// Whether this tree holds for rays along `directions`.
    pub(super) fn walks(&self, directions: &[Vec3]) -> bool {
        self.directions == directions
    }
}
