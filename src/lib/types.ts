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

export type Application = {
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
