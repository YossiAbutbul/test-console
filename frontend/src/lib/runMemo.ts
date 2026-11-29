/**
 * Which backend run a page's saved results came from, kept across a reload.
 *
 * A run belongs to the backend and goes on with the browser closed. The page
 * keeps the rows it had seen in its snapshot, so on reopening it showed, say,
 * 9 of 40 rows as if that were the whole run, and Export or Add to report
 * would record it so. Remembering the run's start time lets the page tell
 * "these rows are from the run that has since finished" (fetch the rest)
 * from "these rows are from an older run" (leave them).
 *
 * Plain localStorage, guarded: losing this only means no catch-up.
 */
const key = (uid: string) => `run-start:${uid}`

export function rememberRunStart(uid: string, startedAt: number | null): void {
  try {
    if (startedAt == null) localStorage.removeItem(key(uid))
    else localStorage.setItem(key(uid), String(startedAt))
  } catch { /* storage unavailable: no catch-up after a reload */ }
}

export function recalledRunStart(uid: string): number | null {
  try {
    const v = localStorage.getItem(key(uid))
    return v == null ? null : Number(v)
  } catch {
    return null
  }
}

/** The backend's `started_at` is epoch seconds; the ETA clock wants ms. */
export const startedAtMs = (s: number | null | undefined) => (s == null ? null : s * 1000)
