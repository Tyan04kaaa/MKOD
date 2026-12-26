//! Switch catalogue ID, nominal stroke (µm), and magnetic coefficient.
//! SU66 data takes priority over shared SparkLink entries. See PROTOCOL.md.
//! The selector is not a writable sensor ID. Firmware keeps its own ID.
const CURVES: &[(u16, u16, u16)] = &[
    (12464, 3400, 20100), // Everglide / Wukong HE
    (14544, 3400, 17664), // Everglide / White Wukong HE
    (12608, 3500, 18600), // Everglide / Skyline
    (13472, 3500, 17536), // Everglide / Skyline V3
    (13264, 3400, 17536), // Everglide / Siren
    (14608, 3200, 18432), // Everglide / Yaoguang HE
    (19504, 3600, 19456), // Everglide / Cullinan
    (4112, 3500, 22800),  // Gateron / Magnetic Jade
    (4128, 3500, 20000),  // Gateron / Magnetic Jade Pro
    (4144, 3500, 19000),  // Gateron / Magnetic Jade Gaming
    (4160, 3500, 19600),  // Gateron / Magnetic Jade Air
    (4224, 3500, 19500),  // Gateron / Magnetic Jade Max
    (4240, 3500, 20480),  // Gateron / Magnetic Jade POM
    (4368, 3500, 22000),  // Gateron / Magnetic Jade Sakura
    (4192, 3500, 21300),  // Gateron / Magnetic Green Dragon
    (4272, 3500, 20300),  // Gateron / Magnetic Purple Dragon
    (4256, 3200, 26800),  // Gateron / Magnetic Spark
    (8208, 3500, 20500),  // TTC / King (KOM)
    (8224, 3400, 20100),  // TTC / RGB King
    (8240, 3400, 21400),  // TTC / POM King
    (8288, 3400, 20500),  // TTC / Honey King
    (8304, 3400, 21000),  // TTC / RGB Purple Heart
    (8336, 3400, 21000),  // TTC / Helios
    (8352, 3500, 20900),  // TTC / Uranus
    (8368, 3400, 20100),  // TTC / Uranus Esports
    (8416, 3400, 21000),  // TTC / Commander King Pro
    (8432, 3400, 20000),  // TTC / HiFi Snow
    (8448, 3400, 19100),  // TTC / Dragon Lord
    (12336, 3500, 22000), // Wuque Studio / Babao α
    (12352, 3500, 20200), // Wuque Studio / Babao L
    (14240, 3500, 21888), // Wuque Studio / WS Flux Pink Lotus
    (14256, 3500, 21888), // Wuque Studio / WS Flux Ocean Whisper
    (14672, 3500, 24576), // Wuque Studio / WS Flux Diamond Cullinan
    (14656, 3500, 24576), // Wuque Studio / WS Flux Diamond Heart of the Ocean
    (12656, 3500, 21000), // Kailh / Magnetic God
    (12368, 3400, 20500), // AULA / Ice Emperor
    (12512, 3400, 21600), // AULA / Pink Emperor
    (12560, 3400, 20000), // AULA / Xingyi
    (12736, 3500, 19900), // Outemu / Chixiao
    (18560, 3550, 20224), // HUANO / Starry Pupil
    (13088, 3500, 17300), // Unionwell / Polar Pro+
    (13104, 3500, 18500), // Unionwell / Polar Pro
    (13120, 3500, 19000), // Unionwell / Polar RGB
    (13665, 3200, 25728), // Unionwell / Polar Ice Shine
];

pub(super) fn coefficient(id: u16, range: u16, old: u16) -> Option<u16> {
    if id == 0 {
        return matches!(
            range,
            3200 | 3300 | 3400 | 3450 | 3500 | 3550 | 3600 | 3850 | 4000
        )
        .then_some(old);
    }
    CURVES
        .iter()
        .find(|&&(n, r, _)| n == id && range == r)
        .map(|&(_, _, c)| c)
}
pub(super) fn identify(range: u16, coefficient: u16, current: u16) -> Option<u16> {
    let mut options = CURVES
        .iter()
        .filter(|&&(_, r, c)| r == range && c == coefficient);
    let first = options.next()?.0;
    if options.next().is_none() {
        Some(first)
    } else {
        CURVES
            .contains(&(current, range, coefficient))
            .then_some(current)
    }
}
