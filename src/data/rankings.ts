/**
 * Ranking fixtures.
 *
 * All ranking data shown on the site comes from this module.
 * 現在は手書きの固定データです。後で `getRankings()` を
 * 実データ（Netlify Database など）に差し替えます。
 *
 * ffa.level は FFAティア（1〜10）。1=LT5, 9=LT1, 10=HT1。
 * ffa.kills は表示用で、ティアには影響しません。
 * mace などティアが無いモードは、キーごと書かなければ「なし」になります。
 */

export const SITE = {
 name: 'かろEarth PvP',
  romaji: 'KaroPvP',
  serverIp: 'play.karon.jp',
  discordUrl: 'https://discord.gg/karoasu-bu-an-ding-1142835701977731102',
} as const

/** 地域コード。JP は廃止（既存の JP は AS として扱う） */
export const REGION_CODES = ['NA', 'EU', 'AS', 'AU', 'SA', 'ME', 'AF'] as const
export type RegionCode = (typeof REGION_CODES)[number]

/** 古いデータの 'JP' を AS に読み替える */
export function normRegion(r: string | undefined): RegionCode {
  if (r === 'JP' || !r) return 'AS'
  return (REGION_CODES as readonly string[]).includes(r) ? (r as RegionCode) : 'AS'
}

export type ModeId = 'sword' | 'mace' | 'netherite' | 'pot' | 'crystal' | 'ticket'

export type Mode = { id: ModeId; name: string; jp: string }

export const MODES: Mode[] = [
  { id: 'sword', name: 'Sword', jp: '剣' },
  { id: 'mace', name: 'Mace', jp: 'メイス' },
  { id: 'netherite', name: 'Neth Pot', jp: 'ネザライト' },
  { id: 'pot', name: 'Pot', jp: 'ポーション' },
  { id: 'crystal', name: 'Crystal', jp: 'クリスタル' },
  { id: 'ticket', name: 'Ticket', jp: 'チケット' },
]

export type Category = 'overall' | 'ffa' | ModeId

export const TIER_CODES = [
  'HT1',
  'LT1',
  'HT2',
  'LT2',
  'HT3',
  'LT3',
  'HT4',
  'LT4',
  'HT5',
  'LT5',
] as const
export type TierCode = (typeof TIER_CODES)[number]

export const TIER_POINTS: Record<TierCode, number> = {
  HT1: 60,
  LT1: 45,
  HT2: 30,
  LT2: 20,
  HT3: 10,
  LT3: 6,
  HT4: 4,
  LT4: 3,
  HT5: 2,
  LT5: 1,
}

export type ModeResult = {
  tier: TierCode
  wins: number
  losses: number
}

export type Player = {
  name: string
  region: RegionCode
  /** Discord 名（ティア登録時に自動で入る。運営が編集もできる） */
  discord?: string
  /** 初めてティアが登録された日（ISO 日時） */
  firstTierAt?: string
  /** 総合ティア（手動指定） */
  overall: TierCode
  /** 各モードのティアから計算したポイント */
  points: number
  matches: number
  tiers: Partial<Record<ModeId, ModeResult>>
  /** kills: 総キル数（表示用） / level: FFAティア（1〜10、10が最高） */
  ffa: { kills: number; level: number }
}

export function tierLevel(tier: TierCode): number {
  return Number(tier.slice(2))
}

export function isHigh(tier: TierCode): boolean {
  return tier.startsWith('HT')
}

/** 称号（累計ポイントで決まる）。小さい順に並べる */
export const RANK_TITLES = [
  { name: 'Rookie', min: 0 },
  { name: 'Combat Novice', min: 10 },
  { name: 'Combat Cadet', min: 15 },
  { name: 'Combat Specialist', min: 40 },
  { name: 'Combat Ace', min: 80 },
  { name: 'Combat Master', min: 150 },
  { name: 'Combat Grandmaster', min: 250 },
] as const

/** 称号の段階（0 = Rookie … 6 = Combat Grandmaster） */
export function rankLevel(points: number): number {
  let level = 0
  RANK_TITLES.forEach((t, i) => {
    if (points >= t.min) level = i
  })
  return level
}

