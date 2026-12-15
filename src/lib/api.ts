// ブラウザ用の fetch ラッパー。失敗時はサーバーのエラーメッセージで reject する。
export async function api<T>(
  path: string,
  init?: { method?: 'GET' | 'POST'; body?: unknown },
): Promise<T> {
  const method = init?.method ?? (init?.body !== undefined ? 'POST' : 'GET')
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(init?.body ?? {}),
  })
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) throw new Error(data?.error ?? '通信に失敗しました')
  return data as T
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })
