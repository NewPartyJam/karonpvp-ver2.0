// /api/* の全ハンドラ（サーバー専用）。TanStack Start の splat ルートから呼ばれる。
import { z } from 'zod'
import {
  MODES,
  MODE_IDS,
  PLAYER_INPUTS,
  TIER_CODES,
  bestTier,
  mergeInputs,
  normRegion,
  norm,
  type ModeId,
  type PlayerRecord,
} from '@/data/rankings'
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_FILES,
  EVIDENCE_MAX_LINKS,
  EVIDENCE_TYPES,
  REGIONS,
  type Application,
  type AdminApplication,
  type Me,
  type Region,
  type MyApplication,
  type MyApplications,
  type TierMap,
  type TierChange,
  type Notice,
  type SupportThread,
} from '@/lib/types'
import {
  SESSION_COOKIE,
  cookie,
  createSessionCookie,
  parseCookies,
  readSession,
  signState,
  verifyState,
  type SessionUser,
} from './session'
import {
  applyTierChanges,
  findPlayer,
  listHistory,
  loadRecords,
  mergedPlayers,
  recordKeep,
  rankIndex,
  removePlayer,
  resetFirstTierDates,
  savePlayer,
  tiersOf,
} from './players'
import { APPEAL_SCREENSHOT_MAX_LENGTH, type FraudAppeal, type FraudMcid } from '@/lib/types'
import { NATION_FLAG_MAX_LENGTH, nationOf, type Nation } from '@/lib/nations'
import { del, get, getBlob, list, newId, put, putBlob } from './store'

class HttpError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const now = () => new Date().toISOString()

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers)
  // 文字コードを明示する（日本語のエラー文が文字化けしないように）
  h.set('Content-Type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(data), { status, headers: h })
}

const escapeHtml = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/** ログイン処理の失敗は、JSONではなく読みやすいページで知らせる */
function authFail(message: string): Response {
  const html = `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ログインできませんでした</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;padding:16px;background:#0d1320;color:#e6edf7;font-family:system-ui,sans-serif"><main style="max-width:420px"><h1 style="font-size:20px">ログインできませんでした</h1><p>${escapeHtml(message)}</p><p style="color:#9fb0c6;font-size:14px">ログインを始めたときと同じブラウザで、もう一度お試しください。</p><p><a style="color:#8ab4ff" href="/">トップへ戻る</a></p></main></body></html>`
  return new Response(html, { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

function adminIds(): string[] {
  return (process.env.ADMIN_DISCORD_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}
const isAdmin = (id: string) => adminIds().includes(id)

function siteUrl(request: Request): string {
  return (process.env.SITE_URL ?? new URL(request.url).origin).replace(/\/$/, '')
}

/** JSON ボディの読み取り。Content-Type 必須（クロスサイトの単純フォーム送信を弾く） */
async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new HttpError(415, 'JSONで送信してください')
  }
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    throw new HttpError(400, parsed.error.issues[0]?.message ?? '入力内容が正しくありません')
  }
  return parsed.data
}

const text = (max: number, label: string) =>
  z
    .string({ error: `${label}を入力してください` })
    .trim()
    .min(1, `${label}を入力してください`)
    .max(max, `${label}は${max}文字以内で入力してください`)

const mcidSchema = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().replace(/^\./, '') : v),
  z
    .string({ error: 'MCIDを入力してください' })
    .regex(/^[A-Za-z0-9 ]{1,16}$/, 'MCIDは英数字とスペースのみ・16文字以内で入力してください'),
)

const linkSchema = z
  .string()
  .trim()
  .max(300, 'リンクが長すぎます')
  .refine((v) => {
    try {
      const u = new URL(v)
      return u.protocol === 'https:' || u.protocol === 'http:'
    } catch {
      return false
    }
  }, '動画リンクはhttp(s)のURLで入力してください')

// ---------- MCID 照合（統合版: GeyserMC Global API）----------
type McidCheck = 'exists' | 'not_found' | 'unknown'

