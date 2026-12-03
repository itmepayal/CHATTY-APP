const RTL_STRONG_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const LTR_STRONG_CHAR = /[A-Za-z\u00c0-\u058f\u0900-\u1fff\u2c00-\ud7ff\uf900-\ufaff]/;

/** Resolve the first strong character direction without treating numbers or
 * punctuation as a language direction. Hindi and other Indic scripts are LTR.
 */
export function getTextDirection(value: string): "ltr" | "rtl" {
  for (const character of value) {
    if (RTL_STRONG_CHAR.test(character)) return "rtl";
    if (LTR_STRONG_CHAR.test(character)) return "ltr";
  }
  return "ltr";
}
