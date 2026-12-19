import { useState } from 'react'

import { rankLevel, type Player } from '@/data/rankings'

// 称号ごとの配色（上 → 下のグラデーション）。順番は RANK_TITLES と同じ
export const EMBLEM_COLORS: [string, string][] = [
  ['#8b95a5', '#555e6e'], // Rookie
  ['#8f96ff', '#4a50b8'], // Combat Novice
  ['#7f9cff', '#3b55c9'], // Combat Cadet
  ['#b896ff', '#7448cc'], // Combat Specialist
  ['#ff86a0', '#d23a62'], // Combat Ace
  ['#ffd95a', '#e09a1a'], // Combat Master
  ['#ffe27a', '#ff9a2e'], // Combat Grandmaster
]

/**
 * 称号の横に付けるエンブレム。ひし形の盾 + シェブロン（山形）で、ランクが上がるほど段数が増え、
 * Master 以上は星と輝きが付く。
 */
function EmblemFallback({ points, size = 26 }: { points: number; size?: number }) {
  const level = rankLevel(points)
  const [top, bottom] = EMBLEM_COLORS[level]
  const chevrons = level >= 5 ? 3 : level === 4 ? 2 : 0
  const gid = `emblem-${level}`
  return (
    <svg
      className="hg-emblem"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      style={level >= 5 ? { filter: `drop-shadow(0 0 4px ${top}99)` } : undefined}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={top} />
          <stop offset="1" stopColor={bottom} />
        </linearGradient>
      </defs>
      <path d="M16 1.5 30.5 16 16 30.5 1.5 16Z" fill={`url(#${gid})`} />
      <path d="M16 1.5 30.5 16 16 30.5 1.5 16Z" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M16 5.5 26.5 16 16 26.5 5.5 16Z" fill="none" stroke="#000" strokeOpacity=".22" strokeWidth="1" strokeLinejoin="round" />
      {level <= 3 && <circle cx="16" cy="16" r="2.6" fill="#fff" fillOpacity=".7" />}
      {Array.from({ length: chevrons }, (_, i) => (
        <path
          key={i}
          d={`M10.5 ${19.5 - i * 4.2}L16 ${14 - i * 4.2}L21.5 ${19.5 - i * 4.2}`}
          fill="none"
          stroke="#fff"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {level >= 6 && <path d="M16 3.6l1.3 2.7 2.7 1.3-2.7 1.3L16 11.6l-1.3-2.7L12 7.6l2.7-1.3Z" fill="#fff" />}
    </svg>
  )
}

/** 地域バッジ（NA / EU / AS / JP）。MCID の横に置く */
export function RegionBadge({ region }: { region: Player['region'] }) {
  return (
    <span className={`hg-region ${region}`} title={`地域: ${region}`}>
      {region}
    </span>
  )
}

/**
 * 称号エンブレムの画像。ここを '/titles' に変えて、public/titles/ に画像ファイルを置けば、
 * 外部サイトに頼らずに表示できる（ファイル名は下の一覧のとおり）。
 */
export const TITLE_IMAGE_BASE = 'https://mctiers.net/titles'
// RANK_TITLES と同じ順（Rookie → Combat Grandmaster）
const TITLE_IMAGE_FILES = [
  'rookie.svg',
  'combat_novice.svg',
  'combat_cadet.svg',
  'combat_specialist.svg',
  'combat_ace.webp',
  'combat_master.webp',
  'combat_grandmaster.webp',
]

/** 称号の横に付けるエンブレム。画像を読み込めなければ、描いた図形に切り替える */
export function RankEmblem({ points, size = 26 }: { points: number; size?: number }) {
  const [failed, setFailed] = useState(false)
  const level = rankLevel(points)
  if (failed) return <EmblemFallback points={points} size={size} />
  return (
    <img
      className="hg-emblem"
      src={`${TITLE_IMAGE_BASE}/${TITLE_IMAGE_FILES[level]}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  )
}
