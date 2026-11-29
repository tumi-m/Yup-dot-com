/**
 * The colour palette: ten hues, each with a 50 to 900 scale. tailwind.config.ts
 * turns these into utilities (bg-indigo-600, text-sage-700, ...) and
 * app/globals.css sets the semantic tokens (--primary, --background, ...) from
 * the same values.
 *
 * Roles: paper is the canvas, stone the surfaces and edges, slate the muted
 * text, graphite the ink, indigo the primary, sky info, coral the accent,
 * amber warning, sage success and crimson danger.
 */
function scale(hexes: string): Record<number, string> {
  const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900];
  return Object.fromEntries(hexes.split(" ").map((hex, i) => [steps[i], `#${hex}`]));
}

export const PALETTE = {
  paper: scale("F3F1EC EDEBE6 D9D7D2 BFBDB9 A3A19D 888681 6D6C67 54524E 3C3A36 252420"),
  stone: scale("FBF6ED EFEBE2 DAD6CD C1BDB5 A5A199 89867E 6F6B63 56524B 3D3A33 27241D"),
  slate: scale("F3F7FE E7EBF3 D3D8E0 B9BEC6 9DA2A9 82868E 6B6F76 4F5359 373B41 21242A"),
  graphite: scale("F8F7F4 ECEBE8 D9D7D4 BFBDBB A3A19F 878683 6D6C69 535250 3B3A38 1F1E1C"),
  indigo: scale("F4F7FF E4EBFE C9D6FE A5BBFF 7E9AFF 5B78FA 3A4FD1 3245AC 202E84 10175F"),
  sky: scale("F0F8FE DBEEFE B5DDFF 8EC4F1 6BA8D9 4C93C9 3071A1 1E5780 0A3E60 01263F"),
  coral: scale("FFF4F1 FFE4DE FEC9BD FFA28C EC7E65 E2664B B1432C 8D2E1A 6A1A08 470A01"),
  amber: scale("FFF5E8 FFE7C7 FCD090 E5B46C E0A23A B27901 906102 6F4A03 503400 332001"),
  sage: scale("EBFDE8 DEF2DB CADFC6 AEC5AB 90AA8D 6E8A6A 587457 445941 2E402C 1A2818"),
  crimson: scale("FEF4F3 FFE4E1 FFC8C3 FFA099 F17771 D95450 C23B3B 912727 601216 4A0107"),
} as const;

/**
 * Tailwind's other hue names, pointed at the nearest palette hue, so every
 * colour utility already in the product lands on the palette.
 */
export const HUE_ALIASES = {
  gray: "slate",
  zinc: "slate",
  neutral: "graphite",
  violet: "indigo",
  purple: "indigo",
  blue: "sky",
  cyan: "sky",
  fuchsia: "coral",
  pink: "coral",
  orange: "coral",
  yellow: "amber",
  emerald: "sage",
  green: "sage",
  teal: "sage",
  lime: "sage",
  rose: "crimson",
  red: "crimson",
} as const satisfies Record<string, keyof typeof PALETTE>;

/** Every colour scale Tailwind should know: the palette plus the aliases. */
export function tailwindColors(): Record<string, Record<number, string>> {
  const out: Record<string, Record<number, string>> = { ...PALETTE };
  for (const [name, hue] of Object.entries(HUE_ALIASES)) out[name] = PALETTE[hue];
  return out;
}
