// Discord ログイン後のセッション。署名付き Cookie（HMAC-SHA256）で保持する。
const enc = new TextEncoder()
const dec = new TextDecoder()

export const SESSION_COOKIE = 'kp_session'
export const SESSION_DAYS = 30

/** name = 表示名 / username = @ の付くDiscord ID（例: newpartyjam） */
export type SessionUser = { id: string; name: string; username?: string; avatar: string | null }
type Payload = SessionUser & { exp: number }

function secret(): string {
  const s = process.env.SESSION_SECRET
  if (!s || s.length < 32) throw new Error('SESSION_SECRET（32文字以上）が未設定です')
  return s
}

function toB64u(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64u(str: string): Uint8Array {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

export function cookie(
  name: string,
  value: string,
  opts: { secure: boolean; maxAge: number },
): string {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${opts.maxAge}${opts.secure ? '; Secure' : ''}`
}

export async function createSessionCookie(user: SessionUser, secure: boolean): Promise<string> {
  const payload: Payload = { ...user, exp: Date.now() + SESSION_DAYS * 86400_000 }
  const body = toB64u(enc.encode(JSON.stringify(payload)))
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(body)))
  return cookie(SESSION_COOKIE, `${body}.${toB64u(sig)}`, { secure, maxAge: SESSION_DAYS * 86400 })
}

export async function readSession(request: Request): Promise<SessionUser | null> {
  const raw = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE]
  if (!raw) return null
  const [body, sig] = raw.split('.')
  if (!body || !sig) return null
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(),
      fromB64u(sig),
      enc.encode(body),
    )
    if (!ok) return null
    const p = JSON.parse(dec.decode(fromB64u(body))) as Payload
    if (typeof p.exp !== 'number' || p.exp < Date.now()) return null
    return { id: p.id, name: p.name, username: p.username, avatar: p.avatar }
  } catch {
    return null
  }
}

/**
 * OAuth の state。Cookie に頼らず、署名付きの値にして Discord との往復で持ち回る。
 * （ログインを始めたブラウザと、Discord から戻ってくるブラウザが違うスマホでも失敗しないようにするため）
 */
export async function signState(data: { next: string; nonce: string }): Promise<string> {
  const body = toB64u(enc.encode(JSON.stringify({ ...data, exp: Date.now() + 10 * 60_000 })))
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(body)))
  return `${body}.${toB64u(sig)}`
}

export async function verifyState(token: string): Promise<{ next: string; nonce: string } | null> {
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(), fromB64u(sig), enc.encode(body))
    if (!ok) return null
    const p = JSON.parse(dec.decode(fromB64u(body))) as { next: string; nonce: string; exp: number }
    if (typeof p.exp !== 'number' || p.exp < Date.now()) return null
    return { next: p.next, nonce: p.nonce }
  } catch {
    return null
  }
}