export function rankTitle(points: number): string {
  return RANK_TITLES[rankLevel(points)].name
}

export const FFA_LEVEL_MIN = 1
export const FFA_LEVEL_MAX = 10

/** FFAティア数値(1〜10) → ティア。1=LT5 … 9=LT1, 10=HT1 */
export function ffaTier(level: number): TierCode {
  const n = Math.min(FFA_LEVEL_MAX, Math.max(FFA_LEVEL_MIN, Math.round(level)))
  return TIER_CODES[TIER_CODES.length - n] ?? 'LT5'
}

/**
 * 表示用: ティアを持つカテゴリーを、ティアの高い順（HT1 > LT1 > HT2 > … > LT5）に並べる。
 * 同じ階級が複数あるときは、従来のカテゴリー順（Sword, Mace, Neth Pot, Pot, Crystal, Ticket）のまま。
 */
export function tierEntries(player: Pick<Player, 'tiers'>): { mode: Mode; result: ModeResult }[] {
  return MODES.flatMap((mode) => {
    const result = player.tiers[mode.id]
    return result ? [{ mode, result }] : []
  }).sort((a, b) => TIER_CODES.indexOf(a.result.tier) - TIER_CODES.indexOf(b.result.tier))
}

/** 勝敗が無い場合は NaN にせず null を返す */
export function winRate(r: ModeResult): number | null {
  const total = r.wins + r.losses
  return total === 0 ? null : r.wins / total
}

/** 勝敗データがまだ無いので 0 で埋めるヘルパー */
const t = (tier: TierCode): ModeResult => ({ tier, wins: 0, losses: 0 })

export type PlayerInput = Omit<Player, 'points' | 'matches'> & {
  /** true の間は、総合ティアを各モードの最高ティアから自動で決める（サイトから登録した選手の既定） */
  overallAuto?: boolean
}

/** サイトから編集された選手データ（Netlify Blobs に保存）。hidden=true はランキングから非表示 */
export type PlayerRecord = PlayerInput & { hidden?: boolean }

export const MODE_IDS = MODES.map((m) => m.id) as [ModeId, ...ModeId[]]

/** 名前の照合用（大文字小文字・空白を無視） */
export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/** 各モードの最高ティア。ティアが1つも無ければ LT5 */
export function bestTier(tiers: PlayerInput['tiers']): TierCode {
  const codes = Object.values(tiers)
    .filter((r): r is ModeResult => r !== undefined)
    .map((r) => TIER_CODES.indexOf(r.tier))
  return codes.length ? TIER_CODES[Math.min(...codes)] : 'LT5'
}

