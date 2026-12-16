import { useCallback, useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'

import { STATUS_LABEL, changesText, modeName } from '@/components/apply-page'
import { LoginRequired, PortalShell } from '@/components/portal-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { MODES, TIER_CODES, type ModeId, type PlayerInput, type TierCode } from '@/data/rankings'
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import type { AdminApplication, SupportThread, TierMap } from '@/lib/types'

export function AdminPage() {
  const { me, loading, refresh } = useMe()
  return (
    <PortalShell title="運営パネル">
      {loading ? (
        <p role="status">読み込み中…</p>
      ) : !me.user ? (
        <LoginRequired next="/admin" />
      ) : !me.isAdmin ? (
        <p role="alert">このページは運営のみ閲覧できます。</p>
      ) : (
        <Tabs defaultValue="apps">
          <TabsList>
            <TabsTrigger value="apps">申請・昇格試験</TabsTrigger>
            <TabsTrigger value="players">選手データ</TabsTrigger>
            <TabsTrigger value="support">サポート</TabsTrigger>
            <TabsTrigger value="notify">通知を送る</TabsTrigger>
          </TabsList>
          <TabsContent value="apps">
            <Applications onChanged={refresh} />
          </TabsContent>
          <TabsContent value="players">
            <PlayersTab />
          </TabsContent>
          <TabsContent value="support">
            <Support onChanged={refresh} />
          </TabsContent>
          <TabsContent value="notify">
            <NotifyForm />
          </TabsContent>
        </Tabs>
      )}
    </PortalShell>
  )
}

/** 理由・本文を入力して送信する共通ダイアログ */
function TextDialog(props: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description: string
  label: string
  submitLabel: string
  onSubmit: (text: string) => Promise<void>
}) {
  const [value, setValue] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      await props.onSubmit(value)
      setValue('')
      props.onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{props.title}</DialogTitle>
            <DialogDescription>{props.description}</DialogDescription>
          </DialogHeader>
          <Label htmlFor="dlg-text">{props.label}</Label>
          <Textarea id="dlg-text" value={value} maxLength={2000} required onChange={(e) => setValue(e.target.value)} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => props.onOpenChange(false)}>
              キャンセル
            </Button>
            <Button type="submit" disabled={pending || !value.trim()}>
              {props.submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** 提出されたプレイ動画・画像・ファイル・リンクを運営が確認する */
function EvidenceReview({ app }: { app: Application }) {
  const files = app.evidence ?? []
  const links = app.links ?? []
  if (files.length === 0 && links.length === 0) return null
  const src = (id: string) => `/api/admin/evidence/${encodeURIComponent(app.id)}/${encodeURIComponent(id)}`
  return (
    <div className="mt-2 grid gap-3 rounded-md border border-sky-500/40 p-3">
      <p className="text-xs font-medium text-sky-400">提出されたプレイ動画（本人のものか確認してください）</p>
      {links.map((l) => (
        <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary underline">
          🔗 {l}
        </a>
      ))}
      {files.map((f) => (
        <div key={f.id} className="grid gap-1">
          <span className="text-xs text-muted-foreground">
            {f.name} ・ {(f.size / 1024 / 1024).toFixed(1)}MB
          </span>
          {f.type.startsWith('video/') ? (
            <video src={src(f.id)} controls preload="none" className="max-h-72 w-full rounded-md bg-black" />
          ) : f.type.startsWith('image/') ? (
            <a href={src(f.id)} target="_blank" rel="noopener noreferrer">
              <img src={src(f.id)} alt={f.name} loading="lazy" className="max-h-72 rounded-md" />
            </a>
          ) : (
            <a href={src(f.id)} download={f.name} className="text-primary underline">
              📎 ダウンロード
            </a>
          )}
        </div>
      ))}
    </div>
  )
}

type Action =
  | { kind: 'interrupt'; app: AdminApplication }
  | { kind: 'accept' | 'reject'; app: AdminApplication }
  | { kind: 'start'; app: AdminApplication }
  | { kind: 'register'; app: AdminApplication }
  | { kind: 'result'; outcome: 'promote' | 'keep' | 'demote'; app: AdminApplication }

const tiersText = (t: TierMap) => {
  const parts = MODES.filter((m) => t[m.id]).map((m) => `${m.name} ${t[m.id]}`)
  return parts.length ? parts.join(' / ') : '未登録'
}

function TierSelect({
  id,
  value,
  onChange,
  empty,
}: {
  id?: string
  value: TierCode | ''
  onChange: (v: TierCode | '') => void
  empty?: string
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as TierCode | '')}
      className="h-9 rounded-md border bg-background px-2 text-sm"
    >
      <option value="">{empty ?? '選択してください'}</option>
      {TIER_CODES.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  )
}

