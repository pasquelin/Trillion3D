use super::*;

/// Points on a cylinder of radius `r` around `+x`, from `x0` to `x1`: rings of sixteen.
fn cylinder(r: f64, (x0, x1): (f64, f64), rings: usize) -> Vec<[f64; 3]> {
    let mut points = Vec::new();
    for ring in 0..=rings {
        let x = x0 + (x1 - x0) * ring as f64 / rings as f64;
        for k in 0..16 {
            let a = std::f64::consts::TAU * k as f64 / 16.0;
            points.push([x, r * a.cos(), r * a.sin()]);
        }
    }
    points
}

#[test]
fn the_principal_axis_is_the_covariances_largest_eigenvector() {
    // A symmetric matrix of eigenvalues 9, 4 and 1, its largest along (1, 2, 2) / 3.
    let u = [1.0 / 3.0, 2.0 / 3.0, 2.0 / 3.0];
    let v = [2.0 / 3.0, 1.0 / 3.0, -2.0 / 3.0];
    let w = [2.0 / 3.0, -2.0 / 3.0, 1.0 / 3.0];
    let a: [[f64; 3]; 3] = std::array::from_fn(|r| {
        std::array::from_fn(|c| 9.0 * u[r] * u[c] + 4.0 * v[r] * v[c] + w[r] * w[c])
    });
    let found = principal(a).expect("an axis");
    assert!((dot(found, u).abs() - 1.0).abs() < 1e-9, "{found:?}");
    assert_eq!(principal([[0.0; 3]; 3]), None);
}

#[test]
fn a_limbs_capsule_follows_its_bone_and_spans_its_vertices() {
    let points = cylinder(0.05, (0.0, 0.3), 12);
    // The bone toward its child lies 10° off the vertices' axis: the capsule follows the bone.
    let tilted = [10f64.to_radians().cos(), 10f64.to_radians().sin(), 0.0];
    let capsule = fit(
        &points,
        Lead::Bone(Some(tilted)),
        0.9,
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert_eq!(capsule.axis, tilted);
    // Along the bone itself it holds the vertices: its radius theirs, its cylinder their length,
    // as a capsule holds a tube's rim only so.
    let capsule = fit(
        &points,
        Lead::Bone(Some([1.0, 0.0, 0.0])),
        0.9,
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!((capsule.radius - 0.05).abs() < 1e-9, "{capsule:?}");
    assert!((capsule.half_height - 0.15).abs() < 1e-9, "{capsule:?}");
    assert!((capsule.center[0] - 0.15).abs() < 1e-9 && capsule.center[1].abs() < 1e-9);
    // A bone across its vertices is not followed: the vertices' own axis is.
    let capsule = fit(
        &points,
        Lead::Bone(Some([0.0, 1.0, 0.0])),
        0.9,
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!((capsule.axis[0] - 1.0).abs() < 1e-9, "{capsule:?}");
}

#[test]
fn a_rounded_end_ends_the_capsule_near_the_skin() {
    // A sphere of radius 0.1 around (0, 0.3, 0): its capsule reaches a little past it along its
    // axis, never a tube's radius more.
    let mut points = Vec::new();
    for ring in 1..12 {
        let polar = std::f64::consts::PI * ring as f64 / 12.0;
        for k in 0..16 {
            let a = std::f64::consts::TAU * k as f64 / 16.0;
            let (s, c) = polar.sin_cos();
            points.push([0.1 * s * a.cos(), 0.3 + 0.1 * c, 0.1 * s * a.sin()]);
        }
    }
    let capsule = fit(
        &points,
        Lead::Bone(Some([0.0, 1.0, 0.0])),
        0.9,
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!((capsule.radius - 0.1).abs() < 0.005, "{capsule:?}");
    assert!(capsule.half_height + capsule.radius < 0.13, "{capsule:?}");
    assert!((capsule.center[1] - 0.3).abs() < 1e-9, "{capsule:?}");
}

#[test]
fn a_few_stray_vertices_never_swell_the_radius() {
    let mut points = cylinder(0.05, (0.0, 0.3), 12);
    points.extend([[0.15, 0.5, 0.0], [0.15, 0.0, 0.6], [0.1, -0.4, 0.0]]);
    let capsule = fit(
        &points,
        Lead::Bone(Some([1.0, 0.0, 0.0])),
        0.9,
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!(capsule.radius < 0.06, "{capsule:?}");
    // The farthest vertex would have made it ten times wider.
    let widest = fit(
        &points,
        Lead::Bone(Some([1.0, 0.0, 0.0])),
        1.0,
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!(widest.radius > 0.5, "{widest:?}");
    assert_eq!(
        fit(&[], Lead::Bone(None), 0.9, &mut Scratch::default()).map(|c| c.radius),
        None
    );
}

#[test]
fn a_capsules_volume_is_its_cylinder_and_its_caps() {
    let capsule = Capsule {
        center: [0.0; 3],
        axis: [0.0, 1.0, 0.0],
        radius: 0.1,
        half_height: 0.2,
    };
    let pi = std::f64::consts::PI;
    let expected = pi * 0.01 * 0.4 + 4.0 / 3.0 * pi * 0.001;
    assert!((capsule.volume() - expected).abs() < 1e-12);
}
