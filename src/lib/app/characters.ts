/**
 * The characters that can help in the app. A new one needs four things: a model and a picture of it in public/characters
 * (see scripts/characters), an entry here, and its movements in src/components/phone/helper/moves.ts.
 */

export const WHO = ['dolphin', 'baby', 'butterfly'] as const;
export type Who = (typeof WHO)[number];

interface Character {
  /** What it is called until Ilse gives it another name. */
  name: string;
  /** What it is, and the few words under its picture. */
  kind: string; about: string; hello: string; trick: string;
  /** The part of the world the picture shows, where the floor is, how wide its shadow is, and which way it faces. */
  view: { middle: number; tall: number; wide: number; ground: number; shade: number; turned: number };
}
export const CHARACTERS: Record<Who, Character> = {
  dolphin: { name: 'Bluebell', kind: 'The dolphin', about: 'Cheerful, and fond of somersaults.', hello: 'Press me, I like that.', trick: 'Do a somersault', view: { middle: 0.12, tall: 3.0, wide: 2.05, ground: -1.27, shade: 0.72, turned: 0.42 } },
  baby: { name: 'Pip', kind: 'The baby', about: 'Curious, and never without a brush.', hello: 'I brought my own brush.', trick: 'Paint something', view: { middle: 0.09, tall: 2.65, wide: 1.95, ground: -1.02, shade: 1.0, turned: 0.26 } },
  butterfly: { name: 'Marigold', kind: 'The butterfly', about: 'Gentle, and never in a hurry.', hello: 'I will be quiet while you paint.', trick: 'Fly in a circle', view: { middle: 0.16, tall: 2.95, wide: 2.75, ground: -1.27, shade: 0.62, turned: 0.22 } },
};

/** Changed together with the models, so that no phone keeps an old one. */
const EDITION = 1;
export const modelOf = (who: Who) => `/characters/${who}.glb?v=${EDITION}`;
/** For phones without 3D, and until the model is there. */
export const portraitOf = (who: Who) => `/characters/${who}.webp?v=${EDITION}`;
export const isWho = (value: unknown): value is Who => WHO.includes(value as Who);
