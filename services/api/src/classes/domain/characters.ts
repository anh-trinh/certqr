// Text shown on a printed certificate must not break the line or reorder the
// text around it. Joiners stay: emoji and some scripts need them.
export const REORDERS_OR_BREAKS = /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

// Characters, not UTF-16 units, as the API draft counts them.
export const lengthOf = (text: string): number => [...text].length;
