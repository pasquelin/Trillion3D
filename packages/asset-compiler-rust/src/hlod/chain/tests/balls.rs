//! Which balls the cook accepts in a cell's culling hierarchy: the union of balls is not exact.
use super::*;
use trillion3d_page_codec::culling::CullingPart;

/// The refusal of the hierarchy the cook builds over parts of the balls `balls`, each one cluster.
fn balls_refused(balls: &[[f64; 4]]) -> Result<()> {
    let parts: Vec<CullingPart> = (balls.iter().enumerate())
        .map(|(first, &sphere)| CullingPart {
            min: [0, 1, 2].map(|k| sphere[k] - 0.2),
            max: [0, 1, 2].map(|k| sphere[k] + 0.2),
            level: 0,
            sphere,
            min_error: 0.0,
            parent_error: 0.5,
            first,
            count: 1,
        })
        .collect();
    let clusters: Vec<refusals::Bounded> = (parts.iter())
        .map(|part| refusals::Bounded {
            min: part.min,
            max: part.max,
            sphere: part.sphere,
            min_error: part.min_error,
            parent_error: part.parent_error,
        })
        .collect();
    let nodes = trillion3d_page_codec::culling::build_culling_bvh(&parts);
    refusals::check_nodes(0, &nodes, &clusters)
}

/// Behaviour: a hierarchy far from the origin, whose balls are off by the rounding of their
/// distance, is written.
#[test]
fn a_cell_far_from_the_origin_is_no_fault() {
    let ball = |at: usize| {
        let z = -8e4 - 0.11 * (at % 17) as f64;
        [1e5 + 0.37 * at as f64, 12.3, z, 0.31]
    };
    let balls: Vec<_> = (0..300).map(ball).collect();
    balls_refused(&balls).expect("bounded to its rounding");
}

/// Four balls a union keeps one after the other, the first passed by more than one union's slack.
const SLIPPED: [[f64; 4]; 4] = [
    [-5.3866e-05, 4.2513e-05, -1.5119e-05, 0.050000639],
    [-2.1835e-05, -2.7022e-05, -4.4937e-05, 0.050000728],
    [2.9214e-05, 5.6348e-05, -3.7823e-05, 0.05],
    [-3.2762e-05, -1.7222e-05, 4.8088e-05, 0.05000074],
];

/// Behaviour: balls so near that their union keeps the larger one, the others up to a tenth of a
/// millimetre past it, are written, wherever they stand.
#[test]
fn balls_all_but_the_same_are_no_fault() {
    for x in [0.0, 1.0, 5.0, 20.0] {
        for radius in [0.05, 0.3] {
            for apart in [1e-5, 5e-5, 9e-5] {
                let pair = [[x, 0.0, 0.0, radius], [x + apart, 0.0, 0.0, radius]];
                balls_refused(&pair).unwrap_or_else(|e| panic!("{pair:?}: {}", e.message));
            }
        }
    }
    balls_refused(&SLIPPED).expect("a slip a union");
}
