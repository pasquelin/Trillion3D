//! The bound a joint at rest is held to (`skinned.rs` `joint_matrix`), on the figures of
//! `figure.rs`: `16 · (nodes + 1)` `f32` epsilons (2⁻²³) of the figure's reach, `nodes` the
//! joint and every node above it. A joint off its bind by less is read as bound where it stands,
//! its vertex where the file has it, to the bit; one off by more keeps its offset. Each row says
//! which change of the rule turns it red.
use super::*;

/// The one vertex of the figure `gltf` over `bin`, skinned at rest, whichever bone holds it.
fn read_vertex(gltf: &Value, bin: &[u8]) -> [f64; 3] {
    let bones = bones(gltf, bin);
    let points: Vec<[f64; 3]> = (bones.iter())
        .flat_map(|bone| bone.points.iter().copied())
        .collect();
    assert_eq!(points.len(), 1, "{points:?}");
    points[0]
}

/// The vertex of `figure` with node `node` posed after the binds were taken: its translation
/// along `axis` set to `at`.
fn posed(figure: Figure, node: usize, axis: usize, at: f64) -> [f64; 3] {
    let (mut gltf, bin) = figure.build();
    gltf["nodes"][node]["translation"][axis] = json!(at);
    read_vertex(&gltf, &bin)
}

#[test]
fn a_joint_thirty_nodes_deep_is_read_as_bound_where_it_stands_by_an_offset_its_root_keeps() {
    // Thirty nodes, each 1/16 m above its parent: the tip stands 29/16 = 1.8125 m from the
    // origin, the figure's reach. The tip composes its 30 nodes and its bind, 31 transforms:
    // 31 · 16 · 2⁻²³ · 1.8125 m = 107 µm, where one transform rounds 16 · 2⁻²³ · 1.8125 m
    // = 3.5 µm and the root, one node and its bind, 2 · 16 · 2⁻²³ · 1.8125 m = 6.9 µm. Each
    // posed 2⁻¹⁶ m = 15.3 µm along x in turn, the vertex on it: the tip is read as bound where
    // it stands, its vertex where the file has it; the root keeps the offset, its vertex moved
    // by it. A bound blind to the depth (`nodes + 1` taken as 1) keeps the tip's offset; one of
    // a fixed depth reads the root's as rounding too.
    const OFFSET: f64 = 1.0 / 65536.0;
    let chain = Figure {
        depth: 30,
        step: [0.0, 1.0 / 16.0, 0.0],
        ..HUMAN
    };
    for (joint, weights, moved) in [(chain.depth, [0.0, 1.0], 0.0), (ROOT, [1.0, 0.0], OFFSET)] {
        let got = posed(Figure { weights, ..chain }, joint, 0, OFFSET);
        let want = [1.0 + moved, 2.0, 3.0];
        assert_eq!(
            got.map(f64::to_bits),
            want.map(f64::to_bits),
            "node {joint}: {got:?}"
        );
    }
}

#[test]
fn a_joint_five_nodes_deep_is_held_to_20_um_at_the_origin_and_a_millimetre_100_m_from_it() {
    // The doc's numbers (`docs/compiler/ragdoll.md`): a tip five nodes above its root, 7/16 m
    // apart, composes 6 transforms, held to 6 · 16 · 2⁻²³ of the figure's reach. Standing at
    // the origin the figure reaches 1.75 m: 20.0 µm; standing 100 m along x it reaches
    // √(100² + 1.75²) = 100.02 m: 1.145 mm. The tip posed along x by the power of two under
    // the bound — 2⁻¹⁶ m = 15.3 µm, 2⁻¹⁰ m = 0.98 mm — is read as bound where it stands, its
    // vertex where the file has it; by twice that — 30.5 µm, 1.95 mm, under twice the bound —
    // it keeps the offset, its vertex moved by it. A bound doubled, or a hundred times as wide,
    // reads the second as rounding; one halved, or of a reach taken as 1 m, keeps the first.
    for (at, under) in [([0.0; 3], 1.0 / 65536.0), ([100.0, 0.0, 0.0], 1.0 / 1024.0)] {
        let figure = Figure {
            at,
            depth: 5,
            step: [0.0, 7.0 / 16.0, 0.0],
            weights: [0.0, 1.0],
            ..HUMAN
        };
        for (offset, moved) in [(under, 0.0), (2.0 * under, 2.0 * under)] {
            let got = posed(figure, figure.depth, 0, offset);
            let want = [1.0 + moved, 2.0, 3.0];
            assert_eq!(
                got.map(f64::to_bits),
                want.map(f64::to_bits),
                "{at:?}, posed {offset} m: {got:?}"
            );
        }
    }
}

#[test]
fn a_joint_turned_two_milliradians_or_scaled_one_percent_off_its_bind_moves_its_vertex() {
    // The root at the origin, the tip 1.75 m above it: the root is held to
    // 2 · 16 · 2⁻²³ · 1.75 m = 6.7 µm. Turned 2 mrad about +z, unmoved, its matrix moves a
    // point within the reach by up to (1 − cos 0.002 + sin 0.002) · 1.75 m = 3.5 mm along x;
    // scaled by 1.01, by 0.01 · 1.77 m = 18 mm. Neither is rounding: the vertex, wholly on the
    // root, is skinned by the root's world, to the bit — turned 4.5 mm, or scaled 37 mm. A rule
    // measuring the move of the translation alone (`turned(row) · reach` left out) reads both
    // as rounding.
    let half = 1e-3_f64;
    let poses = [
        ("rotation", json!([0.0, 0.0, half.sin(), half.cos()])),
        ("scale", json!([1.01, 1.01, 1.01])),
    ];
    for (key, pose) in poses {
        let (mut gltf, bin) = HUMAN.build();
        gltf["nodes"][ROOT][key] = pose;
        let world = world_matrices(&gltf).expect("worlds");
        let want = transform_point(&world[ROOT], VERTEX.map(f64::from));
        let got = read_vertex(&gltf, &bin);
        assert_eq!(
            got.map(f64::to_bits),
            want.map(f64::to_bits),
            "{key}: {got:?}"
        );
        let moved = length(sub(got, VERTEX.map(f64::from)));
        assert!(moved > 4e-3, "{key}: {moved} m");
    }
}

