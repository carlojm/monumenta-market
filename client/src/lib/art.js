// The 20 gold-dithered screenshots (12/28; originals in art-src/, made with
// the lossy WebP script in claude.md): 480px for the lander, 96px for the
// header's little one (12/29, 2x its size on screen).
const file = (i, size) => `/art/art-${String(i + 1).padStart(2, '0')}-${size}.webp`;
export const ART = Array.from({ length: 20 }, (_, i) => file(i, 480));
export const SMALL_ART = Array.from({ length: 20 }, (_, i) => file(i, 96));
