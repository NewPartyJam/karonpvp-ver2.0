import { useEffect, useState } from 'react'

import { setPlayerRecords, type PlayerRecord } from '@/data/rankings'

/**
 * サイトの管理画面で編集された選手データを取得して反映する。
 * 反映されたら値が増えるので、呼び出し側は key にして画面を作り直す。
 */
export function useLivePlayers(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let alive = true
    fetch('/api/players')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { records: PlayerRecord[] } | null) => {
        if (!alive || !d || d.records.length === 0) return
        setPlayerRecords(d.records)
        setVersion((v) => v + 1)
      })
      .catch(() => {
        /* 取得できなければコード上のデータのまま表示 */
      })
    return () => {
      alive = false
    }
  }, [])
  return version
}
