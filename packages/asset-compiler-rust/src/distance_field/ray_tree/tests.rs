//! The walk against the scene's tree, bit for bit: on soups that hold ties, on rays aimed at corners,
//! edges and box faces, and on rays along a triangle's plane.
use super::{item, stray, RayTree, Vec3, MARGIN};
use crate::distance_field::samples::directions;
use crate::hlod::flatten::bake::tree::tests::{lattice, soups, Rng};
use crate::hlod::flatten::bake::tree::Tree;
use trillion3d_math::vector::vecn::{add, scale, sub};

mod bounds;

/// `soup` with each triangle `copies` times over, so that its copies fill many leaves of one same
/// box: every ray meets them all at one `t`, and how far the walk goes before its reach stops it
/// says which it keeps.
fn stacked(soup: &[f32], copies: usize) -> Vec<f32> {
    let triangles = soup.as_chunks::<9>().0.iter();
    triangles
        .flat_map(|t| std::iter::repeat_n(t, copies))
        .flatten()
        .copied()
        .collect()
}

/// `count` triangles of the plane `y = 1.3`: a ray enters a flat box by its plane, and that entry
/// and the meeting's `t` round apart, as they do not on a lattice's even edges.
fn flat(count: usize) -> Vec<f32> {
    let mut rng = Rng(43);
    (0..count * 3)
        .flat_map(|_| {
            [
                rng.between(0.0, 4.0) as f32,
                1.3,
                rng.between(0.0, 4.0) as f32,
            ]
        })
        .collect()
}

/// The soups the walk is measured on.
fn all_soups() -> Vec<Vec<f32>> {
    let mut all = soups();
    all.extend([stacked(&lattice(2), 40), flat(300), stacked(&flat(6), 40)]);
    all
}

/// The rays' directions: a voxel's, and the axes, which run along the plane of a lattice's triangles.
fn all_directions() -> Vec<Vec3> {
    let mut all = directions();
    for axis in 0..3 {
        for sign in [-1.0, 1.0] {
            let mut d = [0.0; 3];
            d[axis] = sign;
            all.push(d);
        }
    }
    all
}

/// Where the rays are aimed: the corners, the middles of the edges and the centres of `tree`'s
/// triangles, and the corners of its boxes, where a meeting and a box's face round apart.
fn targets(tree: &Tree) -> Vec<Vec3> {
    let mut points = Vec::new();
    for slot in 0..tree.order.len() {
        let [a, b, c] = tree.corners(slot);
        let middle = |p: Vec3, q: Vec3| scale(add(p, q), 0.5);
        points.extend([a, b, c, middle(a, b), middle(b, c), middle(a, c)]);
        points.push(scale(add(add(a, b), c), 1.0 / 3.0));
    }
    for node in &tree.nodes {
        let (low, high) = (node.low.map(f64::from), node.high.map(f64::from));
        points.extend([
            low,
            high,
            [low[0], high[1], low[2]],
            [high[0], low[1], high[2]],
        ]);
    }
    points
}

/// `check` on rays along `directions` through `targets`, a share of them drawn, each of length
/// `length`, that start on the target or reach it at a quarter of their length or at a `t` drawn.
fn for_each_line(
    (points, directions, length): (&[Vec3], &[Vec3], f64),
    rng: &mut Rng,
    mut check: impl FnMut((Vec3, Vec3)),
) {
    let share = (20_000.0 / (points.len() * directions.len()) as f64).min(1.0);
    for &point in points {
        for &direction in directions {
            if rng.next() >= share {
                continue;
            }
            let ray = scale(direction, length);
            for t in [0.0, 0.25, rng.next()] {
                check((sub(point, scale(ray, t)), ray));
            }
        }
    }
}

// Behaviour: the walk answers what the scene's tree does, `t` and slot bit for bit, misses too, on
// soups of shared edges and doubled triangles, by rays aimed at their corners, edges and boxes, some
// along their planes; and the tree's own proof turns some down, which the plain walk then answers.
#[test]
fn the_walk_answers_what_the_scenes_tree_does() {
    let (all, mut rng) = (all_directions(), Rng(29));
    let (mut hits, mut misses, mut declined) = (0, 0, 0);
    for soup in all_soups() {
        let tree = Tree::from_soup(soup);
        let walker = RayTree::of(&tree, &all);
        let mut pending = Vec::new();
        for_each_line((&targets(&tree), &all, 3.0), &mut rng, |line| {
            let plain = tree.first_hit_beyond(line, 0.0, None);
            let walked = walker.first_hit(&tree, line, &mut pending);
            assert_eq!(
                walked.map(|(t, s)| (t.to_bits(), s)),
                plain.map(|(t, s)| (t.to_bits(), s))
            );
            let (found, rival) = walker.walk(line, &mut pending);
            match found {
                None => misses += 1,
                Some(met) if walker.reached(&tree, line, (met, rival)) => hits += 1,
                Some(_) => declined += 1,
            }
        });
    }
    assert!(hits > 1000 && misses > 1000, "{hits} hits, {misses} misses");
    assert!(declined > 0, "no meeting turned down of {hits}");
}

