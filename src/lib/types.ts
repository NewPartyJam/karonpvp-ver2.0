// サーバー・クライアント共有の型と定数（サーバー専用の import は置かないこと）

export const REGIONS = ['NA', 'AS', 'EU'] as const
export type Region = (typeof REGIONS)[number]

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

export type Application = {
  /** PvPプレイ動画（任意）。審査員が確認し、暫定ティアの判断に使う */
  evidence: EvidenceFile[]
  links: string[]
  id: string
  userId: string
  discordName: string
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

export type MyApplication = Application & { canAppeal: boolean }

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
}