async function checkMcid(mcid: string): Promise<McidCheck> {
  try {
    const res = await fetch(
      `https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(mcid)}`,
      { signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json' } },
    )
    if (res.status === 400) return 'not_found'
    if (!res.ok) return 'unknown' // 503 など。申請は止めず、運営が履歴で確認する
    const data = (await res.json()) as { xuid?: number | string }
    return data.xuid ? 'exists' : 'not_found'
  } catch {
    return 'unknown'
  }
}


// ---------- スキン取得（統合版: GeyserMC Global API → textures.minecraft.net）----------
const DAY = 86_400_000

/** ゲーマータグ → スキンの texture_id。見つからなければ null。結果は Blobs にキャッシュする */
async function lookupSkin(name: string): Promise<string | null> {
  if (!/^[A-Za-z0-9 ]{1,16}$/.test(name)) return null
  const key = name.toLowerCase().replace(/ /g, '_')
  const cached = await get<{ textureId: string | null; checkedAt: number }>('skins', key)
  if (cached && Date.now() - cached.checkedAt < (cached.textureId ? 7 * DAY : DAY)) {
    return cached.textureId
  }
  const save = async (textureId: string | null) => {
    await put('skins', key, { textureId, checkedAt: Date.now() })
    return textureId
  }
  try {
    const opts = { signal: AbortSignal.timeout(6000), headers: { Accept: 'application/json' } }
    const x = await fetch(`https://api.geysermc.org/v2/xbox/xuid/${encodeURIComponent(name)}`, opts)
    if (x.status === 400) return await save(null)
    if (!x.ok) return cached?.textureId ?? null // 一時的な障害はキャッシュしない
    const { xuid } = (await x.json()) as { xuid?: number | string }
    if (!xuid) return await save(null)

    const s = await fetch(`https://api.geysermc.org/v2/skin/${encodeURIComponent(String(xuid))}`, opts)
    if (!s.ok) return cached?.textureId ?? null
    const { texture_id } = (await s.json()) as { texture_id?: string }
    // CSS の url() に入れるため、16進文字列だけを許可する
    return await save(texture_id && /^[a-f0-9]{16,}$/i.test(texture_id) ? texture_id : null)
  } catch {
    return cached?.textureId ?? null
  }
}

/** Java Edition の MCID 照合（Mojang API）。404 / 400 = 存在しない、それ以外の失敗は unknown */
async function checkJavaMcid(name: string): Promise<McidCheck> {
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return 'not_found'
  try {
    const res = await fetch(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(name)}`, {
      signal: AbortSignal.timeout(6000),
    })
    if (res.status === 404 || res.status === 204 || res.status === 400) return 'not_found'
    if (!res.ok) return 'unknown'
    const data = (await res.json()) as { id?: string }
    return data.id ? 'exists' : 'not_found'
  } catch {
    return 'unknown'
  }
}

const INSUFFICIENT_MESSAGE =
  '情報が不足しているため、申請を受け付けられませんでした。play.karon.jpからかろEarthのサーバーに参加して、名を広めるか、PvPプレイ動画を作成してください。'

/** 動画・実績が1つも無いときは申請を受け付けない（異議申し立てを除く）。異議の場合は Java MCID も確認する */
async function reviewInfo(b: {
  links: string[]
  fileCount: number
  achievements: string
  objection?: { javaMcid?: string }
}): Promise<{ via: 'normal' | 'objection'; javaMcid?: string }> {
  if (!b.objection) {
    if (b.links.length === 0 && b.fileCount === 0 && b.achievements.length === 0) {
      throw new HttpError(422, INSUFFICIENT_MESSAGE, 'insufficient')
    }
    return { via: 'normal' }
  }
  const java = b.objection.javaMcid?.trim()
  if (!java) return { via: 'objection' }
  if ((await checkJavaMcid(java)) === 'not_found') {
    throw new HttpError(
      422,
      'Java EditionのMCIDが見つかりませんでした。綴りをご確認いただくか、この項目を空欄にして送信してください',
      'java_not_found',
    )
  }
  return { via: 'objection', javaMcid: java }
}

const reviewFields = {
  links: z.array(linkSchema).max(EVIDENCE_MAX_LINKS, `動画リンクは${EVIDENCE_MAX_LINKS}個までです`).default([]),
  fileCount: z.number().int().min(0).max(EVIDENCE_MAX_FILES).default(0),
  achievements: z.string().trim().max(2000, '実績は2000文字以内で入力してください').default(''),
  objection: z.object({ javaMcid: z.string().trim().max(16).optional() }).optional(),
}

/** 運営へのDM。異議申し立てには BE MCID・Discord ID・Java MCID・現在のティアを含める */
function adminSummary(app: Application, discordId: string, have: TierMap, unverified: boolean): string {
  const kind = app.kind === 'promotion' ? '昇格試験' : '新規ティア申請'
  const lines =
    app.via === 'objection'
      ? [
          `⚖️ 異議申し立て（情報不足）— ${kind}`,
          `BE MCID: ${app.mcid} / 地域: ${app.region}`,
          `Discord: ${app.discordName}（ID: ${discordId}）`,
          `Java MCID: ${app.javaMcid ?? '未記入'}`,
          `カテゴリー: ${app.modes.map(modeName).join('・')}`,
          `現在のティア: ${formatTiers(have)}`,
        ]
      : [
          `${app.kind === 'promotion' ? '⬆️' : '📝'} ${kind}（要審査）`,
          `MCID: ${app.mcid} / 地域: ${app.region}`,
          `カテゴリー: ${app.modes.map(modeName).join('・')}`,
          `Discord: ${app.discordName}（ID: ${discordId}）`,
          `現在のティア: ${formatTiers(have)}`,
          `提出: 動画リンク${app.links.length}件 / 実績${app.achievements ? 'あり' : 'なし'}（ファイルは申請後に届く場合があります）`,
        ]
  if (unverified) lines.push('⚠️ MCIDを自動照合できませんでした。確認してください')
  return lines.join('\n')
}

// ---------- 通知 ----------
async function notify(
  userId: string,
  n: {
    title: string
    body: string
    from?: string
    kind?: Notice['kind']
    threadId?: string
  },
): Promise<void> {
  const id = newId()
  const kind = n.kind ?? 'system'
  const notice: Notice = {
    id,
    title: n.title,
    body: n.body,
    from: n.from ?? '運営',
    kind,
    threadId: n.threadId,
    // 返信できるのはサポート機能経由の通知だけ
    replyable: kind === 'support' && !!n.threadId,
    read: false,
    createdAt: now(),
  }
  await put('notices', `${userId}/${id}`, notice)
}

/** 管理者DMの結果。運営パネルで確認できるように保存する */
type DmStatus = { ok: boolean; at: string; detail: string }

function explainDmFailure(status: number, body: string, shape = ''): string {
  let code = ''
  try {
    code = String((JSON.parse(body) as { code?: number }).code ?? '')
  } catch {
    /* ignore */
  }
  if (status === 401) {
    return `Botトークンが無効です。${shape}再発行した場合は、Netlifyの DISCORD_BOT_TOKEN を新しい値に更新して、必ず再デプロイしてください`
  }
  if (status === 403 || code === '50007') {
    return 'BotがあなたにDMを送れません。Botとあなたのアカウントが同じDiscordサーバーにいるか、そのサーバーのプライバシー設定で「ダイレクトメッセージを許可」しているか確認してください'
  }
  if (status === 404 || code === '10013') return 'ADMIN_DISCORD_IDS のDiscord IDが正しくありません（存在しないユーザーです）'
  return `Discord APIがエラーを返しました（HTTP ${status}${code ? `・コード ${code}` : ''}）`
}

/** Discord の Bot トークンで運営にDMを送る。成功したら true */
async function sendAdminDm(text: string): Promise<boolean> {
  const save = async (ok: boolean, detail: string) => {
    try {
      await put('history', '_dm-status', { ok, at: now(), detail } satisfies DmStatus)
    } catch {
      /* 状態の保存に失敗しても通知処理は続ける */
    }
  }
  // 前後の空白・引用符・先頭の「Bot 」が混ざっていても動くように整える
  const token = (process.env.DISCORD_BOT_TOKEN ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bot\s+/i, '')
    .trim()
  const shape = `読み込んだ値は${token.length}文字・ドット${token.split('.').length - 1}個です（正しいBotトークンは約70文字で、ドットが2個あります）。`
  if (!token) {
    await save(false, 'DISCORD_BOT_TOKEN が未設定です（Netlifyの Keys and secrets に登録して、再デプロイしてください）')
    return false
  }
  const ids = adminIds()
  if (ids.length === 0) {
    await save(false, 'ADMIN_DISCORD_IDS が空です。運営のDiscord ID（数字）を登録してください')
    return false
  }
  const headers = { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' }
  const failures: string[] = []
  const results = await Promise.allSettled(
    ids.map(async (adminId) => {
      const ch = await fetch('https://discord.com/api/v10/users/@me/channels', {
        method: 'POST',
        headers,
        body: JSON.stringify({ recipient_id: adminId }),
        signal: AbortSignal.timeout(5000),
      })
      if (!ch.ok) throw new Error(explainDmFailure(ch.status, await ch.text(), shape))
      const { id } = (await ch.json()) as { id: string }
      const msg = await fetch(`https://discord.com/api/v10/channels/${id}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ content: text.slice(0, 1900) }),
        signal: AbortSignal.timeout(5000),
      })
      if (!msg.ok) throw new Error(explainDmFailure(msg.status, await msg.text(), shape))
    }),
  )
  for (const r of results) {
    if (r.status === 'rejected') failures.push(r.reason instanceof Error ? r.reason.message : String(r.reason))
  }
  const ok = results.some((r) => r.status === 'fulfilled')
  await save(ok, ok ? 'DMを送信できました' : failures[0] ?? 'DMを送信できませんでした')
  if (failures.length) console.error('管理者DMに失敗:', failures)
  return ok
}

/**
 * 管理者への通知。まずサイトから直接 Discord DM を送る。
 * 送れなかった場合（トークン未設定・Discord側の障害など）は、/api/bot/events 用のキューに残す
 */
async function adminEvent(request: Request, line: string): Promise<void> {
  const text = `${line}\n${siteUrl(request)}/admin`
  if (await sendAdminDm(text)) return
  const id = newId()
  await put('events', id, { id, text, createdAt: now() })
}

type UserRec = {
  id: string
  name: string
  /** @ の付くDiscord ID（ログインのたびに更新される） */
  username?: string
  avatar: string | null
  createdAt: string
  /** 初回のティア申請で登録するMCID・地域（以後の申請・昇格試験はこれを使う） */
  mcid?: string
  region?: Region
  /** BANされたアカウントは、ログイン以外の機能を使えない */
  banned?: boolean
  /** 不正登録と認定されたMCID */
  fraud?: FraudMcid[]
}

const findFraud = (rec: UserRec | null, mcid: string) => rec?.fraud?.find((f) => norm(f.mcid) === norm(mcid))

