import { useEffect, useState } from 'react'

// ゲーマータグ → texture_id（見つからなければ null）。ページ内で共有するキャッシュ
const cache = new Map<string, string | null>()
const waiting = new Map<string, Array<(id: string | null) => void>>()
let timer: ReturnType<typeof setTimeout> | null = null

async function flush() {
  timer = null
  const names = [...waiting.keys()]
  const callbacks = new Map(waiting)
  waiting.clear()
  let skins: Record<string, string | null> = {}
  try {
    const res = await fetch(`/api/skins?names=${encodeURIComponent(names.join(','))}`)
    if (res.ok) skins = ((await res.json()) as { skins: Record<string, string | null> }).skins
  } catch {
    /* 取得できなければピクセルアートのまま */
  }
  for (const n of names) {
    const id = skins[n] ?? null
    cache.set(n, id)
    callbacks.get(n)?.forEach((cb) => cb(id))
  }
}

/** 同じタイミングで呼ばれた名前をまとめて1回のリクエストにする */
function request(name: string, cb: (id: string | null) => void) {
  const list = waiting.get(name) ?? []
  list.push(cb)
  waiting.set(name, list)
  timer ??= setTimeout(() => void flush(), 30)
}

export function useSkinTexture(name: string): string | null {
  const [id, setId] = useState<string | null>(cache.get(name) ?? null)
  useEffect(() => {
    if (cache.has(name)) {
      setId(cache.get(name) ?? null)
      return
    }
    request(name, setId)
  }, [name])
  return id
}
