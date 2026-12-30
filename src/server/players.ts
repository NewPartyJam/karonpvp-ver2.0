// 選手データ（コード上の初期データ + サイトから編集した分）とティア更新履歴を扱う。サーバー専用
import {
  TIER_CODES,
  bestTier,
  mergeInputs,
  norm,
  type ModeId,
  type PlayerInput,
  type PlayerRecord,
  type RegionCode,
  type TierCode,
} from '@/data/rankings'
import type { HistoryEvent, HistoryKind, TierChange, TierMap } from '@/lib/types'
import { del, get, list, newId, put } from './store'

export const loadRecords = () => list<PlayerRecord>('players')

const FIRST_TIER_RESET_KEY = 'first-tier-2026-12-21'

/** 一回限り: この時点で登録済みの全プレイヤーのティア初登録日を 2026-12-21 にする */
export async function resetFirstTierDates(): Promise<void> {
  if (await get('meta', FIRST_TIER_RESET_KEY)) return
  const records = await loadRecords()
  for (const p of mergeInputs(records)) {
    if (!Object.values(p.tiers).some(Boolean)) continue
    const rec = records.find((r) => norm(r.name) === norm(p.name))
    await put('players', norm(p.name), { ...(rec ?? p), firstTierAt: '2026-12-21T03:00:00.000Z' })
  }
  await put('meta', FIRST_TIER_RESET_KEY, { done: true })
}

export async function mergedPlayers(): Promise<PlayerInput[]> {
  return mergeInputs(await loadRecords())
}

export function findPlayer(players: readonly PlayerInput[], mcid: string): PlayerInput | undefined {
  const key = norm(mcid)
  return players.find((p) => norm(p.name) === key)
}

export function tiersOf(player: PlayerInput | undefined): TierMap {
  const out: TierMap = {}
  if (!player) return out
  for (const [mode, r] of Object.entries(player.tiers)) {
    if (r) out[mode as ModeId] = r.tier
  }
  return out
}

/** ティアの高さの比較用。数字が小さいほど高い（HT1 = 0） */
export const rankIndex = (t: TierCode) => TIER_CODES.indexOf(t)

// ---------- ティア更新履歴 ----------
type HistoryInput = Omit<HistoryEvent, 'id' | 'at'>

export async function addHistory(name: string, events: HistoryInput[]): Promise<void> {
  const key = norm(name)
  for (const e of events) {
    const id = newId()
    await put('history', `${key}/${id}`, { ...e, id, at: new Date().toISOString() } satisfies HistoryEvent)
  }
}

export async function listHistory(name: string): Promise<HistoryEvent[]> {
  const items = await list<HistoryEvent>('history', `${norm(name)}/`)
  items.sort((a, b) => b.id.localeCompare(a.id))
  return items
}

function kindOf(from: TierCode | null, to: TierCode): HistoryKind {
  if (!from) return 'new'
  const d = rankIndex(to) - rankIndex(from)
  return d < 0 ? 'promote' : d > 0 ? 'demote' : 'keep'
}

/** 「変動なし」の結果も履歴に残す */
export async function recordKeep(name: string, modes: ModeId[], tiers: TierMap): Promise<void> {
  await addHistory(
    name,
    modes.flatMap((m) => (tiers[m] ? [{ mode: m, from: tiers[m]!, to: tiers[m]!, kind: 'keep' as const }] : [])),
  )
}

/** 選手のティアを書き換える（選手がいなければ新規作成）。変更内容を返し、履歴にも残す */
export async function applyTierChanges(
  mcid: string,
  region: RegionCode,
  changes: TierMap,
  ctx?: { discord?: string },
): Promise<TierChange[]> {
  const players = await mergedPlayers()
  const existing = findPlayer(players, mcid)
  const base: PlayerInput = existing ?? {
    name: mcid,
    region,
    overall: 'LT5',
    overallAuto: true,
    tiers: {},
  }
  const hadTiers = Object.values(base.tiers).some(Boolean)
  const tiers = { ...base.tiers }
  const done: TierChange[] = []
  for (const [mode, to] of Object.entries(changes) as [ModeId, TierCode][]) {
    done.push({ mode, from: tiers[mode]?.tier ?? null, to })
    tiers[mode] = { wins: tiers[mode]?.wins ?? 0, losses: tiers[mode]?.losses ?? 0, tier: to }
  }
  const rec: PlayerRecord = { ...base, tiers }
  if (rec.overallAuto) rec.overall = bestTier(tiers)
  if (!hadTiers && !rec.firstTierAt) rec.firstTierAt = new Date().toISOString()
  if (ctx?.discord && !rec.discord) rec.discord = ctx.discord
  await put('players', norm(rec.name), rec)
  await addHistory(
    rec.name,
    done.map((c) => ({ mode: c.mode, from: c.from, to: c.to, kind: kindOf(c.from, c.to) })),
  )
  return done
}

/** 運営がサイトから選手データを編集したとき。ティアの差分は「管理者による変更」として履歴に残す */
export async function savePlayer(rec: PlayerRecord, before?: PlayerInput): Promise<void> {
  const hadTiers = before ? Object.values(before.tiers).some(Boolean) : false
  const hasTiers = Object.values(rec.tiers).some(Boolean)
  if (hasTiers && !hadTiers && !rec.firstTierAt) rec.firstTierAt = new Date().toISOString()
  await put('players', norm(rec.name), rec)

  const events: HistoryInput[] = []
  const modes = new Set<ModeId>([
    ...(Object.keys(before?.tiers ?? {}) as ModeId[]),
    ...(Object.keys(rec.tiers) as ModeId[]),
  ])
  for (const m of modes) {
    const from = before?.tiers[m]?.tier ?? null
    const to = rec.tiers[m]?.tier ?? null
    if (from !== to) events.push({ mode: m, from, to, kind: 'admin' })
  }
  if (events.length) await addHistory(rec.name, events)
}

/** コード上の選手は非表示の印を付け、サイトだけで作った選手は削除する */
export async function removePlayer(name: string, isBase: boolean): Promise<void> {
  const key = norm(name)
  if (isBase) {
    await put('players', key, {
      name,
      region: 'AS',
      overall: 'LT5',
      tiers: {},
      hidden: true,
    } satisfies PlayerRecord)
  } else {
    await del('players', key)
  }
}