/** 新規ティア申請の完了: テスト結果のティアをカテゴリーごとに登録する */
function RegisterDialog({
  app,
  onClose,
  onSubmit,
}: {
  app: AdminApplication | null
  onClose: () => void
  onSubmit: (entries: { mode: ModeId; tier: TierCode }[]) => Promise<void>
}) {
  const [picked, setPicked] = useState<Partial<Record<ModeId, TierCode | ''>>>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const entries = (app?.modes ?? []).flatMap((m) => (picked[m] ? [{ mode: m, tier: picked[m] as TierCode }] : []))

  const submit = async () => {
    setPending(true)
    setError('')
    try {
      await onSubmit(entries)
      setPicked({})
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '登録に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={!!app} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>ティアを登録して完了</DialogTitle>
          <DialogDescription>
            {app?.mcid} のテスト結果を、カテゴリーごとに選んでください。「登録しない」のカテゴリーは登録されません。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {app?.modes.map((m) => (
            <div key={m} className="flex items-center justify-between gap-3">
              <Label htmlFor={`reg-${m}`}>{modeName(m)}</Label>
              <TierSelect
                id={`reg-${m}`}
                value={picked[m] ?? ''}
                empty="登録しない"
                onChange={(v) => setPicked((c) => ({ ...c, [m]: v }))}
              />
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button disabled={pending || entries.length === 0} onClick={() => void submit()}>
            登録して通知
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** 昇格試験の結果入力: 昇格 / 変動なし / 降格 */
function ResultDialog({
  action,
  onClose,
  onSubmit,
}: {
  action: Extract<Action, { kind: 'result' }> | null
  onClose: () => void
  onSubmit: (body: { outcome: string; reason: string; modes: ModeId[]; tier?: TierCode }) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [modes, setModes] = useState<ModeId[] | null>(null)
  const [tier, setTier] = useState<TierCode | ''>('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const app = action?.app
  const outcome = action?.outcome
  const owned = MODES.filter((m) => app?.currentTiers[m.id])
  const chosen = modes ?? app?.modes ?? []
  const label = outcome === 'promote' ? '昇格' : outcome === 'demote' ? '降格' : '変動なし'
  const needsTier = outcome !== 'keep'

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      await onSubmit({
        outcome: outcome!,
        reason,
        modes: needsTier ? chosen : [],
        tier: needsTier && tier ? tier : undefined,
      })
      setReason('')
      setModes(null)
      setTier('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={!!action} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>昇格試験の結果：{label}</DialogTitle>
            <DialogDescription>
              {app?.mcid} の現在のティア：{app ? tiersText(app.currentTiers) : ''}
            </DialogDescription>
          </DialogHeader>

          {needsTier && (
            <>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">{label}するカテゴリー（複数選択可）</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {owned.map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={chosen.includes(m.id)}
                        onChange={() =>
                          setModes(chosen.includes(m.id) ? chosen.filter((x) => x !== m.id) : [...chosen, m.id])
                        }
                      />
                      {m.name}（{app?.currentTiers[m.id]}）
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="res-tier">{label}後のティア</Label>
                <TierSelect id="res-tier" value={tier} onChange={setTier} />
              </div>
            </>
          )}

          <Label htmlFor="res-reason">理由</Label>
          <Textarea id="res-reason" value={reason} maxLength={1000} required onChange={(e) => setReason(e.target.value)} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              キャンセル
            </Button>
            <Button
              type="submit"
              disabled={pending || !reason.trim() || (needsTier && (chosen.length === 0 || !tier))}
            >
              送信して通知
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Applications({ onChanged }: { onChanged: () => Promise<void> }) {
  const [apps, setApps] = useState<AdminApplication[] | null>(null)
  const [error, setError] = useState(false)
  const [action, setAction] = useState<Action | null>(null)

  const load = useCallback(async () => {
    try {
      setApps((await api<{ applications: AdminApplication[] }>('/api/admin/applications')).applications)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])

  const run = async (path: string, body: unknown, okMsg: string) => {
    await api(path, { body })
    toast.success(okMsg)
    await Promise.all([load(), onChanged()])
  }

  if (error) return <p role="alert" className="mt-4 text-destructive">読み込めませんでした</p>
  if (!apps) return <p role="status" className="mt-4">読み込み中…</p>
  if (apps.length === 0) return <p className="mt-4 text-sm text-muted-foreground">申請はまだありません。</p>

  const base = (a: AdminApplication) => `/api/admin/applications/${encodeURIComponent(a.id)}`

  return (
    <>
      <ul className="mt-4 grid gap-3">
        {apps.map((a) => {
          const pendingAppeal = a.appeals.find((x) => x.status === 'pending')
          return (
            <li key={a.id} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_auto]">
              <div className="grid gap-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base">{a.mcid}</strong>
                  <Badge variant="outline">{a.region}</Badge>
                  <Badge className={a.kind === 'promotion' ? 'bg-violet-600 text-white' : ''} variant={a.kind === 'promotion' ? 'default' : 'secondary'}>
                    {a.kind === 'promotion' ? '昇格試験' : '新規ティア申請'}
                  </Badge>
                  <Badge variant={a.status === 'interrupted' ? 'destructive' : 'secondary'}>
                    {a.kind === 'promotion' && a.status === 'testing' ? '試験中' : STATUS_LABEL[a.status]}
                  </Badge>
                  {((a.evidence ?? []).length > 0 || (a.links ?? []).length > 0) && (
                    <Badge variant="outline" className="border-sky-500 text-sky-400">
                      🎥 プレイ動画あり
                    </Badge>
                  )}
                  {a.verified === 'unknown' && (
                    <Badge variant="outline" className="border-amber-500 text-amber-400">
                      <TriangleAlert /> 未照合
                    </Badge>
                  )}
                </div>
                <p className="text-muted-foreground">
                  Discord: {a.discordName} ・ {fmtDate(a.createdAt)}
                  {a.testType && ` ・ ${a.testType === 'skip' ? '飛び級' : 'テスト用サーバー'}`}
                </p>
                <p>
                  カテゴリー：<strong>{a.modes.map(modeName).join('・') || '—'}</strong>
                  {a.kind === 'promotion' && ` ・ 方法：${a.method === 'server' ? 'jpfdpvpで審査員と対戦' : 'プレイ動画'}`}
                </p>
                <p>現在のティア：{tiersText(a.currentTiers)}</p>
                {a.result && (
                  <p>
                    結果：{{ register: '登録', promote: '昇格', keep: '変動なし', demote: '降格' }[a.result.outcome]}
                    {a.result.changes.length > 0 && `（${changesText(a.result.changes)}）`}
                  </p>
                )}
                {a.interruptReason && <p>中断理由：{a.interruptReason}</p>}
                <EvidenceReview app={a} />
                {pendingAppeal && (
                  <p className="rounded-md border border-amber-500/50 p-2">
                    異議申し立て：{pendingAppeal.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:w-44">
                {a.kind === 'tier' && a.status === 'pending' && (
                  <Button size="sm" onClick={() => setAction({ kind: 'start', app: a })}>
                    テストを開始する
                  </Button>
                )}
                {a.kind === 'tier' && a.status === 'testing' && (
                  <Button size="sm" onClick={() => setAction({ kind: 'register', app: a })}>
                    ティアを登録して完了
                  </Button>
                )}
                {a.kind === 'tier' && (a.status === 'pending' || a.status === 'testing') && (
                  <Button size="sm" variant="destructive" onClick={() => setAction({ kind: 'interrupt', app: a })}>
                    テストを中断する
                  </Button>
                )}
                {a.kind === 'promotion' && a.status === 'testing' && (
                  <>
                    <Button size="sm" onClick={() => setAction({ kind: 'result', outcome: 'promote', app: a })}>
                      昇格
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAction({ kind: 'result', outcome: 'keep', app: a })}>
                      変動なし
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => setAction({ kind: 'result', outcome: 'demote', app: a })}>
                      降格
                    </Button>
                  </>
                )}
                {pendingAppeal && (
                  <>
                    <Button size="sm" onClick={() => setAction({ kind: 'accept', app: a })}>
                      異議申し立てを受理
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAction({ kind: 'reject', app: a })}>
                      異議申し立てを拒否
                    </Button>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {/* テスト開始: 飛び級 or テスト用サーバー */}
      <Dialog open={action?.kind === 'start'} onOpenChange={(o) => !o && setAction(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>テストを開始する</DialogTitle>
            <DialogDescription>
              {action?.app.mcid} のテスト方法を選んでください。相手の通知に内容が届きます。
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button
              onClick={() =>
                action &&
                void run(`${base(action.app)}/start`, { type: 'server' }, 'テストを開始しました')
                  .then(() => setAction(null))
                  .catch((e: unknown) => toast.error(e instanceof Error ? e.message : '失敗しました'))
              }
            >
              テスト用サーバーでテストする
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                action &&
                void run(`${base(action.app)}/start`, { type: 'skip' }, '飛び級として通知しました')
                  .then(() => setAction(null))
                  .catch((e: unknown) => toast.error(e instanceof Error ? e.message : '失敗しました'))
              }
            >
              飛び級（テスト免除・ティアは直接振り分け）
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <TextDialog
        open={action?.kind === 'interrupt'}
        onOpenChange={(o) => !o && setAction(null)}
        title="テストを中断する"
        description="送信すると、相手に「テストを受け付けられませんでした」と理由が通知されます。"
        label="理由"
        submitLabel="送信"
        onSubmit={(reason) => run(`${base(action!.app)}/interrupt`, { reason }, '中断を通知しました')}
      />
      <RegisterDialog
        key={action?.kind === 'register' ? action.app.id : 'reg-none'}
        app={action?.kind === 'register' ? action.app : null}
        onClose={() => setAction(null)}
        onSubmit={(entries) => run(`${base(action!.app)}/register`, { entries }, 'ティアを登録しました')}
      />
      <ResultDialog
        key={action?.kind === 'result' ? action.app.id + action.outcome : 'res-none'}
        action={action?.kind === 'result' ? action : null}
        onClose={() => setAction(null)}
        onSubmit={(body) => run(`${base(action!.app)}/promotion-result`, body, '結果を通知しました')}
      />
      <TextDialog
        open={action?.kind === 'accept' || action?.kind === 'reject'}
        onOpenChange={(o) => !o && setAction(null)}
        title={action?.kind === 'accept' ? '異議申し立てを受理する' : '異議申し立てを拒否する'}
        description="理由を入力して送信すると、相手に通知されます。"
        label="理由"
        submitLabel="送信"
        onSubmit={(reason) =>
          run(`${base(action!.app)}/appeal`, { decision: action!.kind, reason }, '通知しました')
        }
      />
    </>
  )
}

function Support({ onChanged }: { onChanged: () => Promise<void> }) {
  const [threads, setThreads] = useState<SupportThread[] | null>(null)
  const [error, setError] = useState(false)
  const [target, setTarget] = useState<SupportThread | null>(null)

  const load = useCallback(async () => {
    try {
      setThreads((await api<{ threads: SupportThread[] }>('/api/admin/support')).threads)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])

  if (error) return <p role="alert" className="mt-4 text-destructive">読み込めませんでした</p>
  if (!threads) return <p role="status" className="mt-4">読み込み中…</p>
  if (threads.length === 0) return <p className="mt-4 text-sm text-muted-foreground">サポート履歴はありません。</p>

  return (
    <>
      <ul className="mt-4 grid gap-3">
        {threads.map((t) => (
          <li key={t.id} className="grid gap-2 rounded-xl border bg-card p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <strong>{t.userName}</strong>
              {t.needsReply ? <Badge variant="destructive">未返信</Badge> : <Badge variant="secondary">返信済み</Badge>}
            </div>
            {t.messages.map((m) => (
              <div key={m.createdAt + m.from}>
                <span className="text-xs text-muted-foreground">
                  {m.from === 'staff' ? 'サポートチーム' : t.userName} ・ {fmtDate(m.createdAt)}
                </span>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            ))}
            <Button size="sm" variant="outline" className="justify-self-end" onClick={() => setTarget(t)}>
              返信
            </Button>
          </li>
        ))}
      </ul>
      <TextDialog
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        title="サポートに返信"
        description={`${target?.userName ?? ''} さんの通知に「サポートチーム」名義で届きます。`}
        label="返信内容"
        submitLabel="送信"
        onSubmit={async (message) => {
          await api(`/api/admin/support/${encodeURIComponent(target!.id)}/reply`, { body: { message } })
          toast.success('返信しました')
          await Promise.all([load(), onChanged()])
        }}
      />
    </>
  )
}

function NotifyForm() {
  const [users, setUsers] = useState<{ id: string; name: string }[]>([])
  const [userId, setUserId] = useState('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    api<{ users: { id: string; name: string }[] }>('/api/admin/users')
      .then((r) => setUsers(r.users))
      .catch(() => toast.error('ユーザー一覧を読み込めませんでした'))
  }, [])

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    if (!userId && !window.confirm('全員に通知します。よろしいですか？')) return
    setPending(true)
    try {
      const r = await api<{ sent: number }>('/api/admin/notify', {
        body: { userId: userId || null, title, body },
      })
      toast.success(`${r.sent}人に通知しました`)
      setTitle('')
      setBody('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-4 rounded-xl border bg-card p-6">
      <div className="grid gap-2">
        <Label htmlFor="n-target">宛先</Label>
        <select
          id="n-target"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">全員</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="n-title">タイトル</Label>
        <Input id="n-title" value={title} maxLength={100} required onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="n-body">本文</Label>
        <Textarea id="n-body" value={body} maxLength={2000} required onChange={(e) => setBody(e.target.value)} />
      </div>
      <p className="text-xs text-muted-foreground">この通知には返信できません（サポート経由の通知のみ返信可能）。</p>
      <Button type="submit" disabled={pending || !title.trim() || !body.trim()} className="justify-self-end">
        送信
      </Button>
    </form>
  )
}

type PlayerRow = PlayerInput & { source: 'code' | 'site' }

/** 選手データをサイトから直接編集する（コード上の選手も編集できる。編集内容はサイト側に保存される） */
function PlayersTab() {
  const [players, setPlayers] = useState<PlayerRow[] | null>(null)
  const [error, setError] = useState(false)
  const [editing, setEditing] = useState<PlayerRow | 'new' | null>(null)
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    try {
      setPlayers((await api<{ players: PlayerRow[] }>('/api/admin/players')).players)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])

  if (error) return <p role="alert" className="mt-4 text-destructive">読み込めませんでした</p>
  if (!players) return <p role="status" className="mt-4">読み込み中…</p>

  const shown = players.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <div className="mt-4 grid gap-3">
      <div className="flex gap-2">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="MCIDで検索" aria-label="MCIDで検索" />
        <Button onClick={() => setEditing('new')}>選手を追加</Button>
      </div>
      <ul className="grid gap-2">
        {shown.map((p) => (
          <li key={p.name} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
            <div className="grid gap-0.5">
              <div className="flex items-center gap-2">
                <strong>{p.name}</strong>
                <Badge variant="outline">総合 {p.overall}</Badge>
                <Badge variant="secondary">{p.region}</Badge>
                {p.source === 'site' && <Badge variant="outline">サイトで編集済み</Badge>}
              </div>
              <span className="text-muted-foreground">
                {MODES.filter((m) => p.tiers[m.id]).map((m) => `${m.name} ${p.tiers[m.id]!.tier}`).join(' / ') || 'ティアなし'}
              </span>
            </div>
            <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
              編集
            </Button>
          </li>
        ))}
      </ul>
      <PlayerEditor
        key={editing === 'new' ? 'new' : (editing?.name ?? 'none')}
        player={editing}
        onClose={() => setEditing(null)}
        onSaved={load}
      />
    </div>
  )
}

function PlayerEditor({
  player,
  onClose,
  onSaved,
}: {
  player: PlayerRow | 'new' | null
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const existing = player && player !== 'new' ? player : null
  const [name, setName] = useState(existing?.name ?? '')
  const [region, setRegion] = useState<string>(existing?.region ?? 'JP')
  const [overall, setOverall] = useState<TierCode | ''>(existing && !existing.overallAuto ? existing.overall : '')
  const [tiers, setTiers] = useState<Partial<Record<ModeId, TierCode | ''>>>(
    Object.fromEntries(MODES.map((m) => [m.id, existing?.tiers[m.id]?.tier ?? ''])),
  )
  const [kills, setKills] = useState(String(existing?.ffa.kills ?? 0))
  const [level, setLevel] = useState(String(existing?.ffa.level ?? 1))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const save = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setPending(true)
    setError('')
    try {
      await api('/api/admin/players/save', {
        body: {
          name,
          region,
          overall: overall || null,
          tiers: MODES.flatMap((m) => (tiers[m.id] ? [{ mode: m.id, tier: tiers[m.id] }] : [])),
          ffa: { kills: Number(kills), level: Number(level) },
        },
      })
      toast.success('保存しました')
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました')
    } finally {
      setPending(false)
    }
  }

  const remove = async () => {
    if (!existing || !window.confirm(`${existing.name} をランキングから削除します。よろしいですか？`)) return
    setPending(true)
    try {
      await api('/api/admin/players/remove', { body: { name: existing.name } })
      toast.success('削除しました')
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '削除に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={!!player} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={(e) => void save(e)} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{existing ? `${existing.name} を編集` : '選手を追加'}</DialogTitle>
            <DialogDescription>保存すると、ランキングにすぐ反映されます（表示まで最大30秒ほどかかります）。</DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor="pl-name">MCID</Label>
            <Input id="pl-name" value={name} maxLength={16} required disabled={!!existing} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="pl-region">地域</Label>
            <select
              id="pl-region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              {['JP', 'NA', 'AS', 'EU'].map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="pl-overall">総合ティア</Label>
            <TierSelect id="pl-overall" value={overall} onChange={setOverall} empty="自動（各カテゴリーの最高ティア）" />
          </div>

          <fieldset className="grid gap-2 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">カテゴリー別ティア</legend>
            {MODES.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3">
                <Label htmlFor={`pl-${m.id}`}>{m.name}</Label>
                <TierSelect
                  id={`pl-${m.id}`}
                  value={tiers[m.id] ?? ''}
                  empty="なし"
                  onChange={(v) => setTiers((c) => ({ ...c, [m.id]: v }))}
                />
              </div>
            ))}
          </fieldset>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <Label htmlFor="pl-kills">FFA 総キル数</Label>
              <Input id="pl-kills" type="number" min={0} max={99999} value={kills} onChange={(e) => setKills(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pl-level">FFAティア（1〜10）</Label>
              <Input id="pl-level" type="number" min={1} max={10} value={level} onChange={(e) => setLevel(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">FFAティア: 1 = LT5 … 9 = LT1、10 = HT1</p>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="sm:justify-between">
            {existing ? (
              <Button type="button" variant="destructive" disabled={pending} onClick={() => void remove()}>
                ランキングから削除
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                キャンセル
              </Button>
              <Button type="submit" disabled={pending || !name.trim()}>
                保存
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
