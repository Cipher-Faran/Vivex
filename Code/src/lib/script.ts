// Script guard for the examiner text.
// The examiner must answer in English or Roman Urdu only. A model sometimes
// slips into Hindi (Devanagari) or Urdu script in the visible text. This file
// turns such text back into readable Latin letters so the chat card and the
// fallback voice never show Hindi.

const DEVANAGARI: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'अं': 'an', 'अः': 'ah',
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh',
  'फ़': 'f', 'य़': 'y',
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h',
  '्': '', '़': '', 'ऽ': '',
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  '।': '.', '॥': '.', '₹': 'Rs ',
}

const DEVANAGARI_RUN = /[\u0900-\u097F]+/g
const ARABIC_RUN = /[\u0600-\u06FF][\u0600-\u06FF\s\u200c\u200d]*/g

function transliterateRun(run: string): string {
  let out = ''
  for (const char of run) out += DEVANAGARI[char] ?? ''
  return out
}

// Latin letters only. Devanagari is transliterated; Urdu script is dropped from
// the chat card because it is meant for the voice, never for the display text.
export function toLatin(text: string): string {
  if (!text) return text
  return text
    .replace(DEVANAGARI_RUN, (run) => ` ${transliterateRun(run)} `)
    .replace(ARABIC_RUN, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,;:!?])/g, '$1')
    .trim()
}

// True when the string carries no Hindi letters, so it is safe to show as is.
export function isLatinText(text: string): boolean {
  return !/[\u0900-\u097F]/.test(text)
}
