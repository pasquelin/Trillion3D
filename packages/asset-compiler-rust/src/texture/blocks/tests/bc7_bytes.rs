//! The BC7 search rewritten for speed (`block_compression`, `encode/bc7_search.rs`) keeps the bytes
//! of the encoder as published: the digest below is that encoder's, over the same blocks.
use super::{encoded, BlockFormat};
use block_compression::{encode::compress_rgba8, BC7Settings, CompressionVariant};

/// Blocks from a fixed stream, opaque and not, of noise, of two values, and of a narrow range.
fn blocks() -> Vec<[u8; 64]> {
    let mut seed = 0x2545_f491u32;
    let mut next = move || {
        seed = seed.wrapping_mul(196_314_165).wrapping_add(907_633_515);
        (seed >> 16) as u8
    };
    (0..6000)
        .map(|rank: usize| {
            let (low, high, fade) = (next(), next(), rank % 2 == 1);
            let mut block = [0u8; 64];
            for (at, byte) in block.iter_mut().enumerate() {
                let value = next();
                *byte = match rank / 2 % 3 {
                    0 => value,
                    1 if value & 1 == 0 => low,
                    1 => high,
                    _ => low.wrapping_add(value % 9),
                };
                if at % 4 == 3 && !fade {
                    *byte = 255;
                }
            }
            block
        })
        .collect()
}

#[test]
fn the_search_writes_the_bytes_of_the_published_encoder() {
    let mut bytes = Vec::new();
    for block in blocks() {
        bytes.extend(encoded(&block, 4, 4, BlockFormat::Bc7));
    }
    assert_eq!(
        crate::hash(&bytes),
        "755f7f9f259b9f7e76cfbbc2a87361a4d1de3624936a190a1a1753f876f1b28a"
    );
}

/// Every preset's digest over one block in seven of the stream, as the published encoder writes it:
/// the presets search what the compiler's own settings leave out, mode 2 and no refinement rounds
/// among them.
#[test]
fn every_preset_writes_the_bytes_of_the_published_encoder() {
    let blocks: Vec<_> = blocks().into_iter().step_by(7).collect();
    let digest = |settings: BC7Settings| {
        let mut bytes = Vec::new();
        for block in &blocks {
            let mut out = [0u8; 16];
            compress_rgba8(CompressionVariant::BC7(settings), block, &mut out, 4, 4, 16);
            bytes.extend(out);
        }
        crate::hash(&bytes)
    };
    let presets = [
        (
            BC7Settings::opaque_ultra_fast(),
            "96534c4235e73aa6fd7cfde45ec663116591f5498baf3edbbc1783dae64592ee",
        ),
        (
            BC7Settings::opaque_very_fast(),
            "df1f9c28835afa65f064ff6917216bde289775e9030d1a3eb6dc0ff96d449061",
        ),
        (
            BC7Settings::opaque_fast(),
            "579e5ebee9cab6048537b93bac723438a82830cd1e2f074a7c4759e399c09a1a",
        ),
        (
            BC7Settings::opaque_basic(),
            "0bad6cfdb2becd29ac51f264e84bc7e6c764ec6c9e386c183a24effd0bb76d82",
        ),
        (
            BC7Settings::opaque_slow(),
            "1f103aea306d195b237c58b1c75f1b74a347ad147951011eca3cfb6c8ca724b2",
        ),
        (
            BC7Settings::alpha_ultrafast(),
            "15d85f2b3d3346109eb8ee33e5a5644dba0f64f52dcc104052739c484542ce67",
        ),
        (
            BC7Settings::alpha_very_fast(),
            "9eaf42074b42b28b80d75a4f45ec35b89d0b08166f1f4bdc7ca3d930d7b304cd",
        ),
        (
            BC7Settings::alpha_fast(),
            "c9c4ef913ee1bdebe57f2835c39f1a0c92971ced1858712e0683edc667385794",
        ),
        (
            BC7Settings::alpha_basic(),
            "0bbe465a20cbce31bbd92335116e325f1ec933fe84318ca5adb2fe8b21b5911e",
        ),
        (
            BC7Settings::alpha_slow(),
            "fa0aa66bc50f598c582f385cf8a20c4b74ef6aeb9fa83b60c55fa73877ade0d2",
        ),
    ];
    for (settings, published) in presets {
        assert_eq!(digest(settings), published);
    }
}
