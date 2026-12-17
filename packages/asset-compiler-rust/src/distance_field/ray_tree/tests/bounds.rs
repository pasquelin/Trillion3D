//! The facts the walk's proof rests on (`ray_tree.rs`): how far rounding takes a reported meeting off
//! its triangle, that a larger box accepts what a box it holds does, and that the walk's test in
//! single precision takes every box a meeting lies in.
use super::super::walk::{spans, upward, Ray};
use super::super::{stray, Node, Vec3, MARGIN};
use crate::hlod::flatten::bake::tree::tests::Rng;
use crate::ray_tracing::abi::RAY_TRACING_WIDTH;
use trillion3d_math::geometry::aabb::aabb_of_f32;
use trillion3d_math::geometry::ray_box::{inverse, ray_span};
use trillion3d_math::geometry::triangle::ray_triangle;
use trillion3d_math::vector::vec3::{cross, normalized_or};
use trillion3d_math::vector::vecn::{add, scale, sub};

/// A random unit vector.
fn unit(rng: &mut Rng) -> Vec3 {
    normalized_or([0, 1, 2].map(|_| rng.between(-1.0, 1.0)), [0.0, 1.0, 0.0])
}

// Behaviour: what `ray_triangle` reports on a ray nearly along a triangle's plane, however thin the
// triangle, lies within `stray` of its box: rounding never takes a meeting out of its grown box.
#[test]
fn a_meeting_lies_within_its_triangles_stray() {
    let mut rng = Rng(31);
    let (mut met, mut bounded) = (0, 0);
    for round in 0..4_000_000u32 {
        let thin = [1.0, 1e-2, 1e-4][round as usize % 3];
        let a = [0, 1, 2].map(|_| rng.between(-500.0, 500.0));
        let (along, across) = (unit(&mut rng), unit(&mut rng));
        let length = 1.0 + 40.0 * rng.next();
        let corners = [
            a,
            add(a, scale(along, length)),
            add(add(a, scale(along, length)), scale(across, thin)),
        ];
        let triangle: [f32; 9] = std::array::from_fn(|i| corners[i / 3][i % 3] as f32);
        let [a, b, c] = corners.map(|corner| corner.map(|v| f64::from(v as f32)));
        let normal = normalized_or(cross(sub(b, a), sub(c, a)), [0.0, 1.0, 0.0]);
        // Aimed at a corner, on its box's corner, or along an edge.
        let within = match round % 4 {
            0 => a,
            1 => b,
            2 => c,
            _ => add(a, scale(sub(b, a), rng.next())),
        };
        // A direction in the plane, lifted from it by far less than any angle a test would meet.
        let lift = 10f64.powf(rng.between(-17.0, -3.0));
        let flat = normalized_or(cross(normal, unit(&mut rng)), [1.0, 0.0, 0.0]);
        let direction = normalized_or(add(flat, scale(normal, lift)), flat);
        let ray = scale(direction, rng.between(20.0, 120.0));
        let origin = sub(
            add(within, scale(normal, lift * rng.between(-1.0, 1.0))),
            scale(ray, 0.5),
        );
        let Some((t, _)) = ray_triangle(origin, ray, [a, b, c], (0.0, 1.0)) else {
            continue;
        };
        met += 1;
        let (low, high) = aabb_of_f32(triangle.as_chunks::<3>().0.iter().copied());
        let at = add(origin, scale(ray, t));
        let off = (0..3).fold(0.0f64, |most, k| {
            most.max(f64::from(low[k]) - at[k])
                .max(at[k] - f64::from(high[k]))
        });
        let strays = stray(&triangle, &[direction], 1000.0);
        assert!(
            off <= strays,
            "{off} past {strays}, {corners:?} {origin:?} {ray:?}"
        );
        bounded += u32::from(strays < 1000.0);
    }
    assert!(
        met > 10_000 && bounded > 1_000,
        "{met} met, {bounded} bounded"
    );
}

