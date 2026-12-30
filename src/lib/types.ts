// サーバー・クライアント共有の型と定数（サーバー専用の import は置かないこと）

import { REGION_CODES, type ModeId, type RegionCode, type TierCode } from '@/data/rankings'

export const REGIONS = REGION_CODES
export type Region = RegionCode

export const REGION_NAMES: Record<Region, string> = {
  NA: '北米',
  EU: 'ヨーロッパ',
  AS: 'アジア',
  AU: 'オセアニア',
  SA: '南米',
  ME: '中東',
  AF: 'アフリカ',
}

/** ティア更新履歴の1件 */
export type HistoryKind = 'new' | 'promote' | 'demote' | 'keep' | 'admin'
export type HistoryEvent = {
  id: string
  at: string
  mode: ModeId
  from: TierCode | null
  to: TierCode | null
  kind: HistoryKind
}

/** テスト用サーバー（統合版） */
export const TEST_SERVER = { address: 'jpfdpvp.aternos.me', port: 19132 } as const

export type AppStatus = 'pending' | 'testing' | 'interrupted' | 'done'
export type TestType = 'skip' | 'server'

export type Appeal = {
  message: string
  createdAt: string
  status: 'pending' | 'accepted' | 'rejected'
  reply?: string
  decidedAt?: string
}

/** 申請に添付するプレイ動画・画像・ファイルの許可形式（SVG・HTML等は不可） */
export const EVIDENCE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'application/zip': 'zip',
} as const
/** Netlify Functions のリクエスト上限（約6MB）に収めるための上限 */
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024
export const EVIDENCE_MAX_FILES = 3
export const EVIDENCE_MAX_LINKS = 3

export type EvidenceFile = {
  id: string
  name: string
  type: string
  size: number
  createdAt: string
}

export type AppKind = 'tier' | 'promotion'
export type PromotionMethod = 'server' | 'video'
export type PromotionOutcome = 'promote' | 'keep' | 'demote'
export type TierMap = Partial<Record<ModeId, TierCode>>

export type TierChange = { mode: ModeId; from: TierCode | null; to: TierCode }

export type AppResult = {
  outcome: PromotionOutcome | 'register' | 'reject'
  reason?: string
  changes: TierChange[]
}

export type Application = {
  /** tier = 新規ティア申請 / promotion = 昇格試験 */
  kind: AppKind
  /** tier: 申請したカテゴリー（複数可） / promotion: 対象カテゴリー（1つ） */
  modes: ModeId[]
  /** 昇格試験のみ: jpfdpvp で審査員と戦う / プレイ動画 */
  method: PromotionMethod | null
  /** 申請時点の登録済みティア（運営向けの表示用） */
  tiersAtSubmit: TierMap
  result?: AppResult
  /** normal = 動画・実績つきの通常申請 / objection = 情報不足で受け付けられなかった人の異議申し立て */
  via: 'normal' | 'objection'
  /** 実績の記述（動画がない人は必須。動画がある人も任意で記入できる） */
  achievements: string
  /** 異議申し立て時のみ（任意）。Java Edition の MCID */
  javaMcid?: string
  /** PvPプレイ動画（任意）。審査員が確認し、暫定ティアの判断に使う */
  evidence: EvidenceFile[]
  links: string[]
  id: string
  userId: string
  discordName: string
  /** @ の付くDiscord ID（例: newpartyjam）。ログインし直すと入る */
  discordHandle?: string
  mcid: string
  region: Region
  /** exists = 照合済み / unknown = 照合サービスに接続できず未確認 */
  verified: 'exists' | 'unknown'
  status: AppStatus
  testType: TestType | null
  interruptReason?: string
  appeals: Appeal[]
  appealsRejected: number
  createdAt: string
  updatedAt: string
}

export type MyApplication = Application

/** /api/applications/mine の応答 */
export type MyApplications = {
  profile: { mcid: string; region: Region } | null
  /** 自分のMCIDで登録済みのティア */
  registered: TierMap
  active: MyApplication | null
  history: Application[]
}

/** 運営向け: 申請 + 現在のティア */
export type AdminApplication = Application & { currentTiers: TierMap }

export type Notice = {
  id: string
  title: string
  body: string
  from: string
  kind: 'system' | 'broadcast' | 'support'
  threadId?: string
  /** サポート経由の通知だけ true */
  replyable: boolean
  read: boolean
  createdAt: string
}

export type SupportMessage = {
  from: 'user' | 'staff'
  body: string
  createdAt: string
}

export type SupportThread = {
  id: string
  userId: string
  userName: string
  messages: SupportMessage[]
  needsReply: boolean
  createdAt: string
  updatedAt: string
}

export type Me = {
  user: { id: string; name: string; avatar: string | null } | null
  isAdmin: boolean
  unread: number
  /** 管理者のみ: 対応待ちの申請・異議申し立て・サポート件数 */
  adminPending: number
  /** ログイン済みで、MCIDと地域がまだ登録されていない */
  needsProfile: boolean
  banned: boolean
}

/** 不正登録と認定されたMCID（このユーザーは再登録できない） */
export type FraudMcid = {
  mcid: string
  region?: Region
  at: string
  /** 解除時に選手データから削除した Discord ID（異議が認められたら戻す） */
  removedDiscord?: string
  appeal?: 'pending' | 'rejected'
}

/** 不正登録への異議申し立て（対応待ちのものだけ保存する） */
export type FraudAppeal = {
  id: string
  userId: string
  userName: string
  mcid: string
  message: string
  /** data URL */
  screenshot?: string
  createdAt: string
}

export const APPEAL_SCREENSHOT_MAX_LENGTH = 2_000_000
