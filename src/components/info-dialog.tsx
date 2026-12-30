import { useState } from 'react'
import { ChevronUp, ChevronsUp, Trophy } from 'lucide-react'

import { EMBLEM_COLORS, RankEmblem } from '@/components/rank-badges'
import { RANK_TITLES, TIER_POINTS, type TierCode } from '@/data/rankings'

type Tab = 'titles' | 'points' | 'about'

const TABS: { id: Tab; label: string }[] = [
  { id: 'titles', label: '称号' },
  { id: 'points', label: 'ポイント' },
  { id: 'about', label: 'ランキングについて' },
]

/** 「情報」ダイアログの中身。タブで 称号 / ポイント / ランキングについて を切り替える */
export function InfoContent() {
  const [tab, setTab] = useState<Tab>('titles')
  return (
    <div className="hg-info">
      <div className="hg-tabs" role="tablist" aria-label="情報の種類">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className="hg-tab"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'titles' && <Titles />}
      {tab === 'points' && <Points />}
      {tab === 'about' && <About />}
    </div>
  )
}

function Titles() {
  const list = RANK_TITLES.map((t, i) => ({ ...t, level: i })).reverse()
  return (
    <section role="tabpanel" aria-labelledby="info-title">
      <h2 id="info-title">
        称号（<u>Achievement Titles</u>）の取得方法
      </h2>
      <ul className="hg-title-list">
        {list.map((t) => (
          <li key={t.name}>
            <RankEmblem points={t.min} size={30} />
            <div>
              <strong style={{ color: t.level === 0 ? '#e5ebf5' : EMBLEM_COLORS[t.level][0] }}>{t.name}</strong>
              <p>
                {t.level === 0
                  ? `累計ポイントが${RANK_TITLES[1].min}pt未満のプレイヤーの初期ランクです。`
                  : `累計${t.min}pt以上で獲得できます。`}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

const TIER_ROW_ICON = [Trophy, Trophy, Trophy, null, null] as const

function Points() {
  return (
    <section role="tabpanel" aria-labelledby="info-title">
      <h2 id="info-title">
        <u>ランキングポイント</u>の計算方法
      </h2>
      <ul className="hg-point-list">
        {[1, 2, 3, 4, 5].map((n) => {
          const Icon = TIER_ROW_ICON[n - 1]
          return (
            <li key={n} className={`pt-${n}`}>
              <h3>
                {Icon && <Icon aria-hidden="true" />}
                Tier {n}
              </h3>
              <div className="hg-point-pills">
                <span>
                  <ChevronsUp aria-hidden="true" /> {TIER_POINTS[`HT${n}` as TierCode]} ポイント
                  <small className="sr-only"> (HT{n})</small>
                </span>
                <span>
                  <ChevronUp aria-hidden="true" /> {TIER_POINTS[`LT${n}` as TierCode]} ポイント
                  <small className="sr-only"> (LT{n})</small>
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      <p className="hg-muted-note">各モードのティアに応じたポイントを合計したものが、累計ポイントです。</p>
    </section>
  )
}

function About() {
  return (
    <section role="tabpanel" aria-labelledby="info-title">
      <h2 id="info-title">ランキングについて</h2>
      <p>
        総合ランキングは、総合ティアの高い順（同ティアはティアポイントの合計順）に並びます。各モードではHT1からLT5までのティアでプレイヤーを掲載しています。
      </p>
      <p>
        Warは、侵略数が登録されているプレイヤーをwarティアの高い順（同ティアは侵略数の多い順）に掲載します。最初は15位まで表示し、「さらに表示」で全員を確認できます。Warは戦争時においての雑魚殲滅力、多数対多数、一対多数などの総合的な戦争経験能力を指します。warティアと侵略数は運営が登録し、侵略数が0の場合は未登録となります。国家ランキングは、メンバーの合計ptが多い順に並び、メンバー全員の総侵略数も表示します。
      </p>
      <p>
        SwordはCPS・AIM・ステップ・ジャンプリセット・Wタップ、Npotはネザライト装備・pot・剣・トーテム・金リンゴを用意した状態での総合的な強さ、potはPotの使い方・インベントリ整理全般、ticketは運営とのレスバトル、いわゆるticketpvpの実力を判断材料にティアを認定しています。
      </p>
    </section>
  )
}