// Behaviour: from far off, a small triangle's meeting lies within `stray` of its box too. The
// watertight test takes the corners from the origin, each rounded by units of that distance, and
// multiplies them two by two: the bound must hold where a ray comes from across the scene to a
// triangle a millimetre across, not only from near it.
#[test]
fn a_meeting_from_far_off_lies_within_its_small_triangles_stray() {
    let mut rng = Rng(43);
    let mut met = 0;
    for round in 0..1_000_000u32 {
        let size = 10f64.powf(rng.between(-3.0, 0.0));
        let a = [0, 1, 2].map(|_| rng.between(-300.0, 300.0));
        let (along, across) = (unit(&mut rng), unit(&mut rng));
        let corners = [
            a,
            add(a, scale(along, size)),
            add(a, scale(across, size * rng.between(0.1, 1.0))),
        ];
        let triangle: [f32; 9] = std::array::from_fn(|i| corners[i / 3][i % 3] as f32);
        let [a, b, c] = corners.map(|corner| corner.map(|v| f64::from(v as f32)));
        // Aimed at a corner or along an edge, from 100 to 600 away, at any angle to the plane.
        let within = match round % 4 {
            0 => a,
            1 => b,
            2 => c,
            _ => add(a, scale(sub(b, a), rng.next())),
        };
        let from = scale(unit(&mut rng), rng.between(100.0, 600.0));
        let origin = add(within, from);
        let ray = scale(from, -2.0);
        let Some((t, _)) = ray_triangle(origin, ray, [a, b, c], (0.0, 1.0)) else {
            continue;
        };
        met += 1;
        let (low, high) = aabb_of_f32(triangle.as_chunks::<3>().0.iter().copied());
        let at = add(origin, scale(ray, t));
        let off = (0..3).fold(0.0f64, |most, k| {
            most.max(f64::from(low[k]) - at[k])
                .max(at[k] - f64::from(high[k]))
        });
        let direction = normalized_or(ray, [0.0, 1.0, 0.0]);
        let strays = stray(&triangle, &[direction], 1000.0);
        assert!(
            off <= strays,
            "{off} past {strays}, {corners:?} {origin:?} {ray:?}"
        );
    }
    assert!(met > 100_000, "{met} met");
}

// Behaviour: of two boxes, one holding the other, `ray_span` enters the larger no later and accepts
// it whenever it accepts the smaller: rounding keeps order, so no ancestor refuses what a leaf takes.
#[test]
fn a_box_holding_another_accepts_every_ray_it_does() {
    let mut rng = Rng(37);
    let mut accepted = 0;
    for _ in 0..2_000_000 {
        let at = [0, 1, 2].map(|_| rng.between(-100.0, 100.0));
        let inner: Vec3 = [0, 1, 2].map(|_| rng.between(0.0, 1.0));
        let outer = inner.map(|side| side + rng.between(0.0, 1e-6));
        let single = |p: Vec3| p.map(|v| f64::from(v as f32));
        let small = (single(sub(at, inner)), single(add(at, inner)));
        let large = (single(sub(at, outer)), single(add(at, outer)));
        // Aimed at the small box's corner, where its slabs round apart.
        let ray = scale(unit(&mut rng), rng.between(1.0, 300.0));
        let origin = sub(small.1, scale(ray, rng.between(0.0, 1.0)));
        let line = (origin, inverse(ray));
        if let Some(entry) = ray_span(small, line, (0.0, 1.0)) {
            accepted += 1;
            let held = ray_span(large, line, (0.0, 1.0));
            assert!(
                held.is_some_and(|outer| outer <= entry),
                "{small:?} {large:?} {line:?}"
            );
        }
    }
    assert!(accepted > 10_000, "{accepted} accepted");
}

/// Where `spans` enters the box `low, high`, lane 3 of a node, and whether it takes the box before `t`.
fn span_of_box(
    (low, high): ([f32; 3], [f32; 3]),
    (origin, ray): (Vec3, Vec3),
    t: f64,
) -> (f32, bool) {
    let mut sides = [[
        [f32::INFINITY; RAY_TRACING_WIDTH],
        [f32::NEG_INFINITY; RAY_TRACING_WIDTH],
    ]; 3];
    for axis in 0..3 {
        (sides[axis][0][3], sides[axis][1][3]) = (low[axis], high[axis]);
    }
    let node = Node {
        sides,
        children: [0; RAY_TRACING_WIDTH],
    };
    let (entries, met) = spans(&node, &Ray::of(origin, ray), upward(t));
    (entries[3], met == 1 << 3)
}

// Behaviour: the walk's test in single precision takes every box a meeting's point lies in, from
// the far corner of the world it allows, entering no later than the meeting.
#[test]
fn the_single_precision_test_takes_every_box_a_meeting_lies_in() {
    let mut rng = Rng(41);
    let reach = 1000.0;
    let margin = MARGIN * reach;
    for _ in 0..4_000_000 {
        let side = [0, 1, 2].map(|_| 10f64.powf(rng.between(-6.0, 2.0)));
        let middle = [0, 1, 2].map(|_| rng.between(-reach / 2.0, reach / 2.0));
        let point = [0, 1, 2].map(|k| middle[k] + side[k] * rng.between(-1.0, 1.0));
        let grown = |p: Vec3, by: f64| p.map(|v| (v + by) as f32);
        let low = grown(sub(middle, side), -margin);
        let high = grown(add(middle, side), margin);
        let t = rng.next();
        let ray = scale(unit(&mut rng), 10f64.powf(rng.between(-1.0, 2.5)));
        let origin = sub(point, scale(ray, t));
        if (0..3).any(|k| origin[k].abs() + ray[k].abs() > reach) {
            continue;
        }
        let (entry, took) = span_of_box((low, high), (origin, ray), t);
        assert!(
            took && entry <= t as f32 * (1.0 + f32::EPSILON),
            "{low:?} {high:?} {origin:?} {ray:?} {t}"
        );
    }
}
