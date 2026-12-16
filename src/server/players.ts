// 選手データ（コード上の初期データ + サイトから編集した分）を扱う。サーバー専用
import {
  TIER_CODES,
  bestTier,
  mergeInputs,
  norm,
  type ModeId,
  type PlayerInput,
  type PlayerRecord,
  type TierCode,
} from '@/data/rankings'
import type { Region, TierChange, TierMap } from '@/lib/types'
import { del, list, put } from './store'

export const loadRecords = () => list<PlayerRecord>('players')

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

/** 選手のティアを書き換える（選手がいなければ新規作成）。変更内容を返す */
export async function applyTierChanges(
  mcid: string,
  region: Region,
  changes: TierMap,
): Promise<TierChange[]> {
  const players = await mergedPlayers()
  const existing = findPlayer(players, mcid)
  const base: PlayerInput = existing ?? {
    name: mcid,
    region,
    overall: 'LT5',
    overallAuto: true,
    tiers: {},
    ffa: { kills: 0, level: 1 },
  }
  const tiers = { ...base.tiers }
  const done: TierChange[] = []
  for (const [mode, to] of Object.entries(changes) as [ModeId, TierCode][]) {
    done.push({ mode, from: tiers[mode]?.tier ?? null, to })
    tiers[mode] = { wins: tiers[mode]?.wins ?? 0, losses: tiers[mode]?.losses ?? 0, tier: to }
  }
  const rec: PlayerRecord = { ...base, tiers }
  if (rec.overallAuto) rec.overall = bestTier(tiers)
  await put('players', norm(rec.name), rec)
  return done
}

export async function savePlayer(rec: PlayerRecord): Promise<void> {
  await put('players', norm(rec.name), rec)
}

/** コード上の選手は非表示の印を付け、サイトだけで作った選手は削除する */
export async function removePlayer(name: string, isBase: boolean): Promise<void> {
  const key = norm(name)
  if (isBase) {
    await put('players', key, {
      name,
      region: 'JP',
      overall: 'LT5',
      tiers: {},
      ffa: { kills: 0, level: 1 },
      hidden: true,
    } satisfies PlayerRecord)
  } else {
    await del('players', key)
  }
}
