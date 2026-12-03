// Shared reader for a company's stored GEO (AI-engine) ranking, used by the web
// report (and mirroring how the app GEO page reads the SAME structure).
//
// Two deliberate design points (both fix empty-GEO bugs honestly):
//  1. Drive the question list from the KEYS of geo_ranking.queryResults — the
//     questions that were ACTUALLY measured — never from geo_ranking.queries
//     (which can drift/mismatch; the old exact-string lookup dropped everything).
//  2. If queryResults is empty/absent but the primary `engines` is populated,
//     return EXACTLY ONE question (the primary). We do NOT copy the primary
//     engines across 3 rows like a naive page-fallback would — that implies 3
//     measurements when only one exists.
//
// Per engine: ranked = `eng.appeared && eng.position != null`. Position is checked
// with `!= null` (NOT a strict-number cast) — engine positions come from parsed
// LLM JSON and may be a numeric string ("2"); the page accepts those, so we do too.

import { type ClientIdentity, reconcileOwnPosition, isOwnGeoResult } from '@/lib/geo/identity'
import { stripLinksFromName } from '@/lib/geo/dataforseo-llm'

export interface GeoEngineCell {
  id: 'chatgpt' | 'gemini' | 'claude' | 'grok'
  name: string
  position: number | string | null
  appeared: boolean
  /** The engine's full ranked list (~10), as stored — `own` marks the client's row. */
  results: GeoResultRow[]
}
export interface GeoResultRow { position: number | string | null; name: string; url: string; own: boolean }
export interface GeoQuestion {
  question: string
  engines: GeoEngineCell[]
  hasEngineData: boolean // the stored data actually had ≥1 engine object for this question
}

// GEO engines: ChatGPT / Gemini / Claude (via DataForSEO LLM Responses).
// Grok was dropped; rows stored BEFORE the switch (grok, no claude) still show
// their Grok column until the next scan, so old data never renders blank.
function engineTabs(eng: any): Array<{ id: GeoEngineCell['id']; name: string }> {
  const third = !eng?.claude && eng?.grok ? { id: 'grok' as const, name: 'Grok' } : { id: 'claude' as const, name: 'Claude' }
  return [{ id: 'chatgpt', name: 'ChatGPT' }, { id: 'gemini', name: 'Gemini' }, third]
}

// Read one engine cell. RECONCILES the stored appeared/position flag against the
// engine's own results list: own-detection can miss at WRITE time (a badge said
// "לא מופיע" while the list highlighted the client at #5). If identity is given
// and the client is detectable in `results`, we trust that over a false flag —
// so existing wrong data self-heals in the report without a rescan.
function cell(id: GeoEngineCell['id'], name: string, e: any, identity?: ClientIdentity | null): GeoEngineCell {
  const { appeared, position } = reconcileOwnPosition(e, identity)
  const raw: any[] = Array.isArray(e?.results) ? e.results : []
  const results: GeoResultRow[] = raw
    .filter((r) => r && (r.name || r.title || r.url))
    .slice(0, 10)
    .map((r, i) => ({
      position: r.position ?? i + 1,
      name: stripLinksFromName(String(r.name || r.title || r.url)),
      url: typeof r.url === 'string' ? r.url : '',
      own: !!r.isOwn || (!!identity && isOwnGeoResult(r, identity)) || (appeared && position != null && String(r.position) === String(position) && !identity),
    }))
  return { id, name, position, appeared, results }
}

/**
 * Up to `max` GEO questions, each with the client's position per engine.
 * Reads the authoritative per-question map (queryResults keyed by question, in
 * `queries` order), falling back to the primary `engines`+`query`, then the
 * legacy single-question shape (userPosition/userMentioned). Pure read, no
 * network. Pass `identity` to enable read-time own-result reconciliation.
 */
export function readGeoQuestions(geoRanking: any, max = 3, identity?: ClientIdentity | null): GeoQuestion[] {
  if (!geoRanking || typeof geoRanking !== 'object') return []

  const queries: string[] = Array.isArray(geoRanking.queries)
    ? geoRanking.queries.filter((q: any) => typeof q === 'string' && q.trim())
    : []
  const qr = geoRanking.queryResults && typeof geoRanking.queryResults === 'object'
    ? (geoRanking.queryResults as Record<string, any>) : null

  // Build [question, enginesObject] pairs.
  let entries: Array<{ question: string; engines: any }> = []
  if (qr && Object.keys(qr).length) {
    // Drive the list from what was ACTUALLY measured — the queryResults KEYS —
    // not from `queries` (which can drift / mismatch and dropped everything).
    // Preserve the configured `queries` order for keys that exist, then append
    // any measured keys not listed in `queries`.
    const qrKeys = Object.keys(qr)
    const ordered = queries.length
      ? [...queries.filter((q) => q in qr), ...qrKeys.filter((k) => !queries.includes(k))]
      : qrKeys
    entries = ordered.slice(0, max).map((q) => ({ question: q, engines: qr[q] }))
  } else if (geoRanking.engines && (geoRanking.query || queries.length)) {
    // No per-question map, but the primary engines ARE populated → return EXACTLY
    // ONE honest question (the primary). Never duplicate it across 3 rows — that
    // would imply 3 measurements when only one exists.
    entries = [{ question: geoRanking.query || queries[0] || '', engines: geoRanking.engines }]
  } else if (geoRanking.query) {
    // Legacy single-question shape: position lived on userPosition/userMentioned.
    entries = [{ question: geoRanking.query, engines: { chatgpt: { appeared: geoRanking.userMentioned, position: geoRanking.userPosition } } }]
  }

  return entries.map(({ question, engines }) => {
    const eng = engines && typeof engines === 'object' ? engines : {}
    const hasEngineData = !!(eng.chatgpt || eng.gemini || eng.claude || eng.grok)
    return {
      question: String(question),
      engines: engineTabs(eng).map((t) => cell(t.id, t.name, eng[t.id], identity)),
      hasEngineData,
    }
  })
}
