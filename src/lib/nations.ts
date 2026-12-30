// 国家の型と集計（サーバー・クライアント共有。サーバー専用の import は置かないこと）
import { useEffect, useState } from 'react'

import { norm, type Player } from '@/data/rankings'

export type Nation = {
  id: string
  name: string
  /** 国旗画像（data URL） */
  flag: string
  /** 国旗を囲むアバターカラー（#rrggbb） */
  color: string
  /** 「Mapで表示」の転送先 */
  link: string
  /** メンバーの MCID */
  members: string[]
}

export const NATION_FLAG_MAX_LENGTH = 400_000

export function nationOf(nations: readonly Nation[], mcid: string): Nation | undefined {
  const key = norm(mcid)
  return nations.find((n) => n.members.some((m) => norm(m) === key))
}

/** メンバーの合計pt・合計侵略数を計算し、合計ptの多い順に並べる */
export function nationRankings(nations: readonly Nation[], players: readonly Player[]) {
  const byName = new Map(players.map((p) => [norm(p.name), p]))
  return nations
    .map((nation) => {
      const members = nation.members.map((name) => ({ name, player: byName.get(norm(name)) }))
      return {
        nation,
        members: members.sort((a, b) => (b.player?.points ?? 0) - (a.player?.points ?? 0)),
        points: members.reduce((sum, m) => sum + (m.player?.points ?? 0), 0),
        invasions: members.reduce((sum, m) => sum + (m.player?.war?.invasions ?? 0), 0),
      }
    })
    .sort((a, b) => b.points - a.points || b.invasions - a.invasions || a.nation.name.localeCompare(b.nation.name))
    .map((entry, i) => ({ ...entry, rank: i + 1 }))
}

/** 国家一覧を取得する。取得中は null */
export function useNations(): Nation[] | null {
  const [nations, setNations] = useState<Nation[] | null>(null)
  useEffect(() => {
    let alive = true
    fetch('/api/nations')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { nations: Nation[] } | null) => alive && setNations(d?.nations ?? []))
      .catch(() => alive && setNations([]))
    return () => {
      alive = false
    }
  }, [])
  return nations
}
