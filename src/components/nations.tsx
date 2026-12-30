import { useState } from 'react'

import { PixelAvatar } from '@/components/pixel-avatar'
import { getRankings, type Player } from '@/data/rankings'
import { nationRankings, type Nation } from '@/lib/nations'

const PAGE_SIZE = 15
const num = (n: number) => n.toLocaleString('ja-JP')

export function NationList({
  nations,
  query,
  onSelect,
}: {
  nations: Nation[] | null
  query: string
  onSelect: (n: Nation) => void
}) {
  const [showAll, setShowAll] = useState(false)
  if (!nations) return <p className="hg-muted-note" role="status">読み込み中…</p>

  const q = query.trim().toLowerCase()
  const ranked = nationRankings(nations, getRankings())
  const filtered = ranked.filter((e) => e.nation.name.toLowerCase().includes(q))
  const shown = showAll || q ? filtered : filtered.slice(0, PAGE_SIZE)

  if (ranked.length === 0) return <p className="hg-muted-note">国家はまだ登録されていません。</p>
  if (filtered.length === 0) return <p className="hg-notice" role="status">「{query}」に一致する国家は見つかりませんでした。</p>

  return (
    <div className="hg-results-enter">
      {shown.map(({ nation, rank, points, invasions }) => (
        <button key={nation.id} type="button" className="hg-rank-row" onClick={() => onSelect(nation)}>
          <span className="hg-podium hg-nation-podium" style={{ '--ribbon': nation.color } as React.CSSProperties}>
            <span className="hg-podium-ribbon" aria-hidden="true" />
            <strong>{rank}.</strong>
            <img className="hg-avatar hg-nation-flag" src={nation.flag} alt="" style={{ borderColor: nation.color }} />
          </span>
          <span className="hg-player">
            <span className="hg-player-head">
              <span className="hg-player-name">{nation.name}</span>
            </span>
          </span>
          <span className="hg-chips hg-war-values">
            <span className="hg-war-score">{num(points)}</span>
            <span className="hg-war-unit">pt</span>
            <span className="hg-war-unit">侵略数</span>
            <span className="hg-war-score">{num(invasions)}</span>
            <span className="hg-war-unit">回</span>
          </span>
        </button>
      ))}
      {shown.length < filtered.length && (
        <button type="button" className="hg-more" onClick={() => setShowAll(true)}>
          さらに表示
        </button>
      )}
    </div>
  )
}

export function NationDetail({
  nation,
  nations,
  onSelectPlayer,
}: {
  nation: Nation
  nations: Nation[]
  onSelectPlayer: (p: Player) => void
}) {
  const entry = nationRankings(nations, getRankings()).find((e) => e.nation.id === nation.id)
  if (!entry) return null
  return (
    <>
      <div className="hg-profile-hero">
        <div className="hg-profile-avatar" style={{ borderColor: nation.color }}>
          <img className="hg-nation-hero-flag" src={nation.flag} alt={`${nation.name}の国旗`} />
        </div>
        <h2 id="nation-name">{nation.name}</h2>
        <dl className="hg-profile-facts">
          <div>
            <dt>順位</dt>
            <dd>{entry.rank}位</dd>
          </div>
          <div>
            <dt>合計</dt>
            <dd>{num(entry.points)} pt</dd>
          </div>
          <div>
            <dt>総侵略数</dt>
            <dd>{num(entry.invasions)}回</dd>
          </div>
        </dl>
        <a className="hg-more" href={nation.link} target="_blank" rel="noopener noreferrer">
          Mapで表示
        </a>
      </div>
      <h3 className="hg-profile-h">メンバー（{entry.members.length}人）</h3>
      <ul className="hg-nation-members">
        {entry.members.map(({ name, player }) => (
          <li key={name}>
            <button type="button" disabled={!player} onClick={() => player && onSelectPlayer(player)}>
              <PixelAvatar name={name} size={28} />
              <span>{name}</span>
              <span className="hg-war-unit">
                {num(player?.points ?? 0)} pt ・ 侵略数 {num(player?.war?.invasions ?? 0)}回
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
