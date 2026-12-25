// Turns the files the person chose into meetings. Nothing here touches the network or storage.
import { parseExport, whyNotExport } from './export-parser.js'

export const LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  totalBytes: 300 * 1024 * 1024,
  files: 5000
}

/** `{ text }`, or `{ reason }` when the bytes cannot be read as text. */
export function decodeBytes(bytes) {
  if (bytes.length === 0) return { reason: 'empty' }
  let encoding = 'utf-8'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le'
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be'
  let text
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return { reason: 'encoding' }
  }
  return text.includes('\u0000') ? { reason: 'binary' } : { text }
}

const isMarkdownName = (name) => /\.(md|markdown)$/i.test(name)

// Hidden files inside a chosen folder, such as .DS_Store, are not something the person picked.
const isHiddenInside = (path) => path.split('/').slice(1).some((part) => part.startsWith('.'))

// A moment with its time zone; without one two writings cannot be put in order.
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/

/**
 * Sets `copy` on meetings that another file holds too: 'later' or 'earlier' by the moment Deban
 * Meeting wrote each, or 'unknown' when the files do not say. File names and times are not asked.
 */
export function markCopies(meetings) {
  const groups = new Map()
  for (const meeting of meetings) {
    if (!meeting.debanId) continue
    if (!groups.has(meeting.debanId)) groups.set(meeting.debanId, [])
    groups.get(meeting.debanId).push(meeting)
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const times = group.map(({ savedAt }) => (ZONED.test(savedAt) ? Date.parse(savedAt) : NaN))
    // NaN as soon as one of them does not say.
    const latest = times.reduce((most, time) => Math.max(most, time), -Infinity)
    const ordered = times.some((time) => time < latest)
    group.forEach((meeting, at) => {
      meeting.copy = !ordered || Number.isNaN(latest) ? 'unknown' : times[at] === latest ? 'later' : 'earlier'
    })
  }
}

/**
 * Reads `entries` (`{ file, path }`) into meetings, newest first.
 * `others` names each file not recognised as an export, `unreadable` each file that could not be read.
 * Returns null when `isStale()` says a newer choice replaced this one.
 */
export async function readChosen(entries, { onProgress, isStale, limits = LIMITS } = {}) {
  const shown = entries.filter((entry) => !isHiddenInside(entry.path))
  const visible = shown.filter((entry) => !entry.folder)
  const markdown = visible
    .filter((entry) => isMarkdownName(entry.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  const result = {
    meetings: [],
    others: visible
      .filter((entry) => !isMarkdownName(entry.path))
      .map(({ path }) => ({ path, reason: 'notMarkdown' })),
    unreadable: shown.filter((entry) => entry.folder).map(({ path }) => ({ path, reason: 'folder' })),
    overCount: Math.max(0, markdown.length - limits.files)
  }
  const wanted = markdown.slice(0, limits.files)
  const seen = new Map()
  let total = 0
  for (let i = 0; i < wanted.length; i++) {
    if (i % 20 === 0) {
      onProgress?.(i, wanted.length)
      // Lets the panel paint and answer clicks while hundreds of files are read.
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (isStale?.()) return null
    }
    const { file, path } = wanted[i]
    const refuse = (reason) => result.unreadable.push({ path, reason })
    if (!file) {
      refuse('read')
      continue
    }
    if (file.size > limits.fileBytes) {
      refuse('tooLarge')
      continue
    }
    if (total + file.size > limits.totalBytes) {
      refuse('overTotal')
      continue
    }
    let bytes
    try {
      bytes = new Uint8Array(await file.arrayBuffer())
    } catch {
      refuse('read')
      continue
    }
    total += bytes.length
    const decoded = decodeBytes(bytes)
    if (decoded.reason) {
      refuse(decoded.reason)
      continue
    }
    const meeting = parseExport(decoded.text)
    if (!meeting) {
      result.others.push({ path, reason: whyNotExport(decoded.text) })
      continue
    }
    const key = `${path}|${file.size}|${file.lastModified ?? 0}`
    const copies = seen.get(key) ?? 0
    seen.set(key, copies + 1)
    meeting.id = copies ? `${key}|${copies}` : key
    meeting.fileName = path.split('/').pop()
    meeting.path = path
    result.meetings.push(meeting)
  }
  if (isStale?.()) return null
  markCopies(result.meetings)
  result.others.sort((a, b) => a.path.localeCompare(b.path))
  // Newest first; a date that cannot be read says nothing about age, so those come last.
  result.meetings.sort(
    (a, b) => b.dateOk - a.dateOk || (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title))
  )
  return result
}
