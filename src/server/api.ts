// /api/* の全ハンドラ（サーバー専用）。TanStack Start の splat ルートから呼ばれる。
import { z } from 'zod'
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_FILES,
  EVIDENCE_MAX_LINKS,
  EVIDENCE_TYPES,
  REGIONS,
  TEST_SERVER,
  type Appeal,
  type Application,
  type Me,
  type MyApplication,
  type Notice,
  type SupportThread,
} from '@/lib/types'
import {
  SESSION_COOKIE,
  cookie,
  createSessionCookie,
  parseCookies,
  readSession,
  type SessionUser,
} from './session'
import { del, get, getBlob, list, newId, put, putBlob } from './store'

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const now = () => new Date().toISOString()

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(data, { status, headers })
}

function adminIds(): string[] {
  return (process.env.ADMIN_DISCORD_IDS ?? '1373196654592659553')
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

/** 管理者への通知キュー。MWS 上の Bot が /api/bot/events を取りに来て Discord DM で送る */
async function adminEvent(request: Request, line: string): Promise<void> {
  const id = newId()
  await put('events', id, {
    id,
    text: `${line}\n${siteUrl(request)}/admin`,
    createdAt: now(),
  })
}

async function needApp(id: string): Promise<Application> {
  const app = await get<Application>('apps', id)
  if (!app) throw new HttpError(404, '申請が見つかりません')
  return app
}

async function saveApp(app: Application): Promise<void> {
  app.updatedAt = now()
  await put('apps', app.id, app)
}

function canAppeal(app: Application): boolean {
  return (
    app.status === 'interrupted' &&
    app.appealsRejected < 2 &&
    !app.appeals.some((a) => a.status === 'pending')
  )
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
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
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
    const state = crypto.randomUUID()
    const next = url.searchParams.get('next') ?? '/apply'
    const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/apply'
    const auth = new URL('https://discord.com/oauth2/authorize')
    auth.searchParams.set('client_id', clientId)
    auth.searchParams.set('response_type', 'code')
    auth.searchParams.set('scope', 'identify')
    auth.searchParams.set('state', state)
    auth.searchParams.set('redirect_uri', `${siteUrl(request)}/api/auth/callback`)
    const headers = new Headers({ Location: auth.toString() })
    headers.append('Set-Cookie', cookie('kp_oauth', state, { secure, maxAge: 600 }))
    headers.append('Set-Cookie', cookie('kp_next', safeNext, { secure, maxAge: 600 }))
    return new Response(null, { status: 302, headers })
  }

  if (is('GET', 'auth/callback')) {
    const cookies = parseCookies(request.headers.get('cookie'))
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    if (!code || !state || !cookies.kp_oauth || !timingSafeEqual(state, cookies.kp_oauth)) {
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
      avatar: d.avatar ?? null,
    }
    const existing = await get<{ createdAt: string }>('users', user.id)
    await put('users', user.id, { ...user, createdAt: existing?.createdAt ?? now() })

    const next = cookies.kp_next?.startsWith('/') && !cookies.kp_next.startsWith('//') ? cookies.kp_next : '/apply'
    const headers = new Headers({ Location: next })
    headers.append('Set-Cookie', await createSessionCookie(user, secure))
    headers.append('Set-Cookie', cookie('kp_oauth', '', { secure, maxAge: 0 }))
    headers.append('Set-Cookie', cookie('kp_next', '', { secure, maxAge: 0 }))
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

  // ===== ここから先はログイン必須 =====
  const session = await readSession(request)

  if (is('GET', 'me')) {
    if (!session) {
      return json({ user: null, isAdmin: false, unread: 0, adminPending: 0 } satisfies Me)
    }
    const notices = await list<Notice>('notices', `${session.id}/`)
    const admin = isAdmin(session.id)
    let adminPending = 0
    if (admin) {
      const [apps, threads] = await Promise.all([
        list<Application>('apps'),
        list<SupportThread>('support'),
      ])
      adminPending =
        apps.filter((a) => a.status === 'pending' || a.appeals.some((x) => x.status === 'pending')).length +
        threads.filter((t) => t.needsReply).length
    }
    return json({
      user: session,
      isAdmin: admin,
      unread: notices.filter((n) => !n.read).length,
      adminPending,
    } satisfies Me)
  }

  if (!session) throw new HttpError(401, 'ログインが必要です')
  const user = session
  // ----- プレイ動画・画像・ファイルの添付（任意）-----
  // ファイルそのものを本文で送る。Content-Type は許可形式のみ。独自ヘッダーで CSRF も防ぐ
  if (is('POST', 'applications/mine/evidence')) {
    if (request.headers.get('x-upload') !== '1') throw new HttpError(400, '不正なリクエストです')
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!(type in EVIDENCE_TYPES)) throw new HttpError(415, 'この形式のファイルは添付できません')
    const app = (await list<Application>('apps')).find((a) => a.userId === user.id)
    if (!app) throw new HttpError(404, '先にティア申請をしてください')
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

  // ----- MCID 照合 -----
  if (is('GET', 'verify')) {
    const parsed = mcidSchema.safeParse(url.searchParams.get('mcid'))
    if (!parsed.success) return json({ result: 'not_found', message: parsed.error.issues[0]?.message })
    return json({ result: await checkMcid(parsed.data as string) })
  }

  // ----- ティア申請 -----
  if (is('GET', 'applications/mine')) {
    const apps = await list<Application>('apps')
    const mine = apps.find((a) => a.userId === user.id)
    if (!mine) return json({ application: null })
    return json({ application: { ...mine, canAppeal: canAppeal(mine) } satisfies MyApplication })
  }

  if (is('POST', 'apply')) {
    const body = await readBody(
      request,
      z.object({
        mcid: mcidSchema,
        region: z.enum(REGIONS, { error: '地域を選択してください' }),
        links: z.array(linkSchema).max(EVIDENCE_MAX_LINKS, `動画リンクは${EVIDENCE_MAX_LINKS}個までです`).default([]),
      }),
    )
    const mcid = body.mcid as string
    const apps = await list<Application>('apps')
    if (apps.some((a) => a.userId === user.id)) throw new HttpError(409, 'すでに申請済みです')
    const mcidKey = mcid.toLowerCase().replace(/ /g, '_')
    if (await get('mcids', mcidKey)) throw new HttpError(409, 'このMCIDはすでに申請されています')

    const check = await checkMcid(mcid)
    if (check === 'not_found') {
      throw new HttpError(422, 'このMCIDは見つかりませんでした。綴りをご確認ください')
    }
    const app: Application = {
      id: newId(),
      userId: user.id,
      discordName: user.name,
      mcid,
      region: body.region,
      verified: check === 'exists' ? 'exists' : 'unknown',
      status: 'pending',
      testType: null,
      evidence: [],
      links: body.links,
      appeals: [],
      appealsRejected: 0,
      createdAt: now(),
      updatedAt: now(),
    }
    await put('apps', app.id, app)
    await put('mcids', mcidKey, { appId: app.id })
    await notify(user.id, {
      title: 'ティア申請を受け付けました',
      body: `MCID: ${mcid} / 地域: ${app.region}\n運営がテストを開始するまでお待ちください。`,
      from: 'システム',
    })
    await adminEvent(
      request,
      `📝 新しいティア申請${body.links.length ? '（動画リンクあり）' : ''}\nMCID: ${mcid} / 地域: ${app.region}\nDiscord: ${user.name}${check === 'unknown' ? '\n⚠️ MCIDを自動照合できませんでした。確認してください' : ''}`,
    )
    return json({ application: { ...app, canAppeal: false } satisfies MyApplication }, 201)
  }

  if (is('POST', 'appeal')) {
    const { message } = await readBody(request, z.object({ message: text(1000, '異議申し立ての内容') }))
    const apps = await list<Application>('apps')
    const app = apps.find((a) => a.userId === user.id)
    if (!app || !canAppeal(app)) throw new HttpError(403, '現在、異議申し立てはできません')
    app.appeals.push({ message, createdAt: now(), status: 'pending' })
    await saveApp(app)
    await adminEvent(request, `⚖️ 異議申し立て\nMCID: ${app.mcid} / ${app.discordName}\n${message.slice(0, 300)}`)
    return json({ ok: true })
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
      const apps = await list<Application>('apps')
      apps.sort((a, b) => b.id.localeCompare(a.id))
      return json({ applications: apps })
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
      return new Response(data, {
        headers: {
          'Content-Type': f.type,
          'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'Cache-Control': 'private, no-store',
        },
      })
    }

    p = is('POST', 'admin/applications/:id/start')
    if (p) {
      const { type } = await readBody(request, z.object({ type: z.enum(['skip', 'server']) }))
      const app = await needApp(p.id)
      if (app.status !== 'pending') throw new HttpError(409, 'この申請はテストを開始できる状態ではありません')
      app.status = 'testing'
      app.testType = type
      await saveApp(app)
      await notify(
        app.userId,
        type === 'skip'
          ? {
              title: 'テストが免除されました（飛び級）',
              body: '運営の判断により、テストなしでティアを振り分けます。ティアが決まり次第ランキングに反映されます。',
            }
          : {
              title: 'テストを開始します',
              body: `テスト用サーバーに参加してください。\nアドレス: ${TEST_SERVER.address}\nポート: ${TEST_SERVER.port}\n（統合版）`,
            },
      )
      return json({ ok: true })
    }

    p = is('POST', 'admin/applications/:id/interrupt')
    if (p) {
      const { reason } = await readBody(request, z.object({ reason: text(1000, '理由') }))
      const app = await needApp(p.id)
      if (app.status !== 'pending' && app.status !== 'testing') {
        throw new HttpError(409, 'この申請は中断できる状態ではありません')
      }
      app.status = 'interrupted'
      app.interruptReason = reason
      await saveApp(app)
      await notify(app.userId, { title: 'テストを受け付けられませんでした', body: `理由：${reason}` })
      return json({ ok: true })
    }

    p = is('POST', 'admin/applications/:id/done')
    if (p) {
      const app = await needApp(p.id)
      if (app.status !== 'testing') throw new HttpError(409, 'テスト中の申請のみ完了にできます')
      app.status = 'done'
      await saveApp(app)
      await notify(app.userId, { title: 'テストが完了しました', body: '結果は運営がティアに反映します。' })
      return json({ ok: true })
    }

    p = is('POST', 'admin/applications/:id/appeal')
    if (p) {
      const { decision, reason } = await readBody(
        request,
        z.object({ decision: z.enum(['accept', 'reject']), reason: text(1000, '理由') }),
      )
      const app = await needApp(p.id)
      const appeal: Appeal | undefined = app.appeals[app.appeals.length - 1]
      if (!appeal || appeal.status !== 'pending') throw new HttpError(409, '審査待ちの異議申し立てがありません')
      appeal.reply = reason
      appeal.decidedAt = now()
      if (decision === 'accept') {
        appeal.status = 'accepted'
        app.status = 'pending' // テスト待ちに戻す
        app.interruptReason = undefined
        await saveApp(app)
        await notify(app.userId, { title: '異議申し立てを受理しました', body: `理由：${reason}\n運営がテストを再開します。` })
      } else {
        appeal.status = 'rejected'
        app.appealsRejected += 1
        await saveApp(app)
        await notify(app.userId, {
          title: '異議申し立てを拒否しました',
          body: `理由：${reason}\n${app.appealsRejected >= 2 ? 'これ以上、異議申し立てはできません。' : '再度、異議申し立てを行うことができます。'}`,
        })
      }
      return json({ ok: true })
    }

    if (is('GET', 'admin/users')) {
      const users = await list<{ id: string; name: string }>('users')
      return json({ users: users.map((u) => ({ id: u.id, name: u.name })) })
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
