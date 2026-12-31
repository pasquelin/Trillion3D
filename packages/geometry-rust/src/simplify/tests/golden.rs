//! The region simplifier held bit for bit: a bumpy sphere open on one face, carrying every
//! attribute role, the rim of its hole free, locked or held, solved under every rule towards a
//! series of targets (`Region::solve_from`) and to stand-ins' errors (`Region::solve_to`); what
//! each solve keeps, where it moves it, the values it solves and its error, fingerprinted
//! (`fingerprint`).
use crate::simplify::region::{surface_area, Region, SolvedRegion};
use crate::simplify::*;
use crate::testing::exact::{bumpy_sphere, fingerprint, leaves, normals_of};

/// What a solve gave: its triangles, its positions' and values' bits, which vertices it moved and
/// its error.
fn solved_bits(solved: &SolvedRegion) -> (Vec<u32>, Vec<u32>, Vec<u32>, Vec<bool>, u64) {
    let bits = |floats: &[f32]| floats.iter().map(|x| x.to_bits()).collect::<Vec<_>>();
    let moved = (0..solved.region.remap.len()).map(|v| solved.moved(v));
    (
        solved.indices.clone(),
        bits(&solved.positions),
        bits(&solved.values),
        moved.collect(),
        solved.error_object.to_bits(),
    )
}

/// Per vertex, a value of `width` floats read off its position and its rank.
fn made(positions: &[f32], width: usize, f: impl Fn(usize, [f32; 3]) -> f32) -> Vec<f32> {
    let vertices = positions.len() / 3;
    (0..vertices * width)
        .map(|i| {
            let v = i / width;
            f(i % width, [0, 1, 2].map(|k| positions[v * 3 + k]))
        })
        .collect()
}

/// How the rim of the sphere's hole is held: free, locked, or locked and held drawn.
#[derive(Clone, Copy, PartialEq)]
enum Seam {
    Free,
    Locked,
    Held,
}

/// The sphere's attributes beside its normals and texture coordinates: a tangent, a colour and
/// bones, each read off a vertex's position.
fn made_attributes(positions: &[f32]) -> [Vec<f32>; 3] {
    let tangents = made(positions, 4, |k, p| [p[1], -p[0], 0.25, p[2].signum()][k]);
    let colors = made(positions, 3, |k, p| (p[k] + 1.0) * 0.5);
    let bones = made(positions, 4, |k, p| {
        [(p[0] * 4.0).floor(), 0.0, 0.0, 0.0][k]
    });
    [tangents, colors, bones]
}

/// Per vertex of the sphere, whether it lies on the rim of its last face, by its position's bits:
/// every face's vertices there.
fn on_rim(positions: &[f32]) -> impl Fn(u32) -> bool + '_ {
    let (w, face) = (21, positions.len() / 3 / 6);
    let bits = move |v: usize| [0, 1, 2].map(|k| positions[v * 3 + k].to_bits());
    let edge = |x: usize| x == 0 || x == w - 1;
    let rim: std::collections::HashSet<[u32; 3]> = (0..face)
        .filter(|&v| edge(v % w) || edge(v / w))
        .map(|v| bits(face * 5 + v))
        .collect();
    move |v| rim.contains(&bits(v as usize))
}

/// The fingerprint of the sphere's solves under `rules`, the rim of its hole held by `seam`.
fn solves(rules: SolveRules, seam: Seam) -> u64 {
    let ((positions, mut indices), normals, uvs) = bumpy_sphere(20, 1.0, 0.1);
    // Its last face left out: an open border for the area a solve keeps to push.
    indices.truncate(indices.len() / 6 * 5);
    let [tangents, colors, bones] = made_attributes(&positions);
    let attribute = |values, width, weight, role| Attribute {
        values,
        width,
        weight,
        role,
    };
    let attributes = [
        attribute(&normals, 3, 0.5, Role::Normal),
        attribute(&tangents, 4, 0.25, Role::Tangent),
        attribute(&colors, 3, 0.75, Role::Color),
        attribute(&uvs, 2, 1.0, Role::Texture),
        attribute(&bones, 4, 0.0, Role::Bones),
    ];
    let rim = on_rim(&positions);
    let locked = |v: u32| seam != Seam::Free && rim(v);
    let area = surface_area(&positions, &indices);
    // A free rim's sphere carries no bones, the one attribute weighed at zero.
    let carried = &attributes[..if seam == Seam::Free { 4 } else { 5 }];
    let mut region =
        Region::of(&positions, carried, &locked, &indices, area, rules).expect("sphere");
    if seam == Seam::Held {
        region.hold(region.locked.clone());
    }
    let triangles = indices.len() / 3;
    let mut run = None;
    let mut found = Vec::new();
    for target in [triangles * 3 / 4, triangles / 3, triangles / 10, 60, 2] {
        found.push(solved_bits(&region.solve_from(&mut run, target)));
    }
    for (error, limit) in [(0.001, 100), (0.02, 40), (1.0, 4)] {
        found.push(solved_bits(&region.solve_to((triangles / 2, error), limit)));
    }
    fingerprint(&found)
}

#[test]
fn the_region_simplifier_holds_its_bits_under_every_rule() {
    // `hold_texture` is read before the simplifier, which sees only a texture weighed at zero.
    let rules = |edge_length_bound, keep_area| SolveRules {
        edge_length_bound,
        keep_area,
        hold_texture: false,
    };
    let found = [
        solves(rules(0.0, false), Seam::Free),
        solves(rules(0.0, false), Seam::Locked),
        solves(rules(0.0, false), Seam::Held),
        solves(rules(0.6, false), Seam::Free),
    ];
    let held = [
        0x2d9a_ad33_6920_c65b,
        0xbcc3_9fc9_d7c5_0f34,
        0xbcc3_9fc9_d7c5_0f34,
        0x321b_da8f_962a_6236,
    ];
    assert_eq!(found, held, "{found:#018x?}");
}

// Separate leaves lose their area as they simplify: the solve that keeps it pushes their border.
#[test]
fn the_region_simplifier_keeps_the_area_of_leaves_bit_for_bit() {
    let (positions, indices) = leaves(300, 2.0, 3);
    let normals = normals_of(&positions, &indices);
    let attributes = [Attribute {
        values: &normals,
        width: 3,
        weight: 0.5,
        role: Role::Normal,
    }];
    let found = [false, true].map(|keep_area| {
        let rules = SolveRules {
            keep_area,
            ..SolveRules::default()
        };
        let area = surface_area(&positions, &indices);
        let region =
            Region::of(&positions, &attributes, &|_| false, &indices, area, rules).expect("leaves");
        let targets = [400, 150, 40];
        let solved = targets.map(|target| solved_bits(&region.solve_from(&mut None, target)));
        fingerprint(&solved)
    });
    assert_eq!(
        found,
        [0xb5a6_db09_c9ee_cb3f, 0x1004_cd74_f33d_1b0b],
        "{found:#018x?}"
    );
}