/** 不正登録と認定されたMCIDは、本人が入力しても登録させない */
function assertNotFraud(rec: UserRec, mcid: string): void {
  const f = findFraud(rec, mcid)
  if (!f) return
  if (f.appeal === 'pending') throw new HttpError(403, 'このMCIDは不正登録と認定されています。異議申し立てを審査中です', 'mcid_fraud_pending')
  if (f.appeal === 'rejected') throw new HttpError(403, 'このMCIDは不正登録と認定されています。異議申し立ては棄却されました', 'mcid_fraud_rejected')
  throw new HttpError(403, 'このMCIDは不正登録と認定されているため、登録できません', 'mcid_fraud')
}

/** 古い形式の申請データにも既定値を補う */
function fixApp(a: Application): Application {
  return { kind: 'tier', modes: [], method: null, tiersAtSubmit: {}, evidence: [], links: [], via: 'normal', achievements: '', ...a, region: normRegion(a.region) }
}

async function listApps(): Promise<Application[]> {
  return (await list<Application>('apps')).map(fixApp)
}

/** 自分の申請を新しい順に */
async function userApps(userId: string): Promise<Application[]> {
  const apps = (await listApps()).filter((a) => a.userId === userId)
  apps.sort((a, b) => b.id.localeCompare(a.id))
  return apps
}

/** 完了していない申請（同時に進められるのは1つだけ） */
const activeOf = (apps: Application[]) => apps.find((a) => a.status !== 'done')

const modeName = (m: ModeId) => MODES.find((x) => x.id === m)?.name ?? m

function formatTiers(t: TierMap): string {
  const parts = MODES.filter((m) => t[m.id]).map((m) => `${m.name} ${t[m.id]}`)
  return parts.length ? parts.join(' / ') : '未登録'
}

const formatChanges = (cs: TierChange[]) =>
  cs.map((c) => `${modeName(c.mode)}: ${c.from ?? '未登録'} → ${c.to}`).join('\n')

async function needApp(id: string): Promise<Application> {
  const app = await get<Application>('apps', id)
  if (!app) throw new HttpError(404, '申請が見つかりません')
  return fixApp(app)
}

async function saveApp(app: Application): Promise<void> {
  app.updatedAt = now()
  await put('apps', app.id, app)
}

