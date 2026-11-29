// Spoken transcripts are shown as plain sentences: letters, digits, periods, commas,
// question and exclamation marks. Apostrophes survive only inside words (it's, don't).
const APOSTROPHE = "";

export function cleanSpeech(text: string): string {
  return text
    // Stage directions and sound effects are never spoken: *sighs*, [lip smack]
    .replace(/\*[^*]*\*|\[[^\]]*\]/g, " ")
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/(\p{L})'(?=\p{L})/gu, `$1${APOSTROPHE}`)
    .replace(/\.{2,}|…/g, ",")
    .replace(/\s+[-–—]+\s+|[–—]+/g, ", ")
    .replace(/[:;]/g, ",")
    .replace(/([\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, "$1 ")
    .replace(new RegExp(`[^\\p{L}\\p{N}\\s.,!?${APOSTROPHE}]`, "gu"), " ")
    .replaceAll(APOSTROPHE, "'")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/,(?:\s*,)+/g, ",")
    .replace(/,\s*([.!?])/g, "$1")
    .replace(/([.!?])\s*,/g, "$1")
    .replace(/([.,!?])(?=\p{L})/gu, "$1 ")
    .replace(/^[\s.,]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