#[test]
fn a_vertex_between_a_joint_at_rest_and_one_posed_a_centimetre_off_stands_halfway() {
    // The root 10 cm along x, the tip 1.75 m above it: the root is held to at least
    // 2 · 16 · 2⁻²³ · 1.75 m = 6.7 µm. Its bind rounds 0.1 to `f32`: its matrix moves a point
    // by r = 0.1 − f32(0.1) = −1.5 nm, rounding, and it skins by the identity. The tip posed
    // 1 cm along x moves a point by t = (0.01 + 0.1) − f32(0.1), kept. A vertex weighing half
    // on each stands at the half of the two, x = ½ · 1 + ½ · (1 + t) summed as the gathering
    // sums it, y and z where the file has them: the snap moves it r/2 = 0.75 nm from where the
    // root's own matrix puts it, under the root's bound. Without the snap the 0.75 nm stays.
    let figure = Figure {
        at: [0.1, 0.0, 0.0],
        weights: [0.5, 0.5],
        ..HUMAN
    };
    let got = posed(figure, figure.depth, 0, 0.01);
    let stored = f64::from(0.1_f32);
    let (r, t) = (0.1 - stored, (0.01 + 0.1) - stored);
    let want = [0.5 + (1.0 + t) * 0.5, 2.0, 3.0];
    assert_eq!(got.map(f64::to_bits), want.map(f64::to_bits), "{got:?}");
    let own = (1.0 + r) * 0.5 + (1.0 + t) * 0.5;
    let bound = 2.0 * 16.0 * f64::from(f32::EPSILON) * 1.75;
    assert!((got[0] - own).abs() <= bound, "{got:?}, {own}");
}

#[test]
fn a_skin_whose_inverse_bind_holds_no_number_is_refused_by_its_name() {
    // A NaN where the tip's bind holds its x translation: the binds' reader refuses a value
    // that is not finite, as every attribute's reader does, so the skin is refused by the name
    // of what it read before any joint is skinned, and nothing panics.
    let (gltf, mut bin) = HUMAN.build();
    // The binds' view, the fourth; the tip's matrix after the root's, x its thirteenth number.
    let binds = gltf["bufferViews"][3]["byteOffset"]
        .as_u64()
        .expect("an offset") as usize;
    let at = binds + 4 * (16 + 12);
    bin[at..at + 4].copy_from_slice(&f32::NAN.to_le_bytes());
    let refused = read_skin(&gltf, &bin).err().expect("refused");
    assert_eq!(refused.code, "NONFINITE_ATTRIBUTE", "{refused:?}");
    assert!(
        refused
            .message
            .contains("skin.inverseBindMatrices is not finite"),
        "{refused:?}"
    );
}

#[test]
fn a_figure_scaled_a_hundredfold_or_a_hundredth_is_read_at_rest_and_posed_at_its_own_size() {
    // The root scaled by `scale`, the binds made for it, the tip 3.5 · scale m above the root:
    // the figure's reach. ×100: the binds scale by f32(1/100) = (1 − 3 · 2⁻²⁷)/100, so the
    // root's matrix scales a point by 1 − 2.2 · 10⁻⁸ and moves one within the 350 m reach by
    // 7.8 µm: rounding, under the root's bound 2 · 16 · 2⁻²³ · 350 m = 1.3 mm, the vertex read
    // where the file has it. ×0.01: 1/0.01 rounds to 100 and 0.01 · 100 to 1, the binds exact:
    // read where the file has it too. At both, the tip posed 2⁻¹² of a unit of its own along y
    // — 2.4 cm, 2.4 µm — twelve times its bound 3 · 16 · 2⁻²³ · 3.5 · scale m (2.0 mm,
    // 0.2 µm), keeps it. A bound of a unit reach (`noise` left at `epsilons`), 3.8 µm for the
    // root and 5.7 µm for the tip, keeps the ×100 root's 7.8 µm and reads the ×0.01 tip's
    // 2.4 µm as rounding.
    let file = VERTEX.map(|e| f64::from(e).to_bits());
    for scale in [100.0, 0.01] {
        let figure = Figure {
            scale,
            step: [0.0, 3.5, 0.0],
            ..HUMAN
        };
        let (gltf, bin) = figure.build();
        let got = read_vertex(&gltf, &bin);
        assert_eq!(got.map(f64::to_bits), file, "×{scale}: {got:?}");
        let tip = Figure {
            weights: [0.0, 1.0],
            ..figure
        };
        let moved = posed(tip, tip.depth, 1, 3.5 + 1.0 / 4096.0)[1] - 2.0;
        let offset = scale / 4096.0;
        assert!(
            (moved - offset).abs() < offset / 100.0,
            "×{scale}: {moved} m"
        );
    }
}