// ---------- ルーティング補助 ----------
function match(path: string[], pattern: string): Record<string, string> | null {
  const p = pattern.split('/')
  if (p.length !== path.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(path[i])
    else if (p[i] !== path[i]) return null
  }
  return params
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

export async function handleApi(request: Request): Promise<Response> {
  try {
    return await route(request)
  } catch (e) {
    const p = new URL(request.url).pathname
    if (request.method === 'GET' && (p === '/api/auth/login' || p === '/api/auth/callback')) {
      console.error(e)
      return authFail(e instanceof HttpError ? e.message : 'ログインに失敗しました。もう一度お試しください')
    }
    if (e instanceof HttpError) return json({ error: e.message, code: e.code }, e.status)
    console.error(e)
    return json({ error: 'サーバーエラーが発生しました' }, 500)
  }
}

async function route(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const secure = url.protocol === 'https:'
  const path = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean)
  const method = request.method
  const is = (m: string, pattern: string) => (method === m ? match(path, pattern) : null)

  // ===== Discord ログイン =====
  if (is('GET', 'auth/login')) {
    const clientId = process.env.DISCORD_CLIENT_ID
    if (!clientId) throw new HttpError(500, 'DISCORD_CLIENT_ID が未設定です')
    const nonce = crypto.randomUUID()
    const next = url.searchParams.get('next') ?? '/apply'
    const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/apply'
    const state = await signState({ next: safeNext, nonce })
    const auth = new URL('https://discord.com/oauth2/authorize')
    auth.searchParams.set('client_id', clientId)
    auth.searchParams.set('response_type', 'code')
    auth.searchParams.set('scope', 'identify')
    auth.searchParams.set('state', state)
    auth.searchParams.set('redirect_uri', `${siteUrl(request)}/api/auth/callback`)
    const headers = new Headers({ Location: auth.toString() })
    headers.append('Set-Cookie', cookie('kp_oauth', nonce, { secure, maxAge: 600 }))
    return new Response(null, { status: 302, headers })
  }

  if (is('GET', 'auth/callback')) {
    const cookies = parseCookies(request.headers.get('cookie'))
    const code = url.searchParams.get('code')
    const stateParam = url.searchParams.get('state')
    if (url.searchParams.get('error')) {
      throw new HttpError(400, 'Discordでの認証がキャンセルされました')
    }
    const state = stateParam ? await verifyState(stateParam) : null
    if (!code || !state) {
      throw new HttpError(400, 'ログインの有効期限が切れたか、リンクが正しくありません。もう一度お試しください')
    }
    // ログインを始めたブラウザの Cookie が残っている場合だけ、照合する（別のブラウザで戻ってきた場合は通す）
    if (cookies.kp_oauth && !timingSafeEqual(state.nonce, cookies.kp_oauth)) {
      throw new HttpError(400, 'ログインに失敗しました。もう一度お試しください')
    }
    const clientId = process.env.DISCORD_CLIENT_ID
    const clientSecret = process.env.DISCORD_CLIENT_SECRET
    if (!clientId || !clientSecret) throw new HttpError(500, 'Discord の認証設定が未完了です')

    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: `${siteUrl(request)}/api/auth/callback`,
      }),
    })
    if (!tokenRes.ok) throw new HttpError(400, 'Discord での認証に失敗しました')
    const { access_token } = (await tokenRes.json()) as { access_token: string }
    const meRes = await fetch('https://discord.com/api/users/@me', {
      headers: { Authorization: `Bearer ${access_token}` },
    })
    if (!meRes.ok) throw new HttpError(400, 'Discord のユーザー情報を取得できませんでした')
    const d = (await meRes.json()) as {
      id: string
      username: string
      global_name?: string | null
      avatar?: string | null
    }
    const user: SessionUser = {
      id: d.id,
      name: d.global_name || d.username,
      username: d.username,
      avatar: d.avatar ?? null,
    }
    const existing = await get<UserRec>('users', user.id)
    await put('users', user.id, { ...existing, ...user, createdAt: existing?.createdAt ?? now() })

    const next = state.next.startsWith('/') && !state.next.startsWith('//') ? state.next : '/apply'
    const headers = new Headers({ Location: next })
    headers.append('Set-Cookie', await createSessionCookie(user, secure))
    headers.append('Set-Cookie', cookie('kp_oauth', '', { secure, maxAge: 0 }))
    return new Response(null, { status: 302, headers })
  }

  // ===== MWS 上の Bot 用（共有シークレットで認証）=====
  if (path[0] === 'bot') {
    const secret = process.env.BOT_SECRET
    const given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!secret || !timingSafeEqual(given, secret)) throw new HttpError(401, '認証に失敗しました')

    if (is('GET', 'bot/events')) {
      const events = await list<{ id: string; text: string; createdAt: string }>('events')
      events.sort((a, b) => a.id.localeCompare(b.id))
      return json({ events: events.slice(0, 20) })
    }
    if (is('POST', 'bot/ack')) {
      const { ids } = await readBody(request, z.object({ ids: z.array(z.string()).max(50) }))
      await Promise.all(ids.map((id) => del('events', id)))
      return json({ ok: true })
    }
    throw new HttpError(404, 'Not found')
  }

  // ===== スキン（誰でも取得可）=====
  if (is('GET', 'skins')) {
    const names = [
      ...new Set(
        (url.searchParams.get('names') ?? '')
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean),
      ),
    ].slice(0, 60)
    const skins: Record<string, string | null> = {}
    await Promise.all(
      names.map(async (n) => {
        skins[n] = await lookupSkin(n)
      }),
    )
    return json({ skins }, 200, { 'Cache-Control': 'public, max-age=300' })
  }

  // ===== サイトで編集された選手データ（誰でも取得可）=====
  if (is('GET', 'players')) {
    await resetFirstTierDates()
    return json({ records: await loadRecords() }, 200, { 'Cache-Control': 'public, max-age=30' })
  }

  // ===== 国家一覧（誰でも取得可）=====
  if (is('GET', 'nations')) {
    return json({ nations: await list<Nation>('nations') }, 200, { 'Cache-Control': 'public, max-age=30' })
  }

  // ===== ティア更新履歴（誰でも取得可）=====
  if (is('GET', 'players/history')) {
    const name = (url.searchParams.get('name') ?? '').trim()
    if (!name || name.length > 40) throw new HttpError(400, '名前を指定してください')
    return json({ events: await listHistory(name) }, 200, { 'Cache-Control': 'public, max-age=30' })
  }

  // ===== ここから先はログイン必須 =====
  const session = await readSession(request)

  if (is('GET', 'me')) {
    if (!session) {
      return json({ user: null, isAdmin: false, unread: 0, adminPending: 0, needsProfile: false, banned: false } satisfies Me)
    }
    const notices = await list<Notice>('notices', `${session.id}/`)
    const meRec = await get<UserRec>('users', session.id)
    const admin = isAdmin(session.id)
    let adminPending = 0
    if (admin) {
      const [apps, threads, appeals] = await Promise.all([
        listApps(),
        list<SupportThread>('support'),
        list<FraudAppeal>('appeals'),
      ])
      adminPending =
        apps.filter((a) => a.status !== 'done').length +
        threads.filter((t) => t.needsReply).length +
        appeals.length
    }
    return json({
      user: session,
      isAdmin: admin,
      unread: notices.filter((n) => !n.read).length,
      adminPending,
      needsProfile: !meRec?.mcid,
      banned: !!meRec?.banned,
    } satisfies Me)
  }

  if (!session) throw new HttpError(401, 'ログインが必要です')
  const user = session
  if (!is('POST', 'auth/logout') && (await get<UserRec>('users', user.id))?.banned) {
    throw new HttpError(403, 'このアカウントは利用できません', 'banned')
  }
  // ----- プレイ動画・画像・ファイルの添付（任意）-----
  // ファイルそのものを本文で送る。Content-Type は許可形式のみ。独自ヘッダーで CSRF も防ぐ
  if (is('POST', 'applications/mine/evidence')) {
    if (request.headers.get('x-upload') !== '1') throw new HttpError(400, '不正なリクエストです')
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!(type in EVIDENCE_TYPES)) throw new HttpError(415, 'この形式のファイルは添付できません')
    const app = activeOf(await userApps(user.id))
    if (!app) throw new HttpError(404, '進行中の申請がありません')
    if (app.status === 'done') throw new HttpError(409, 'この申請には添付できません')
    const evidence = app.evidence ?? []
    if (evidence.length >= EVIDENCE_MAX_FILES) {
      throw new HttpError(409, `添付できるファイルは${EVIDENCE_MAX_FILES}個までです`)
    }
    const declared = Number(request.headers.get('content-length') ?? 0)
    if (declared > EVIDENCE_MAX_BYTES) throw new HttpError(413, 'ファイルは5MBまでです')
    const buf = await request.arrayBuffer()
    if (buf.byteLength === 0) throw new HttpError(400, 'ファイルが空です')
    if (buf.byteLength > EVIDENCE_MAX_BYTES) throw new HttpError(413, 'ファイルは5MBまでです')
    const name = (url.searchParams.get('name') ?? 'file').replace(/[\\/\r\n"]/g, '_').slice(0, 100) || 'file'
    const id = newId()
    await putBlob('evidence', `${app.id}/${id}`, buf)
    app.evidence = [...evidence, { id, name, type, size: buf.byteLength, createdAt: now() }]
    await saveApp(app)
    await adminEvent(request, `🎥 プレイ動画が添付されました\nMCID: ${app.mcid} / ${app.discordName}\n${name}`)
    return json({ ok: true }, 201)
  }

  if (method !== 'GET' && !request.headers.get('content-type')?.includes('application/json')) {
    throw new HttpError(415, 'JSONで送信してください')
  }

  if (is('POST', 'auth/logout')) {
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', { secure, maxAge: 0 }) })
  }

  // ----- 最初のMCID・地域の登録（ログイン直後に必須）-----
  if (is('POST', 'profile')) {
    const body = await readBody(
      request,
      z.object({ mcid: mcidSchema, region: z.enum(REGIONS, { error: '地域を選択してください' }) }),
    )
    const mcid = body.mcid as string
    const rec = (await get<UserRec>('users', user.id)) ?? {
      id: user.id,
      name: user.name,
      avatar: user.avatar,
      createdAt: now(),
    }
    if (rec.mcid) throw new HttpError(409, 'すでにMCIDが登録されています')
    assertNotFraud(rec, mcid)
    const taken = await get<{ userId?: string; appId?: string }>('mcids', norm(mcid))
    const owner = taken?.userId ?? (taken?.appId ? (await get<Application>('apps', taken.appId))?.userId : undefined)
    if (taken && owner !== user.id) {
      throw new HttpError(409, 'このMCIDはすでに他の人に使われています', 'mcid_taken')
    }
    const check = await checkMcid(mcid)
    if (check === 'not_found') throw new HttpError(422, 'このMCIDは見つかりませんでした。綴りをご確認ください')
    await put('users', user.id, { ...rec, username: user.username ?? rec.username, mcid, region: body.region })
    await put('mcids', norm(mcid), { userId: user.id })
    // すでにティアが登録されている選手のMCIDなら、運営に知らせる（なりすましの確認用）
    const existing = findPlayer(await mergedPlayers(), mcid)
    if (existing && Object.values(existing.tiers).some(Boolean)) {
      await adminEvent(
        request,
        `🔗 登録済み選手のMCIDが連携されました\nMCID: ${mcid} / 地域: ${body.region}\nティア: ${formatTiers(tiersOf(existing))}\nDiscord: ${user.username ? `@${user.username}` : user.name}（ID: ${user.id}）\n本人か心当たりがない場合は、運営パネルの「ユーザー」から連携を解除できます`,
      )
    }
    return json({ ok: true })
  }

  // ----- 不正登録への異議申し立て -----
  if (is('POST', 'appeals')) {
    const b = await readBody(
      request,
      z.object({
        mcid: mcidSchema,
        message: text(2000, '異議申し立ての内容'),
        screenshot: z
          .string()
          .max(APPEAL_SCREENSHOT_MAX_LENGTH, 'スクリーンショットが大きすぎます')
          .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'スクリーンショットは画像を選んでください')
          .optional(),
      }),
    )
    const rec = await get<UserRec>('users', user.id)
    const entry = findFraud(rec, b.mcid as string)
    if (!rec || !entry) throw new HttpError(404, 'このMCIDは不正登録と認定されていません')
    if (entry.appeal) throw new HttpError(409, 'このMCIDの異議申し立ては、すでに受け付けています')
    const id = newId()
    const appeal: FraudAppeal = {
      id,
      userId: user.id,
      userName: user.username ? `@${user.username}` : user.name,
      mcid: entry.mcid,
      message: b.message,
      screenshot: b.screenshot,
      createdAt: now(),
    }
    await put('appeals', id, appeal)
    await put('users', rec.id, { ...rec, fraud: rec.fraud!.map((f) => (f === entry ? { ...f, appeal: 'pending' as const } : f)) })
    await adminEvent(request, `⚖️ 不正登録への異議申し立て\nMCID: ${entry.mcid}\nDiscord: ${appeal.userName}（ID: ${user.id}）`)
    return json({ ok: true }, 201)
  }

  // ----- MCID 照合 -----
  if (is('GET', 'verify')) {
    if (url.searchParams.get('edition') === 'java') {
      const name = (url.searchParams.get('mcid') ?? '').trim()
      const result = await checkJavaMcid(name)
      return json({ result, message: result === 'not_found' ? 'Java EditionのMCIDが見つかりませんでした' : undefined })
    }
    const parsed = mcidSchema.safeParse(url.searchParams.get('mcid'))
    if (!parsed.success) return json({ result: 'not_found', message: parsed.error.issues[0]?.message })
    return json({ result: await checkMcid(parsed.data as string) })
  }

  // ----- ティア申請・昇格試験 -----
  if (is('GET', 'applications/mine')) {
    const rec = await get<UserRec>('users', user.id)
    const apps = await userApps(user.id)
    const active = activeOf(apps)
    const registered = rec?.mcid ? tiersOf(findPlayer(await mergedPlayers(), rec.mcid)) : {}
    return json({
      profile: rec?.mcid && rec.region ? { mcid: rec.mcid, region: normRegion(rec.region) } : null,
      registered,
      active: active ?? null,
      history: apps.filter((a) => a.status === 'done').slice(0, 10),
    } satisfies MyApplications)
  }

  // 新規ティア申請（カテゴリーは複数選択可。登録済みのカテゴリーは申請できない）
  // 審査はプレイ動画（またはキルログ等）と実績の記述で行う。どちらも無い場合は受け付けず、異議申し立てへ誘導する
  if (is('POST', 'apply')) {
    const body = await readBody(
      request,
      z.object({
        mcid: mcidSchema.optional(),
        region: z.enum(REGIONS, { error: '地域を選択してください' }).optional(),
        modes: z
          .array(z.enum(MODE_IDS), { error: 'カテゴリーを選択してください' })
          .min(1, 'カテゴリーを1つ以上選択してください'),
        ...reviewFields,
      }),
    )
    const modes = [...new Set(body.modes)]
    if (activeOf(await userApps(user.id))) {
      throw new HttpError(409, '進行中の申請があります。完了するまで新しい申請はできません')
    }

    const rec = (await get<UserRec>('users', user.id)) ?? {
      id: user.id,
      name: user.name,
      avatar: user.avatar,
      createdAt: now(),
    }
    let mcid = rec.mcid
    let region = rec.region ? normRegion(rec.region) : undefined
    let check: McidCheck = 'exists'
    if (!mcid || !region) {
      if (!body.mcid || !body.region) throw new HttpError(400, 'MCIDと地域を入力してください')
      mcid = body.mcid as string
      region = body.region
      assertNotFraud(rec, mcid)
      const taken = await get<{ userId?: string; appId?: string }>('mcids', norm(mcid))
      const owner = taken?.userId ?? (taken?.appId ? (await get<Application>('apps', taken.appId))?.userId : undefined)
      if (taken && owner !== user.id) throw new HttpError(409, 'このMCIDはすでに他の人に使われています', 'mcid_taken')
      check = await checkMcid(mcid)
      if (check === 'not_found') {
        throw new HttpError(422, 'このMCIDは見つかりませんでした。綴りをご確認ください')
      }
    }

    // すでにティアが登録されているカテゴリーは申請できない
    const have = tiersOf(findPlayer(await mergedPlayers(), mcid))
    const dup = modes.filter((m) => have[m])
    if (dup.length) {
      throw new HttpError(
        409,
        `${dup.map(modeName).join('・')} はすでにティアが登録されています（昇格試験をご利用ください）`,
      )
    }

    const review = await reviewInfo(body)
    const app: Application = {
      id: newId(),
      kind: 'tier',
      modes,
      method: null,
      tiersAtSubmit: have,
      userId: user.id,
      discordName: user.name,
      discordHandle: user.username ?? rec.username,
      mcid,
      region,
      verified: check === 'exists' ? 'exists' : 'unknown',
      status: 'pending',
      testType: null,
      evidence: [],
      links: body.links,
      achievements: body.achievements,
      via: review.via,
      javaMcid: review.javaMcid,
      appeals: [],
      appealsRejected: 0,
      createdAt: now(),
      updatedAt: now(),
    }
    await put('apps', app.id, app)
    if (!rec.mcid) {
      await put('users', user.id, { ...rec, mcid, region })
      await put('mcids', norm(mcid), { userId: user.id })
    }
    const names = modes.map(modeName).join('・')
    await notify(
      user.id,
      review.via === 'objection'
        ? {
            title: '異議申し立てを受け付けました',
            body: `カテゴリー: ${names}\nモデレーターが、あなたのプレイヤー情報を参考に知名度に基づいた強さを審査します。結果は通知でお知らせします。`,
            from: 'システム',
          }
        : {
            title: 'ティア申請を受け付けました',
            body: `MCID: ${mcid} / 地域: ${region}\nカテゴリー: ${names}\n審査員が提出内容（プレイ動画・実績）を確認します。結果は通知でお知らせします。`,
            from: 'システム',
          },
    )
    await adminEvent(request, adminSummary(app, user.id, have, check === 'unknown'))
    return json({ application: app satisfies MyApplication }, 201)
  }

  // 昇格試験: ティアを登録済みのカテゴリーでのみ申請できる。申請された時点で審査が確定し、運営は拒否できない
  // （情報不足からの異議申し立ての場合のみ、運営が棄却できる）
  if (is('POST', 'promotion')) {
    const body = await readBody(
      request,
      z.object({
        mode: z.enum(MODE_IDS, { error: 'カテゴリーを選択してください' }),
        ...reviewFields,
      }),
    )
    const rec = await get<UserRec>('users', user.id)
    if (!rec?.mcid || !rec.region) {
      throw new HttpError(403, '先にティア申請でMCIDを登録してください')
    }
    if (activeOf(await userApps(user.id))) {
      throw new HttpError(409, '進行中の申請があります。完了するまで新しい申請はできません')
    }
    const have = tiersOf(findPlayer(await mergedPlayers(), rec.mcid))
    if (!have[body.mode]) {
      throw new HttpError(403, `${modeName(body.mode)}のティアが登録されていないため、昇格試験は受けられません`)
    }

    const review = await reviewInfo(body)
    const app: Application = {
      id: newId(),
      kind: 'promotion',
      modes: [body.mode],
      method: null,
      tiersAtSubmit: have,
      userId: user.id,
      discordName: user.name,
      discordHandle: user.username ?? rec.username,
      mcid: rec.mcid,
      region: normRegion(rec.region),
      verified: 'exists',
      status: 'pending',
      testType: null,
      evidence: [],
      links: body.links,
      achievements: body.achievements,
      via: review.via,
      javaMcid: review.javaMcid,
      appeals: [],
      appealsRejected: 0,
      createdAt: now(),
      updatedAt: now(),
    }
    await put('apps', app.id, app)
    await notify(
      user.id,
      review.via === 'objection'
        ? {
            title: '異議申し立てを受け付けました',
            body: `対象: ${modeName(body.mode)}\nモデレーターが、あなたのプレイヤー情報を参考に知名度に基づいた強さを審査します。結果は通知でお知らせします。`,
            from: 'システム',
          }
        : {
            title: '昇格試験を受け付けました',
            body: `対象: ${modeName(body.mode)}\n審査員が提出内容（プレイ動画・実績）を確認します。結果に応じてティアが変動します。`,
            from: 'システム',
          },
    )
    await adminEvent(request, adminSummary(app, user.id, have, false))
    return json({ application: app satisfies MyApplication }, 201)
  }

  // ----- 通知 -----
  if (is('GET', 'notifications')) {
    const notices = await list<Notice>('notices', `${user.id}/`)
    notices.sort((a, b) => b.id.localeCompare(a.id))
    return json({ notices: notices.slice(0, 100) })
  }

  if (is('POST', 'notifications/read')) {
    const notices = await list<Notice>('notices', `${user.id}/`)
    await Promise.all(
      notices.filter((n) => !n.read).map((n) => put('notices', `${user.id}/${n.id}`, { ...n, read: true })),
    )
    return json({ ok: true })
  }

  let p = is('POST', 'notifications/:id/reply')
  if (p) {
    const { message } = await readBody(request, z.object({ message: text(1000, '返信内容') }))
    const notice = await get<Notice>('notices', `${user.id}/${p.id}`)
    // サポート経由以外（全体通知・システム通知など）には返信できない
    if (!notice || notice.kind !== 'support' || !notice.threadId) {
      throw new HttpError(403, 'この通知には返信できません')
    }
    const thread = await get<SupportThread>('support', notice.threadId)
    if (!thread || thread.userId !== user.id) throw new HttpError(403, 'この通知には返信できません')
    thread.messages.push({ from: 'user', body: message, createdAt: now() })
    thread.needsReply = true
    thread.updatedAt = now()
    await put('support', thread.id, thread)
    await adminEvent(request, `💬 サポートへの返信\n${user.name}\n${message.slice(0, 300)}`)
    return json({ ok: true })
  }

  // ----- サポート -----
  if (is('POST', 'support')) {
    const { message } = await readBody(request, z.object({ message: text(2000, 'メッセージ') }))
    const thread: SupportThread = {
      id: newId(),
      userId: user.id,
      userName: user.name,
      messages: [{ from: 'user', body: message, createdAt: now() }],
      needsReply: true,
      createdAt: now(),
      updatedAt: now(),
    }
    await put('support', thread.id, thread)
    await adminEvent(request, `🆘 サポートに新着\n${user.name}\n${message.slice(0, 300)}`)
    return json({ ok: true }, 201)
  }

  if (is('GET', 'support')) {
    const threads = (await list<SupportThread>('support')).filter((t) => t.userId === user.id)
    threads.sort((a, b) => b.id.localeCompare(a.id))
    return json({ threads })
  }

  // ===== 管理者専用 =====
  if (path[0] === 'admin') {
    if (!isAdmin(user.id)) throw new HttpError(403, '権限がありません')

    if (is('GET', 'admin/applications')) {
      const [apps, players] = await Promise.all([listApps(), mergedPlayers()])
      apps.sort((a, b) => b.id.localeCompare(a.id))
      return json({
        applications: apps.map((a) => ({ ...a, currentTiers: tiersOf(findPlayer(players, a.mcid)) }) satisfies AdminApplication),
      })
    }

    // 添付ファイルの取得（運営のみ）。形式は許可リストのものだけ。sandbox 付きで配信する
    p = is('GET', 'admin/evidence/:appId/:fileId')
    if (p) {
      const app = await needApp(p.appId)
      const f = (app.evidence ?? []).find((e) => e.id === p!.fileId)
      if (!f) throw new HttpError(404, 'ファイルが見つかりません')
      const data = await getBlob('evidence', `${app.id}/${f.id}`)
      if (!data) throw new HttpError(404, 'ファイルが見つかりません')
      const inline = f.type.startsWith('image/') || f.type.startsWith('video/')
      const total = data.byteLength
      const headers: Record<string, string> = {
        'Content-Type': f.type,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
        'Cache-Control': 'private, max-age=600',
        // iPhone（Safari）の動画再生には Range（部分取得）への対応が必須
        'Accept-Ranges': 'bytes',
      }
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '')
      if (range && (range[1] !== '' || range[2] !== '')) {
        const start = range[1] === '' ? Math.max(0, total - Number(range[2])) : Number(range[1])
        const last = range[1] === '' || range[2] === '' ? total - 1 : Math.min(Number(range[2]), total - 1)
        if (start >= total || last < start) {
          return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } })
        }
        return new Response(data.slice(start, last + 1), {
          status: 206,
          headers: { ...headers, 'Content-Range': `bytes ${start}-${last}/${total}`, 'Content-Length': String(last - start + 1) },
        })
      }
      return new Response(data, { headers: { ...headers, 'Content-Length': String(total) } })
    }

    // 新規ティア申請の受理: 登録するカテゴリーとティアを選んで適用する
    p = is('POST', 'admin/applications/:id/register')
    if (p) {
      const { entries } = await readBody(
        request,
        z.object({
          entries: z
            .array(z.object({ mode: z.enum(MODE_IDS), tier: z.enum(TIER_CODES) }))
            .min(1, '登録するティアを選択してください'),
        }),
      )
      const app = await needApp(p.id)
      if (app.kind !== 'tier' || app.status === 'done') {
        throw new HttpError(409, '審査待ちの新規ティア申請のみ受理できます')
      }
      const seen = new Set<ModeId>()
      for (const e of entries) {
        if (!app.modes.includes(e.mode)) throw new HttpError(400, `${modeName(e.mode)}は申請されたカテゴリーではありません`)
        if (seen.has(e.mode)) throw new HttpError(400, 'カテゴリーが重複しています')
        seen.add(e.mode)
      }
      const changes = await applyTierChanges(
        app.mcid,
        app.region,
        Object.fromEntries(entries.map((e) => [e.mode, e.tier])) as TierMap,
        { discord: app.discordHandle ?? app.discordName },
      )
      app.status = 'done'
      app.result = { outcome: 'register', changes }
      await saveApp(app)
      await notify(
        app.userId,
        app.via === 'objection'
          ? {
              title: '異議申し立てが認められました',
              body: `審査の結果、ティアが登録されました。\n${formatChanges(changes)}\nランキングに反映されます。`,
            }
          : {
              title: 'ティアが登録されました',
              body: `${formatChanges(changes)}\nランキングに反映されます。`,
            },
      )
      return json({ ok: true })
    }

    // 棄却: 審査に必要な要素を確認できなかった場合（昇格試験は異議申し立てのみ棄却できる）
    p = is('POST', 'admin/applications/:id/reject')
    if (p) {
      const { note } = await readBody(request, z.object({ note: z.string().trim().max(1000).default('') }))
      const app = await needApp(p.id)
      if (app.status === 'done') throw new HttpError(409, 'この申請はすでに完了しています')
      if (app.kind === 'promotion' && app.via !== 'objection') {
        throw new HttpError(409, '昇格試験は棄却できません（昇格・降格・変動なしから選んでください）')
      }
      app.status = 'done'
      app.result = { outcome: 'reject', reason: note || undefined, changes: [] }
      await saveApp(app)
      await notify(app.userId, {
        title: app.via === 'objection' ? '異議申し立てが棄却されました' : 'ティア申請を受け付けられませんでした',
        body: `十分な要素が確認できなかったため、今回は受け付けられませんでした。${note ? `\n備考：${note}` : ''}\n結果に不満がある場合は、サポートメニューから運営に問い合わせてください。`,
      })
      return json({ ok: true })
    }

    // 昇格試験の結果: 昇格 / 変動なし / 降格
    p = is('POST', 'admin/applications/:id/promotion-result')
    if (p) {
      const body = await readBody(
        request,
        z.object({
          outcome: z.enum(['promote', 'keep', 'demote']),
          reason: text(1000, '理由'),
          modes: z.array(z.enum(MODE_IDS)).default([]),
          tier: z.enum(TIER_CODES).optional(),
        }),
      )
      const app = await needApp(p.id)
      if (app.kind !== 'promotion' || app.status === 'done') {
        throw new HttpError(409, '審査待ちの昇格試験のみ結果を入力できます')
      }
      let changes: TierChange[] = []
      if (body.outcome === 'keep') {
        await recordKeep(app.mcid, app.modes, tiersOf(findPlayer(await mergedPlayers(), app.mcid)))
      } else {
        const modes = [...new Set(body.modes)]
        if (modes.length === 0) throw new HttpError(400, '変動させるカテゴリーを選択してください')
        if (!body.tier) throw new HttpError(400, 'ティアを選択してください')
        const to = body.tier
        const have = tiersOf(findPlayer(await mergedPlayers(), app.mcid))
        for (const m of modes) {
          const cur = have[m]
          if (!cur) throw new HttpError(400, `${modeName(m)}のティアが登録されていません`)
          const ok = body.outcome === 'promote' ? rankIndex(to) < rankIndex(cur) : rankIndex(to) > rankIndex(cur)
          if (!ok) {
            throw new HttpError(
              400,
              `${modeName(m)}: 現在の${cur}より${body.outcome === 'promote' ? '高い' : '低い'}ティアを選んでください`,
            )
          }
        }
        changes = await applyTierChanges(
          app.mcid,
          app.region,
          Object.fromEntries(modes.map((m) => [m, to])) as TierMap,
          { discord: app.discordHandle ?? app.discordName },
        )
      }
      app.status = 'done'
      app.result = { outcome: body.outcome, reason: body.reason, changes }
      await saveApp(app)
      const label = { promote: '昇格', keep: '変動なし', demote: '降格' }[body.outcome]
      // 異議申し立てからの審査では、棄却以外のすべての通知で「異議が認められた」ことを伝える
      await notify(app.userId, {
        title: app.via === 'objection' ? `異議申し立てが認められました（${label}）` : `昇格試験の結果：${label}`,
        body: `${app.via === 'objection' ? '異議申し立てが認められ、審査を行いました。\n' : ''}理由：${body.reason}${changes.length ? `\n${formatChanges(changes)}` : ''}`,
      })
      return json({ ok: true })
    }

    // Discord通知の状態確認・テスト送信
    if (is('GET', 'admin/dm-status')) {
      return json({ status: await get<DmStatus>('history', '_dm-status') })
    }
    if (is('POST', 'admin/test-dm')) {
      const ok = await sendAdminDm('✅ テスト通知です。このメッセージが届いていれば、DM通知は正常に動いています。')
      return json({ ok, status: await get<DmStatus>('history', '_dm-status') })
    }

    // ----- 国家の追加・編集・削除 -----
    if (is('GET', 'admin/nations')) {
      return json({ nations: await list<Nation>('nations') })
    }
    if (is('POST', 'admin/nations/save')) {
      const b = await readBody(
        request,
        z.object({
          id: z.string().max(40).optional(),
          name: text(30, '国名'),
          flag: z
            .string()
            .max(NATION_FLAG_MAX_LENGTH, '国旗の画像が大きすぎます')
            .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, '国旗の画像を選んでください'),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'アバターカラーが正しくありません'),
          link: z.string().trim().max(500).regex(/^https?:\/\/\S+$/, 'リンクは http:// か https:// で始まる URL にしてください'),
          members: z.array(z.string().max(40)).min(1, 'メンバーを選んでください').max(500),
        }),
      )
      const nations = await list<Nation>('nations')
      if (b.id && !nations.some((n) => n.id === b.id)) throw new HttpError(404, '国家が見つかりません')
      const others = nations.filter((n) => n.id !== b.id)
      if (others.some((n) => norm(n.name) === norm(b.name))) throw new HttpError(409, '同じ国名がすでにあります')
      const players = await mergedPlayers()
      const before = nations.find((n) => n.id === b.id)?.members ?? []
      const members = [...new Set(b.members.map((m) => {
        const found = findPlayer(players, m)?.name ?? before.find((x) => norm(x) === norm(m))
        if (!found) throw new HttpError(400, `${m} は登録されていない選手です`)
        const taken = nationOf(others, found)
        if (taken) throw new HttpError(409, `${found} はすでに${taken.name}に所属しています`)
        return found
      }))]
      const id = b.id ?? newId()
      await put('nations', id, { id, name: b.name, flag: b.flag, color: b.color, link: b.link, members } satisfies Nation)
      return json({ ok: true })
    }
    if (is('POST', 'admin/nations/remove')) {
      const { id } = await readBody(request, z.object({ id: z.string().min(1).max(40) }))
      await del('nations', id)
      return json({ ok: true })
    }

    // ----- 選手データの編集（サイトから直接）-----
    if (is('GET', 'admin/players')) {
      const records = await loadRecords()
      const siteKeys = new Set(records.map((r) => norm(r.name)))
      return json({
        players: mergeInputs(records).map((p) => ({ ...p, source: siteKeys.has(norm(p.name)) ? 'site' : 'code' })),
      })
    }

    if (is('POST', 'admin/players/save')) {
      const b = await readBody(
        request,
        z.object({
          name: mcidSchema,
          region: z.enum(REGIONS),
          overall: z.enum(TIER_CODES).nullable(), // null = 各モードの最高ティアから自動
          tiers: z.array(z.object({ mode: z.enum(MODE_IDS), tier: z.enum(TIER_CODES) })).max(MODE_IDS.length),
          war: z.object({ invasions: z.number().int().min(0).max(99999), tier: z.enum(TIER_CODES) }),
          discord: z.string().trim().max(40).optional(),
          firstTierAt: z.string().trim().max(40).optional(),
        }),
      )
      const name = b.name as string
      const existing = findPlayer(await mergedPlayers(), name)
      const tiers: PlayerRecord['tiers'] = {}
      for (const e of b.tiers) {
        const prev = existing?.tiers[e.mode]
        tiers[e.mode] = { tier: e.tier, wins: prev?.wins ?? 0, losses: prev?.losses ?? 0 }
      }
      const firstTier = b.firstTierAt ? new Date(b.firstTierAt) : null
      await savePlayer(
        {
          name: existing?.name ?? name,
          region: b.region,
          overall: b.overall ?? bestTier(tiers),
          overallAuto: b.overall === null,
          tiers,
          war: b.war,
          discord: b.discord || undefined,
          firstTierAt: firstTier && !Number.isNaN(firstTier.getTime()) ? firstTier.toISOString() : existing?.firstTierAt,
        },
        existing,
      )
      return json({ ok: true })
    }

    if (is('POST', 'admin/players/remove')) {
      const { name } = await readBody(request, z.object({ name: z.string().trim().min(1).max(40) }))
      await removePlayer(name, PLAYER_INPUTS.some((p) => norm(p.name) === norm(name)))
      return json({ ok: true })
    }

    if (is('GET', 'admin/users')) {
      const [users, players] = await Promise.all([list<UserRec>('users'), mergedPlayers()])
      users.sort((x, y) => y.createdAt.localeCompare(x.createdAt))
      return json({
        users: users.map((u) => ({
          id: u.id,
          name: u.name,
          username: u.username,
          mcid: u.mcid,
          region: u.region ? normRegion(u.region) : undefined,
          banned: !!u.banned,
          createdAt: u.createdAt,
          isAdmin: isAdmin(u.id),
          // 登録済みの選手のMCIDなら、そのティア（なりすましの確認用）
          playerTiers: u.mcid ? tiersOf(findPlayer(players, u.mcid)) : {},
        })),
      })
    }

    // MCIDの連携を解除する（ティアのデータは消えない。本人が正しいMCIDを登録し直せる）
    p = is('POST', 'admin/users/:id/unlink')
    if (p) {
      const { reason, detail } = await readBody(
        request,
        z.object({
          reason: z.enum(['fraud', 'other'], { error: '理由を選択してください' }),
          detail: z.string().trim().max(1000).default(''),
        }),
      )
      const rec = await get<UserRec>('users', p.id)
      if (!rec) throw new HttpError(404, 'ユーザーが見つかりません')
      if (!rec.mcid) throw new HttpError(409, 'MCIDは連携されていません')
      const idx = await get<{ userId?: string }>('mcids', norm(rec.mcid))
      if (idx?.userId === rec.id || !idx?.userId) await del('mcids', norm(rec.mcid))

      let fraud = rec.fraud
      if (reason === 'fraud') {
        const player = findPlayer(await mergedPlayers(), rec.mcid)
        if (player?.discord) await put('players', norm(player.name), { ...player, discord: undefined })
        fraud = [
          ...(rec.fraud ?? []).filter((f) => norm(f.mcid) !== norm(rec.mcid!)),
          { mcid: rec.mcid, region: rec.region, at: now(), removedDiscord: player?.discord },
        ]
      }
      await put('users', rec.id, { ...rec, fraud, mcid: undefined, region: undefined })
      await notify(rec.id, {
        title: 'MCIDの連携が解除されました',
        body: [
          `運営がMCID「${rec.mcid}」の連携を解除しました。`,
          `理由: ${reason === 'fraud' ? '不正登録' : 'その他'}`,
          ...(detail ? [detail] : []),
          reason === 'fraud'
            ? 'このMCIDは登録できません。異議がある場合は、MCIDの登録画面でこのMCIDを入力すると異議申し立てができます。'
            : '正しいMCIDと地域をもう一度登録してください。心当たりがない場合は、サポートからお問い合わせください。',
        ].join('\n'),
      })
      return json({ ok: true })
    }

    // ----- 不正登録への異議申し立ての対応 -----
    if (is('GET', 'admin/appeals')) {
      const appeals = await list<FraudAppeal>('appeals')
      appeals.sort((a, b) => a.id.localeCompare(b.id))
      return json({ appeals })
    }
    p = is('POST', 'admin/appeals/:id/decide')
    if (p) {
      const { accept } = await readBody(request, z.object({ accept: z.boolean() }))
      const appeal = await get<FraudAppeal>('appeals', p.id)
      if (!appeal) throw new HttpError(404, '異議申し立てが見つかりません')
      const rec = await get<UserRec>('users', appeal.userId)
      if (!rec) throw new HttpError(404, 'ユーザーが見つかりません')
      const entry = findFraud(rec, appeal.mcid)
      if (!entry) throw new HttpError(409, '対象の不正登録の記録がありません')

      if (accept) {
        const idx = await get<{ userId?: string }>('mcids', norm(entry.mcid))
        if (idx?.userId && idx.userId !== rec.id) {
          throw new HttpError(409, 'このMCIDは別のユーザーが登録しています。先にそのユーザーの連携を解除してください')
        }
        // 別のMCIDを登録し直していた場合は、その紐づけを外してから元に戻す
        if (rec.mcid && norm(rec.mcid) !== norm(entry.mcid)) await del('mcids', norm(rec.mcid))
        await put('mcids', norm(entry.mcid), { userId: rec.id })
        await put('users', rec.id, {
          ...rec,
          mcid: entry.mcid,
          region: entry.region ?? rec.region ?? 'AS',
          fraud: rec.fraud!.filter((f) => f !== entry),
        })
        const player = findPlayer(await mergedPlayers(), entry.mcid)
        if (player && !player.discord && entry.removedDiscord) {
          await put('players', norm(player.name), { ...player, discord: entry.removedDiscord })
        }
        await notify(rec.id, {
          title: '異議申し立てが承認されました',
          body: `異議申し立てが承認され、MCIDの連携を「${entry.mcid}」に戻しました。`,
        })
      } else {
        await put('users', rec.id, { ...rec, fraud: rec.fraud!.map((f) => (f === entry ? { ...f, appeal: 'rejected' as const } : f)) })
        await notify(rec.id, {
          title: '異議申し立てが棄却されました',
          body: `MCID「${entry.mcid}」への異議申し立ては棄却されました。`,
        })
      }
      await del('appeals', appeal.id)
      return json({ ok: true })
    }

    // BAN / BAN解除
    p = is('POST', 'admin/users/:id/ban')
    if (p) {
      const { banned } = await readBody(request, z.object({ banned: z.boolean() }))
      if (isAdmin(p.id)) throw new HttpError(400, '運営のアカウントはBANできません')
      const rec = await get<UserRec>('users', p.id)
      if (!rec) throw new HttpError(404, 'ユーザーが見つかりません')
      await put('users', rec.id, { ...rec, banned })
      return json({ ok: true })
    }

    if (is('POST', 'admin/notify')) {
      const { userId, title, body } = await readBody(
        request,
        z.object({
          userId: z.string().nullable(), // null = 全員
          title: text(100, 'タイトル'),
          body: text(2000, '本文'),
        }),
      )
      const targets = userId
        ? [userId]
        : (await list<{ id: string }>('users')).map((u) => u.id)
      if (userId && !(await get('users', userId))) throw new HttpError(404, 'ユーザーが見つかりません')
      await Promise.all(
        targets.map((id) =>
          notify(id, { title, body, kind: userId ? 'system' : 'broadcast', from: userId ? '運営' : 'お知らせ' }),
        ),
      )
      return json({ sent: targets.length })
    }

    if (is('GET', 'admin/support')) {
      const threads = await list<SupportThread>('support')
      threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return json({ threads })
    }

    p = is('POST', 'admin/support/:id/reply')
    if (p) {
      const { message } = await readBody(request, z.object({ message: text(2000, '返信内容') }))
      const thread = await get<SupportThread>('support', p.id)
      if (!thread) throw new HttpError(404, 'メッセージが見つかりません')
      thread.messages.push({ from: 'staff', body: message, createdAt: now() })
      thread.needsReply = false
      thread.updatedAt = now()
      await put('support', thread.id, thread)
      // 送り主は個人名ではなく「サポートチーム」。この通知だけ返信可能
      await notify(thread.userId, {
        title: 'サポートチームからの返信',
        body: message,
        from: 'サポートチーム',
        kind: 'support',
        threadId: thread.id,
      })
      return json({ ok: true })
    }
  }

  throw new HttpError(404, 'Not found')
}
