// Local board navigation is scoped to a signed-in coordinator. Each tab may
// select its own board, while the recent list is shared by that account.
export type SavedBoard = { token: string; title: string; opened: number }
export const validKey = /^[a-f0-9]{64}$/

export function savedBoards(key: string): SavedBoard[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(entries)) return []
    return entries.filter(
      (item) =>
        typeof item?.token === 'string' &&
        validKey.test(item.token) &&
        typeof item.title === 'string' &&
        Number.isFinite(item.opened),
    )
  } catch {
    return []
  }
}

export function activeBoard(key: string, recent: SavedBoard[]): string | undefined {
  try {
    const tab = sessionStorage.getItem(key)
    if (tab && validKey.test(tab)) return tab
  } catch {
    /* Use the recent list when session storage is unavailable. */
  }
  return recent[0]?.token
}

// A short display label derived separately from the table's partition key.
// This label never includes any substring taken from the private board key.
export async function boardLabel(token: string) {
  const input = new TextEncoder().encode('WarmLink display ID ' + token)
  const hash = await crypto.subtle.digest('SHA-256', input)
  return Array.from(new Uint8Array(hash, 0, 4), (v) => v.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

export function saveSelection(
  key: string,
  entry: SavedBoard | undefined,
  token: string,
  fallback: SavedBoard[],
) {
  let list: SavedBoard[] = fallback
  let persisted = true
  try {
    if (localStorage.getItem(key) !== null) list = savedBoards(key)
  } catch {
    persisted = false
  }
  list = list.filter((item) => item.token !== token)
  if (entry) list.unshift(entry)
  try {
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    persisted = false
  }
  try {
    if (entry) sessionStorage.setItem(key, token)
    else if (sessionStorage.getItem(key) === token) sessionStorage.removeItem(key)
  } catch {
    /* The shared list is the fallback when session storage is disabled. */
  }
  return { list, persisted }
}

export function updateMessage(
  expectedRevision: number,
  currentRevision: number,
  description: string,
) {
  return currentRevision === expectedRevision + 1
    ? description
    : 'Your earlier request succeeded. The board has changed since then. Review the current trips below.'
}
