// Controls, and everything Unicode says is not to be seen but for what joins letters and emoji
// (U+200C, U+200D, U+FE0F) and the one variant mark right after a Chinese character, which Japanese
// names need. Line ends are not among them.
export const INVISIBLE = /(?![\u200C\u200D\uFE0F]|(?<=\p{Script=Han})[\u{E0100}-\u{E01EF}])[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\p{Default_Ignorable_Code_Point}]/gu

/** Removes characters that are invisible, reorder text on screen or drive a terminal. */
export function cleanText(text) {
  return String(text ?? '')
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(INVISIBLE, '')
}

/** As one line. */
export const oneLine = (text) => cleanText(text).replace(/\n+/g, ' ')