export const PLAYER_INPUTS: PlayerInput[] = [
  {
    name: 'SwettyMC',
    region: 'AS',
    overall: 'HT1',
    tiers: {
      sword: t('HT1'),
      netherite: t('HT2'),
      pot: t('LT2'),
      crystal: t('HT3'),
      ticket: t('HT1'),
    },
    ffa: { kills: 1116, level: 9 }, // LT1
  },
  {
    name: 'eagz2035',
    region: 'AS',
    overall: 'HT1',
    tiers: {
      sword: t('LT2'),
      netherite: t('LT1'),
      pot: t('LT1'),
      crystal: t('HT1'),
      ticket: t('LT1'),
    },
    ffa: { kills: 954, level: 10 }, // HT1
  },
  {
    name: 'menmen110',
    region: 'AS',
    overall: 'LT1',
    tiers: {
      sword: t('LT1'),
      mace: t('LT2'),
      netherite: t('HT1'),
      pot: t('HT2'),
      crystal: t('LT2'),
    },
    ffa: { kills: 1006, level: 10 }, // HT1
  },
  {
    name: 'Hruka657',
    region: 'AS',
    overall: 'LT3',
    tiers: {
      sword: t('HT4'),
      netherite: t('LT3'),
      pot: t('HT4'),
      ticket: t('HT4'),
    },
    ffa: { kills: 458, level: 6 }, // HT3
  },
  {
    name: 'yvvulo',
    region: 'AS',
    overall: 'HT1',
    tiers: {
      sword: t('HT1'),
      mace: t('HT1'),
      netherite: t('LT1'),
      pot: t('HT1'),
    },
    ffa: { kills: 897, level: 8 }, // HT2
  },
  {
    name: 'Yonegon7',
    region: 'AS',
    overall: 'HT3',
    tiers: {
      sword: t('LT3'),
      mace: t('HT1'),
      netherite: t('HT3'),
      pot: t('LT3'),
      crystal: t('HT2'),
    },
    ffa: { kills: 587, level: 7 }, // LT2
  },
  {
    name: 'Tempest5656',
    region: 'AS',
    overall: 'LT2',
    tiers: {
      sword: t('LT1'),
      netherite: t('LT2'),
      pot: t('HT3'),
      crystal: t('HT3'),
　　　　ticket: t('HT4'),
    },
    ffa: { kills: 101, level: 7 }, // LT2
  },
  {
    name: 'levelJP5087',
    region: 'AS',
    overall: 'HT4',
    tiers: {
      sword: t('LT4'),
      netherite: t('HT4'),
      pot: t('HT4'),
    },
    ffa: { kills: 98, level: 4 }, // HT4
  },
  {
    name: 'Bid Side 7778',
    region: 'AS',
    overall: 'LT3',
    tiers: {
      sword: t('LT3'),
      netherite: t('HT4'),
      pot: t('LT4'),
      ticket: t('HT5'),
    },
    ffa: { kills: 77, level: 4 }, // HT4
  },
  {
    name: 'LEMONZZKIRBY',
    region: 'AS',
    overall: 'HT3',
    tiers: {
      sword: t('HT3'),
      netherite: t('LT3'),
      pot: t('HT3'),
      crystal: t('LT1'),
      ticket: t('LT4'),
    },
    ffa: { kills: 191, level: 7 }, // LT2
  },
   {
    name: 'Touyu 893',
    region: 'AS',
    overall: 'HT4',
    tiers: {
      sword: t('LT4'),
      netherite: t('HT4'),
      pot: t('LT4'),
      crystal: t('LT3'),
      ticket: t('LT4'),
    },
    ffa: { kills: 209, level: 5 }, // LT3
  },
   {
    name: 'LiruJP',
    region: 'AS',
    overall: 'HT3',
    tiers: {
      sword: t('HT3'),
      mace: t('LT2'),
      netherite: t('HT3'),
      pot: t('HT2'),
      crystal: t('LT2'),
    },
    ffa: { kills: 372, level: 6 }, // HT3
  },
   {
    name: 'koadesu14',
    region: 'AS',
    overall: 'LT4',
    tiers: {
      sword: t('LT4'),
      netherite: t('HT5'),
      pot: t('LT4'),
      crystal: t('LT4'),
      ticket: t('HT1'),
    },
    ffa: { kills: 341, level: 5 }, // LT3
  },
   {
    name: 'DebileCorgi3013',
    region: 'AS',
    overall: 'LT1',
    tiers: {
      sword: t('LT1'),
      netherite: t('HT2'),
      pot: t('HT2'),
    },
    ffa: { kills: 22, level: 5 }, // LT3
  },
   {
    name: 'Yukichi0511',
    region: 'AS',
    overall: 'LT5',
    tiers: {
      sword: t('LT5'),
      mace: t('LT5'),
      netherite: t('LT5'),
      pot: t('LT5'),
      ticket: t('LT5'),
    },
    ffa: { kills: 6, level: 1 }, // LT5
  },
   {
    name: 'tenhori',
    region: 'AS',
    overall: 'LT1',
    tiers: {
      sword: t('HT1'),
      mace: t('HT2'),
      netherite: t('LT1'),
      pot: t('HT2'),
      crystal: t('HT3'),
    },
    ffa: { kills: 0, level: 1 }, // LT5
  },
   {
     name: 'sitoSAB',
    region: 'AS',
    overall: 'HT2',
    tiers: {
      sword: t('HT1'),
      netherite: t('HT2'),
      pot: t('HT2'),
    },
    ffa: { kills: 0, level: 5 }, // LT3
  },
   {
      name: 'omo pwp',
    region: 'AS',
    overall: 'HT3',
    tiers: {
      sword: t('LT2'),
      netherite: t('HT3'),
      pot: t('HT3'),
    },
    ffa: { kills: 0, level: 5 }, // LT3
  },
   {
      name: 'Eddiee Watson',
    region: 'AS',
    overall: 'HT3',
    tiers: {
      sword: t('LT2'),
      netherite: t('HT3'),
      pot: t('LT3'),
    },
    ffa: { kills: 0, level: 5 }, // LT3
  },
    {
    name: 'LemonHurdle9087',
    region: 'AS',
    overall: 'LT3',
    tiers: {
      sword: t('LT3'),
      mace: t('HT1'),
      netherite: t('LT3'),
      pot: t('HT4'),
      ticket: t('HT5'),
    },
    ffa: { kills: 0, level: 1 }, // LT5
  },
    {
    name: 'Lvnar1s',
    region: 'AS',
    overall: 'LT2',
    tiers: {
      sword: t('LT2'),
      netherite: t('LT2'),
      pot: t('LT1'),
    },
    ffa: { kills: 110, level: 1 }, // LT5
  },
    {
    name: 'Gobaan510',
    region: 'AS',
    overall: 'LT4',
    tiers: {
      sword: t('HT5'),
      mace: t('HT5'),
      netherite: t('LT4'),
      pot: t('LT5'),
      ticket: t('LT2'),
    },
    ffa: { kills: 0, level: 1 }, // LT5
  },
    {
    name: 'Nina36x',
    region: 'AS',
    overall: 'LT5',
    tiers: {
      sword: t('LT5'),
      netherite: t('LT5'),
      pot: t('LT5'),
      ticket: t('HT1'),
    },
    ffa: { kills: 0, level: 1 }, // LT5
  },
]

