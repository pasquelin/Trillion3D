use super::*;

/// The settings of a fit whose radius reaches the share `share` of the vertices, the others the
/// defaults.
fn reaching(share: f64) -> RagdollSettings {
    RagdollSettings {
        radius_percentile: share,
        ..RagdollSettings::default()
    }
}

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
        &reaching(0.9),
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert_eq!(capsule.axis, tilted);
    // Along the bone itself it holds the vertices: its radius theirs, its cylinder their length,
    // as a capsule holds a tube's rim only so.
    let capsule = fit(
        &points,
        Lead::Bone(Some([1.0, 0.0, 0.0])),
        &reaching(0.9),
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
        &reaching(0.9),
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
        &reaching(0.9),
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
        &reaching(0.9),
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!(capsule.radius < 0.06, "{capsule:?}");
    // The farthest vertex would have made it ten times wider.
    let widest = fit(
        &points,
        Lead::Bone(Some([1.0, 0.0, 0.0])),
        &reaching(1.0),
        &mut Scratch::default(),
    )
    .expect("a capsule");
    assert!(widest.radius > 0.5, "{widest:?}");
    assert_eq!(
        fit(
            &[],
            Lead::Bone(None),
            &reaching(0.9),
            &mut Scratch::default()
        )
        .map(|c| c.radius),
        None
    );
}

#[test]
fn an_arm_with_a_pad_on_one_side_holds_its_skin() {
    // A forearm 4 cm round along its bone, a pad on one side 6 cm out, a twelfth of its vertices:
    // the capsule's axis through the middle of the section, not the mean the pad draws, and its
    // radius the skin's but a stray vertex in a hundred, so lying on its pad it sinks none of it.
    let mut points = cylinder(0.04, (0.0, 0.3), 24);
    points.extend((0..=34).map(|i| [0.3 * i as f64 / 34.0, 0.0, 0.06]));
    let s = RagdollSettings::default();
    let capsule = fit(
        &points,
        Lead::Fixed([1.0, 0.0, 0.0]),
        &s,
        &mut Scratch::default(),
    );
    let capsule = capsule.expect("a capsule");
    let out = (points.iter())
        .map(|p| (p[1] - capsule.center[1]).hypot(p[2] - capsule.center[2]) - capsule.radius)
        .fold(f64::NEG_INFINITY, f64::max);
    assert!(out <= 0.002, "{out} m of skin outside: {capsule:?}");
    let (pad, far) = (
        capsule.center[2] + capsule.radius,
        capsule.center[2] - capsule.radius,
    );
    assert!(
        pad >= 0.058 && far <= -0.038,
        "{pad} m to {far} m across: {capsule:?}"
    );
}

/// Points filling a box `size` long along `+x` from 0, deep along `y` and wide along `z` about
/// the axis: its floor at `y = −size[1] / 2`.
fn boxed(size: [f64; 3]) -> Vec<[f64; 3]> {
    let mut points = Vec::new();
    for i in 0..=10 {
        for j in 0..=4 {
            for k in 0..=4 {
                let at = [i as f64 / 10.0, j as f64 / 4.0 - 0.5, k as f64 / 4.0 - 0.5];
                points.push(std::array::from_fn(|e| at[e] * size[e]));
            }
        }
    }
    points
}

#[test]
fn a_foots_capsule_rests_on_its_sole() {
    // A flat foot 0.25 m long, 0.06 deep and 0.12 wide: its round section, as wide as the foot,
    // hangs more than a centimetre below the sole; a capsule held above it stops 2 cm short. Each
    // rests on the sole grounded, its size and axis kept.
    let s = RagdollSettings::default();
    let lowest = |c: &Capsule| c.center[1] - c.radius - c.half_height * c.axis[1].abs();
    let (points, floor) = (boxed([0.25, 0.06, 0.12]), -0.03);
    let mut scratch = Scratch::default();
    let fitted = fit(&points, Lead::Bone(None), &s, &mut scratch).expect("a capsule");
    assert!(lowest(&fitted) < floor - 0.01, "it hangs: {fitted:?}");
    let above = Capsule {
        center: [0.125, 0.02, 0.0],
        axis: [1.0, 0.0, 0.0],
        radius: 0.03,
        half_height: 0.1,
    };
    for capsule in [fitted, above] {
        let rested = grounded(capsule, (&points, [0.0, -1.0, 0.0]), &s, &mut scratch);
        assert!(
            (lowest(&rested) - floor).abs() < 1e-9,
            "{rested:?} on {floor}"
        );
        let kept = (rested.radius, rested.half_height, rested.axis);
        assert_eq!(kept, (capsule.radius, capsule.half_height, capsule.axis));
    }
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
