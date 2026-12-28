// Interface texts. English is the source; Chinese and Japanese follow Orca's language.

import { RECORD_STRINGS } from './i18n-record.js'

const number = (n) => n.toLocaleString('en-US')
const chineseList = (names) => (names.length > 1 ? `${names.slice(0, -1).join('、')}和${names.at(-1)}` : names[0])
// Japanese leaves a space around a word in Latin letters.
const japaneseList = (names) => names.join('、').replace(/^[A-Z]/, ' $&').replace(/[A-Z]$/, '$& ')
const andList = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])

const en = {
  backToList: '‹ Back to the list',
}

const zh = {
  backToList: '‹ 返回列表',
}

const ja = {
  backToList: '‹ 一覧に戻る',
}

import { APP, spaced } from './app-name.js'
import { HANT } from './i18n-hant.js'

export const STRINGS = {
  en: { ...en, ...RECORD_STRINGS.en },
  zh: { ...zh, ...RECORD_STRINGS.zh },
  ja: { ...ja, ...RECORD_STRINGS.ja }
}
// What Traditional Chinese lacks is said in Simplified, not in English.
STRINGS['zh-Hant'] = { ...STRINGS.zh, ...HANT }

/**
 * Orca's interface language to one of ours. Orca gives a panel `zh-Hant` for Traditional Chinese,
 * also where it follows the system; a language pack may name a region instead. The script, where
 * one is named, says more than the region.
 */
export function pickLanguage(locale) {
  const tag = String(locale || 'en').toLowerCase().replace(/_/g, '-')
  if (tag === 'ja' || tag.startsWith('ja-')) return 'ja'
  if (tag !== 'zh' && !tag.startsWith('zh-')) return 'en'
  if (/-hans\b/.test(tag)) return 'zh'
  return /-(hant|tw|hk|mo)\b/.test(tag) ? 'zh-Hant' : 'zh'
}

export function translator(language) {
  const table = STRINGS[language] ?? STRINGS.en
  return (key, ...args) => {
    const value = table[key] ?? STRINGS.en[key] ?? key
    const said = (given) => (typeof value === 'function' ? value(...given) : value)
    if (language === 'en' || !Object.hasOwn(STRINGS, language)) return said(args)
    // What is put in (words quoted from a transcript, names) is held aside: only our words change.
    const held = []
    const marks = args.map((arg) => (typeof arg === 'string' && arg ? `\u0000${held.push(arg) - 1}\u0000` : arg))
    return spaced(said(marks)).replace(/\u0000(\d+)\u0000/g, (_, at) => held[at])
  }
}