export function buildPlayers(inputs: readonly PlayerInput[]): Player[] {
  return inputs.map((p) => {
    const results = Object.values(p.tiers).filter(
      (r): r is ModeResult => r !== undefined,
    )
    return {
      ...p,
      points: results.reduce((sum, r) => sum + TIER_POINTS[r.tier], 0),
      matches: results.reduce((sum, r) => sum + r.wins + r.losses, 0),
    }
  }).sort(
    (a, b) =>
      TIER_CODES.indexOf(a.overall) - TIER_CODES.indexOf(b.overall) ||
      b.points - a.points ||
      a.name.localeCompare(b.name),
  )
}

/** コードに書かれた選手 + サイトで編集された選手を合わせた一覧 */
export function mergeInputs(records: readonly PlayerRecord[]): PlayerInput[] {
  const map = new Map<string, PlayerInput>()
  for (const p of PLAYER_INPUTS) map.set(norm(p.name), p)
  for (const r of records) {
    const key = norm(r.name)
    if (r.hidden) {
      map.delete(key)
    } else {
      const rest: PlayerRecord = { ...r, region: normRegion(r.region) }
      delete rest.hidden
      map.set(key, rest)
    }
  }
  return [...map.values()]
}

let PLAYERS: readonly Player[] = buildPlayers(PLAYER_INPUTS)

/** サイトで編集された選手データを反映する（ブラウザで /api/players の結果を受け取ったときに呼ぶ） */
export function setPlayerRecords(records: readonly PlayerRecord[]): void {
  PLAYERS = buildPlayers(mergeInputs(records))
}

export function getRankings(): readonly Player[] {
  return PLAYERS
}

export function getPlayer(name: string): Player | undefined {
  const key = name.toLowerCase()
  return PLAYERS.find((p) => p.name.toLowerCase() === key)
}

export function getMode(id: string): Mode | undefined {
  return MODES.find((m) => m.id === id)
}

export const CATEGORY_IDS: Category[] = [
  'overall',
  'ffa',
  ...MODES.map((m) => m.id),
]

export function isCategory(value: string): value is Category {
  return (CATEGORY_IDS as string[]).includes(value)
}
