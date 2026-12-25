/** Colour looks named by templates ("grade" effect, `look` parameter), as shader parameters. */
export interface Look {
  exposure: number; contrast: number; saturation: number; temperature: number; tint: number; fade: number;
  /** split toning: colour added to shadows and highlights, and how much */
  shadow: [number, number, number]; highlight: [number, number, number]; split: number;
}
const L = (o: Partial<Look>): Look => ({ exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, fade: 0, shadow: [0, 0, 0], highlight: [0, 0, 0], split: 0, ...o });

export const LOOKS: Record<string, Look> = {
  natural: L({}),
  tealOrange: L({ contrast: 0.16, saturation: 0.12, temperature: 0.08, shadow: [-0.02, 0.07, 0.1], highlight: [0.1, 0.045, -0.04], split: 0.75 }),
  warmFilm: L({ exposure: 0.06, contrast: -0.08, saturation: -0.12, temperature: 0.35, fade: 0.32, shadow: [0.05, 0.02, 0], highlight: [0.06, 0.035, 0], split: 0.5 }),
  vivid: L({ contrast: 0.12, saturation: 0.45, temperature: 0.04 }),
  crisp: L({ exposure: 0.03, contrast: 0.22, saturation: 0.12 }),
  moody: L({ exposure: -0.15, contrast: 0.25, saturation: -0.3, temperature: -0.15, shadow: [0, 0.02, 0.08], split: 0.6 }),
  pastel: L({ exposure: 0.1, contrast: -0.2, saturation: -0.25, tint: 0.1, fade: 0.35 }),
  mono: L({ contrast: 0.22, saturation: -1 }),
};
