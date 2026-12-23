/**
 * Publishers write their punctuation as the numeric references 128 to 159,
 * which name Windows-1252 positions rather than Unicode code points. An HTML
 * parser maps them to the characters meant; a strict XML parser reads them as
 * the C1 control block, which is invisible. htmlparser2 decodes XML strictly,
 * so a title keeps a control character where its apostrophe belongs unless the
 * mapping is applied afterwards.
 *
 * Only decoded text carries these characters, so this leaves a literal
 * "&#146;" inside CDATA, which a feed reports verbatim, untouched.
 */
const WINDOWS_1252 = [
  "\u20ac", // 128
  "\u0081",
  "\u201a",
  "\u0192",
  "\u201e",
  "\u2026",
  "\u2020",
  "\u2021",
  "\u02c6",
  "\u2030",
  "\u0160",
  "\u2039",
  "\u0152",
  "\u008d",
  "\u017d",
  "\u008f",
  "\u0090",
  "\u2018",
  "\u2019",
  "\u201c",
  "\u201d",
  "\u2022",
  "\u2013",
  "\u2014",
  "\u02dc",
  "\u2122",
  "\u0161",
  "\u203a",
  "\u0153",
  "\u009d",
  "\u017e",
  "\u0178", // 159
];

/**
 * Reads the characters a publisher meant out of text an XML parser decoded:
 * every C1 control character becomes the Windows-1252 character at its
 * position. The five positions Windows-1252 leaves undefined are unchanged.
 */
export const restoreWindows1252 = (value: string) =>
  value.replace(
    /[\u0080-\u009f]/g,
    (character) => WINDOWS_1252[character.charCodeAt(0) - 0x80],
  );
