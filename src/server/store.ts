// Netlify Blobs への薄いラッパー（サーバー専用）
import { getStore } from '@netlify/blobs'

export type StoreName = 'users' | 'apps' | 'mcids' | 'notices' | 'support' | 'events' | 'skins' | 'evidence' | 'players' | 'history' | 'meta' | 'nations' | 'appeals'

const st = (name: StoreName) => getStore({ name, consistency: 'strong' })

export async function get<T>(store: StoreName, key: string): Promise<T | null> {
  return (await st(store).get(key, { type: 'json' })) as T | null
}

export async function put(store: StoreName, key: string, value: unknown): Promise<void> {
  await st(store).setJSON(key, value as object)
}

export async function del(store: StoreName, key: string): Promise<void> {
  await st(store).delete(key)
}

export async function list<T>(store: StoreName, prefix?: string): Promise<T[]> {
  const { blobs } = await st(store).list(prefix ? { prefix } : undefined)
  const items = await Promise.all(blobs.map((b) => get<T>(store, b.key)))
  return items.filter((x): x is T => x !== null)
}

/** 時刻順に並ぶID */
export function newId(): string {
  return `${String(Date.now()).padStart(13, '0')}-${crypto.randomUUID().slice(0, 8)}`
}

export async function putBlob(store: StoreName, key: string, data: ArrayBuffer): Promise<void> {
  await st(store).set(key, data)
}

export async function getBlob(store: StoreName, key: string): Promise<ArrayBuffer | null> {
  return (await st(store).get(key, { type: 'arrayBuffer' })) as ArrayBuffer | null
}
