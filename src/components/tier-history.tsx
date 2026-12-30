import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Minus } from 'lucide-react'

import { CategoryIcon } from '@/components/icons'
import { MODES, TIER_CODES, tierLevel, type TierCode } from '@/data/rankings'
import { api } from '@/lib/api'
import type { HistoryEvent } from '@/lib/types'

type ResultFilter = 'all' | 'promote' | 'demote' | 'keep' | 'admin'

const RESULTS: { id: ResultFilter; label: string }[] = [
  { id: 'all', label: 'すべて' },
  { id: 'promote', label: '昇格' },
  { id: 'demote', label: '降格' },
  { id: 'keep', label: '変動なし' },
  { id: 'admin', label: '管理者による変更' },
]

// 新規登録（NEW）は「昇格」としても数える
const resultOf = (e: HistoryEvent): ResultFilter => (e.kind === 'new' ? 'promote' : e.kind)

const fmtDay = (iso: string) =>
  new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' })

const LEVEL_STYLE: Record<number, string> = {
  1: 'border-yellow-400 text-yellow-300',
  2: 'border-slate-300 text-slate-200',
  3: 'border-orange-400 text-orange-300',
  4: 'border-slate-500 text-slate-300',
  5: 'border-slate-600 text-slate-400',
}

function TierPill({ tier }: { tier: TierCode | null }) {
  if (!tier) {
    return <span className="rounded-full border border-dashed border-slate-600 px-2 py-0.5 text-xs text-slate-400">なし</span>
  }
  return (
    <span className={`rounded-full border-2 bg-black/30 px-2 py-0.5 text-sm font-extrabold ${LEVEL_STYLE[tierLevel(tier)]}`}>
      {tier}
    </span>
  )
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
        active ? 'border-sky-400 bg-sky-500/15 text-sky-300' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  )
}

/** ティア更新履歴（タイムライン）。選手プロフィールと運営パネルの両方で使う */
export function TierHistory({ name }: { name: string }) {
  const [events, setEvents] = useState<HistoryEvent[] | null>(null)
  const [error, setError] = useState(false)
  const [mode, setMode] = useState<string>('all')
  const [result, setResult] = useState<ResultFilter>('all')

  useEffect(() => {
    let alive = true
    setEvents(null)
    setError(false)
    api<{ events: HistoryEvent[] }>(`/api/players/history?name=${encodeURIComponent(name)}`)
      .then((r) => alive && setEvents(r.events))
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [name])

  const modeCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of events ?? []) m.set(e.mode, (m.get(e.mode) ?? 0) + 1)
    return m
  }, [events])
  const resultCounts = useMemo(() => {
    const m = new Map<ResultFilter, number>()
    for (const e of events ?? []) m.set(resultOf(e), (m.get(resultOf(e)) ?? 0) + 1)
    return m
  }, [events])

  if (error) return <p className="text-sm text-red-400">履歴を読み込めませんでした</p>
  if (!events) return <p className="text-sm text-slate-400">読み込み中…</p>
  if (events.length === 0) return <p className="text-sm text-slate-400">ティアの更新履歴はまだありません。</p>

  const shown = events.filter((e) => (mode === 'all' || e.mode === mode) && (result === 'all' || resultOf(e) === result))

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="カテゴリーで絞り込む">
        <Chip active={mode === 'all'} onClick={() => setMode('all')}>
          すべて <span className="opacity-70">{events.length}</span>
        </Chip>
        {MODES.filter((m) => modeCounts.has(m.id)).map((m) => (
          <Chip key={m.id} active={mode === m.id} onClick={() => setMode(m.id)}>
            <span className="inline-flex size-4 items-center justify-center [&_img]:size-4 [&_svg]:size-4">
              <CategoryIcon category={m.id} />
            </span>
            {m.name} <span className="opacity-70">{modeCounts.get(m.id)}</span>
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="結果で絞り込む">
        {RESULTS.filter((r) => r.id === 'all' || resultCounts.has(r.id)).map((r) => (
          <Chip key={r.id} active={result === r.id} onClick={() => setResult(r.id)}>
            {r.label} <span className="opacity-70">{r.id === 'all' ? events.length : resultCounts.get(r.id)}</span>
          </Chip>
        ))}
      </div>

      <ol className="relative ml-2 grid gap-3 border-l-2 border-sky-500/60 pl-5">
        {shown.map((e) => (
          <li key={e.id} className="relative rounded-2xl border border-slate-700/70 bg-black/20 p-3">
            <span className="absolute top-5 -left-[1.72rem] size-3 rounded-full border-2 border-sky-400 bg-slate-900" aria-hidden="true" />
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <time>{fmtDay(e.at)}</time>
              {e.kind === 'admin' && (
                <span className="rounded-md border border-slate-600 px-1.5 py-0.5 font-bold tracking-wide">管理者による変更</span>
              )}
            </div>
            <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap">
              <span className="mr-1 flex min-w-0 items-center gap-1.5 text-sm font-semibold">
                <span className="inline-flex size-5 shrink-0 items-center justify-center [&_img]:size-5 [&_svg]:size-5">
                  <CategoryIcon category={e.mode} />
                </span>
                {MODES.find((m) => m.id === e.mode)?.name ?? e.mode}
              </span>
              {e.kind === 'new' ? (
                <span className="rounded-full border-2 border-sky-400 px-2 py-0.5 text-xs font-extrabold tracking-wide text-sky-300">NEW</span>
              ) : (
                <TierPill tier={e.from} />
              )}
              <span
                className={`inline-flex size-6 shrink-0 items-center justify-center rounded-md border ${
                  e.kind === 'keep'
                    ? 'border-slate-600 text-slate-400'
                    : e.to && e.from && TIER_CODES.indexOf(e.to) > TIER_CODES.indexOf(e.from)
                      ? 'border-red-500/60 bg-red-500/10 text-red-300'
                      : 'border-emerald-500/60 bg-emerald-500/10 text-emerald-300'
                }`}
                aria-label={e.kind === 'keep' ? '変動なし' : e.kind === 'demote' ? '降格' : e.kind === 'promote' || e.kind === 'new' ? '昇格' : '変更'}
              >
                {e.kind === 'keep' ? (
                  <Minus className="size-4" />
                ) : e.to && e.from && TIER_CODES.indexOf(e.to) > TIER_CODES.indexOf(e.from) ? (
                  <ArrowDown className="size-4" />
                ) : (
                  <ArrowUp className="size-4" />
                )}
              </span>
              {e.kind === 'keep' ? (
                <span className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300">{e.to}</span>
              ) : (
                <TierPill tier={e.to} />
              )}
            </div>
          </li>
        ))}
        {shown.length === 0 && <li className="text-sm text-slate-400">条件に合う履歴はありません。</li>}
      </ol>
    </div>
  )
}