// Behaviour: a ray leaving the box of what the tree's margin proves walks the scene's tree, and so
// gives its answer.
#[test]
fn a_ray_past_the_trees_reach_walks_the_scenes_tree() {
    let tree = Tree::from_soup(soups().swap_remove(2));
    let all = all_directions();
    let walker = RayTree::of(&tree, &all);
    let mut pending = Vec::new();
    let far = 2.0 * walker.bound;
    for &direction in &all {
        let line = (scale(direction, -far), scale(direction, 2.0 * far));
        let plain = tree.first_hit_beyond(line, 0.0, None);
        assert_eq!(walker.first_hit(&tree, line, &mut pending), plain);
    }
}

// Behaviour: a tree holds each of the scene's triangles once, by its slot, in a box grown by its
// stray and the margin.
#[test]
fn a_tree_is_made_of_the_scenes_triangles() {
    let all = all_directions();
    let triangle: [f32; 9] = [1.0, 2.0, 3.0, 4.0, 2.0, 3.0, 1.0, 2.0, 3.001];
    let grown = stray(&triangle, &all, 100.0) + MARGIN * 100.0;
    let bounds = item(&triangle, &all, 100.0).bounds;
    assert!(
        f64::from(bounds.0[0]) <= 1.0 - 0.99 * grown
            && f64::from(bounds.1[2]) >= 3.001 + 0.99 * grown
    );
    for soup in soups() {
        let tree = Tree::from_soup(soup);
        let walker = RayTree::of(&tree, &all);
        assert_eq!(walker.triangles.len(), tree.order.len());
        let mut slots = walker.slots.clone();
        slots.sort_unstable();
        assert!(slots
            .iter()
            .enumerate()
            .all(|(at, &slot)| at == slot as usize));
        let (triangles, _) = tree.triangles.as_chunks::<9>();
        for (triangle, &slot) in walker.triangles.iter().zip(&walker.slots) {
            assert_eq!(triangle, &triangles[slot as usize]);
        }
    }
}

// Behaviour: a meeting on its leaf's face, whose entry rounds just past its `t`, tied with another
// at that `t`, is one the scene's walk reaches — it enters a box up to `beyond` the meeting it holds
// — and `reached` says so: the walk's answer is kept, not asked of the scene's tree again.
#[test]
fn a_meeting_whose_leaf_is_entered_just_past_it_is_reached() {
    // A triangle twice over in the plane `y = 1`, its flat leaf entered by that plane.
    let triangle = [6.0f32, 1.0, 5.0, 7.0, 1.0, 5.0, 6.0, 1.0, 6.0];
    let tree = Tree::from_soup(stacked(&triangle, 2));
    let line = (
        [8.786652719579426, 3.6528065650087296, 2.5785457501209033],
        [-11.544892320786682, -11.217445157912689, 11.49628270947236],
    );
    let corners = [0, 1, 2].map(|k| [0, 1, 2].map(|j| f64::from(triangle[3 * k + j])));
    let (t, _) =
        trillion3d_math::geometry::triangle::ray_triangle(line.0, line.1, corners, (0.0, 1.0))
            .expect("the ray meets the triangle");
    let leaf = &tree.nodes[0];
    let entry = crate::hlod::flatten::bake::tree::entered(
        leaf,
        (line.0, trillion3d_math::geometry::ray_box::inverse(line.1)),
        (0.0, 1.0),
    )
    .expect("the ray enters the leaf");
    assert!(
        entry > t,
        "the entry rounds past the meeting: {entry} for {t}"
    );
    let found = tree
        .first_hit_beyond(line, 0.0, None)
        .expect("the scene's walk meets it");
    assert_eq!(
        found,
        (t, 0),
        "the scene's walk keeps the lower of the tied slots"
    );
    let walker = RayTree::of(&tree, &all_directions());
    assert!(
        walker.reached(&tree, line, (found, t)),
        "a tie at the entry is reached"
    );
}
