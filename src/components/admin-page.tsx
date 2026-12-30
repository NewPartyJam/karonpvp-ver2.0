import { useCallback, useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'

import { AppealsTab, UnlinkButton } from '@/components/admin-fraud'
import { NationsTab } from '@/components/admin-nations'
import { changesText, modeName } from '@/components/apply-page'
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
import { TierHistory } from '@/components/tier-history'
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import { REGIONS, type AdminApplication, type SupportThread, type TierMap } from '@/lib/types'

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
        <>
          <DmStatusCard />
          <Tabs defaultValue="apps">
          <TabsList className="h-auto flex-wrap">
            <TabsTrigger value="apps">申請・昇格試験</TabsTrigger>
            <TabsTrigger value="players">選手データ</TabsTrigger>
            <TabsTrigger value="nations">国家</TabsTrigger>
            <TabsTrigger value="users">ユーザー</TabsTrigger>
            <TabsTrigger value="appeals">異議申し立て</TabsTrigger>
            <TabsTrigger value="support">サポート</TabsTrigger>
            <TabsTrigger value="notify">通知を送る</TabsTrigger>
          </TabsList>
          <TabsContent value="apps">
            <Applications onChanged={refresh} />
          </TabsContent>
          <TabsContent value="users">
            <UsersTab />
          </TabsContent>
          <TabsContent value="players">
            <PlayersTab />
          </TabsContent>
          <TabsContent value="nations">
            <NationsTab />
          </TabsContent>
          <TabsContent value="appeals">
            <AppealsTab onChanged={refresh} />
          </TabsContent>
          <TabsContent value="support">
            <Support onChanged={refresh} />
          </TabsContent>
          <TabsContent value="notify">
            <NotifyForm />
          </TabsContent>
          </Tabs>
        </>
      )}
    </PortalShell>
  )
}

type DmStatus = { ok: boolean; at: string; detail: string }

/** 運営へのDiscord DM通知が動いているかを確認し、テスト送信できる */
function DmStatusCard() {
  const [status, setStatus] = useState<DmStatus | null | undefined>(undefined)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    api<{ status: DmStatus | null }>('/api/admin/dm-status')
      .then((r) => setStatus(r.status))
      .catch(() => setStatus(null))
  }, [])

  const test = async () => {
    setPending(true)
    try {
      const r = await api<{ ok: boolean; status: DmStatus | null }>('/api/admin/test-dm', { method: 'POST' })
      setStatus(r.status)
      if (r.ok) toast.success('テストDMを送りました。Discordを確認してください')
      else toast.error('DMを送れませんでした。詳細を確認してください')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm" aria-label="Discord通知の状態">
      <div className="grid gap-1">
        <p className="font-semibold">Discord DM通知</p>
        {status === undefined ? (
          <p className="text-muted-foreground">確認中…</p>
        ) : status === null ? (
          <p className="text-muted-foreground">まだ送信の記録がありません。「テストDMを送る」で確認できます。</p>
        ) : (
          <p className={status.ok ? 'text-emerald-400' : 'text-destructive'}>
            {status.ok ? '✓ ' : '✗ '}
            {status.detail}
            <span className="ml-2 text-xs text-muted-foreground">（{fmtDate(status.at)}）</span>
          </p>
        )}
      </div>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => void test()}>
        {pending ? '送信中…' : 'テストDMを送る'}
      </Button>
    </section>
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
  optional?: boolean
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
          <Textarea id="dlg-text" value={value} maxLength={2000} required={!props.optional} onChange={(e) => setValue(e.target.value)} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => props.onOpenChange(false)}>
              キャンセル
            </Button>
            <Button type="submit" disabled={pending || (!props.optional && !value.trim())}>
              {props.submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** 提出されたプレイ動画・画像・ファイル・リンクを運営が確認する */
function EvidenceReview({ app }: { app: AdminApplication }) {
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
            <div className="grid gap-1">
              <video
                src={src(f.id)}
                controls
                playsInline
                preload="metadata"
                className="max-h-72 w-full rounded-md bg-black"
              />
              <a href={src(f.id)} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">
                再生できない場合は、新しいタブで開く
              </a>
            </div>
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
  | { kind: 'reject'; app: AdminApplication }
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
          <DialogTitle>受理してティアを登録</DialogTitle>
          <DialogDescription>
            {app?.mcid} の審査結果を、カテゴリーごとに選んでください。「登録しない」のカテゴリーは登録されません。送信すると申請者に通知されます。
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
          const open = a.status !== 'done'
          const objection = a.via === 'objection'
          return (
            <li key={a.id} className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-[1fr_auto]">
              <div className="grid gap-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base">{a.mcid}</strong>
                  <Badge variant="outline">{a.region}</Badge>
                  <Badge className={a.kind === 'promotion' ? 'bg-violet-600 text-white' : ''} variant={a.kind === 'promotion' ? 'default' : 'secondary'}>
                    {a.kind === 'promotion' ? '昇格試験' : '新規ティア申請'}
                  </Badge>
                  {objection && (
                    <Badge variant="outline" className="border-amber-500 text-amber-400">
                      ⚖️ 異議申し立て（情報不足）
                    </Badge>
                  )}
                  <Badge variant={open ? 'default' : 'secondary'}>{open ? '要審査' : '完了'}</Badge>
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
                <p className="text-muted-foreground">{fmtDate(a.createdAt)}</p>
                <dl className="grid grid-cols-[7.5rem_1fr] gap-y-0.5">
                  <dt className="text-muted-foreground">BE MCID</dt>
                  <dd>{a.mcid}</dd>
                  <dt className="text-muted-foreground">Discord</dt>
                  <dd className="break-all">
                    {a.discordHandle ? `@${a.discordHandle}` : a.discordName}（表示名: {a.discordName} / ID: {a.userId}）
                  </dd>
                  {objection && (
                    <>
                      <dt className="text-muted-foreground">Java MCID</dt>
                      <dd>{a.javaMcid ?? '未記入'}</dd>
                    </>
                  )}
                  <dt className="text-muted-foreground">カテゴリー</dt>
                  <dd>
                    <strong>{a.modes.map(modeName).join('・') || '—'}</strong>
                  </dd>
                  <dt className="text-muted-foreground">現在のティア</dt>
                  <dd>{tiersText(a.currentTiers)}</dd>
                </dl>
                {a.achievements && (
                  <div className="mt-1 rounded-md border p-2">
                    <p className="text-xs text-muted-foreground">実績の記述</p>
                    <p className="whitespace-pre-wrap">{a.achievements}</p>
                  </div>
                )}
                {a.result && (
                  <p>
                    結果：{{ register: '登録', promote: '昇格', keep: '変動なし', demote: '降格', reject: '棄却' }[a.result.outcome]}
                    {a.result.changes.length > 0 && `（${changesText(a.result.changes)}）`}
                    {a.result.reason && ` ・ ${a.result.reason}`}
                  </p>
                )}
                <EvidenceReview app={a} />
              </div>

              <div className="flex flex-col gap-2 sm:w-44">
                {open && a.kind === 'tier' && (
                  <Button size="sm" onClick={() => setAction({ kind: 'register', app: a })}>
                    受理（ティアを登録）
                  </Button>
                )}
                {open && a.kind === 'promotion' && (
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
                {/* 昇格試験は運営が拒否できない。棄却できるのは新規申請と、異議申し立てのみ */}
                {open && (a.kind === 'tier' || objection) && (
                  <Button size="sm" variant="outline" className="border-destructive text-destructive" onClick={() => setAction({ kind: 'reject', app: a })}>
                    棄却
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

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
        open={action?.kind === 'reject'}
        onOpenChange={(o) => !o && setAction(null)}
        title="棄却する"
        description="「十分な要素が確認できなかったため受け付けられなかった」旨と、サポートメニューから問い合わせできる旨が、申請者に通知されます。"
        label="備考（任意）"
        submitLabel="棄却を通知"
        optional
        onSubmit={(note) => run(`${base(action!.app)}/reject`, { note }, '棄却を通知しました')}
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
  const [historyOf, setHistoryOf] = useState<string | null>(null)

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
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setHistoryOf(p.name)}>
                履歴
              </Button>
              <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                編集
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={!!historyOf} onOpenChange={(o) => !o && setHistoryOf(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{historyOf} のティア更新履歴</DialogTitle>
            <DialogDescription>ティアの登録・昇格・降格・変動なし・管理者による変更が、新しい順に並びます。</DialogDescription>
          </DialogHeader>
          {historyOf && <TierHistory name={historyOf} />}
        </DialogContent>
      </Dialog>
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
  const [region, setRegion] = useState<string>(existing?.region ?? 'AS')
  const [overall, setOverall] = useState<TierCode | ''>(existing && !existing.overallAuto ? existing.overall : '')
  const [tiers, setTiers] = useState<Partial<Record<ModeId, TierCode | ''>>>(
    Object.fromEntries(MODES.map((m) => [m.id, existing?.tiers[m.id]?.tier ?? ''])),
  )
  const [discord, setDiscord] = useState(existing?.discord ?? '')
  const [firstTier, setFirstTier] = useState(existing?.firstTierAt?.slice(0, 10) ?? '')
  const [invasions, setInvasions] = useState(String(existing?.war?.invasions ?? 0))
  const [warTier, setWarTier] = useState<TierCode | ''>(existing?.war?.tier ?? '')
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
          war: { invasions: Number(invasions), tier: warTier || 'LT5' },
          discord: discord.trim().replace(/^@/, '') || undefined,
          firstTierAt: firstTier || undefined,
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
              {REGIONS.map((r) => (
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
              <Label htmlFor="pl-discord">Discord ID（@の名前）</Label>
              <Input id="pl-discord" value={discord} maxLength={40} onChange={(e) => setDiscord(e.target.value)} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="pl-first">ティア初登録日</Label>
              <Input id="pl-first" type="date" value={firstTier} onChange={(e) => setFirstTier(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="pl-invasions">総侵略数</Label>
            <Input id="pl-invasions" type="number" min={0} max={99999} value={invasions} onChange={(e) => setInvasions(e.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="pl-war">warティア</Label>
            <TierSelect id="pl-war" value={warTier} onChange={setWarTier} empty="未設定（LT5）" />
          </div>
          <p className="text-xs text-muted-foreground">侵略数が0の選手は war 未登録となり、warランキングに表示されません。</p>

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

type UserRow = {
  id: string
  name: string
  username?: string
  mcid?: string
  region?: string
  banned: boolean
  isAdmin: boolean
  createdAt: string
  playerTiers: TierMap
}

/** 登録ユーザーの一覧。MCIDの連携解除・BANができる */
function UsersTab() {
  const [users, setUsers] = useState<UserRow[] | null>(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    try {
      setUsers((await api<{ users: UserRow[] }>('/api/admin/users')).users)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])

  const act = async (path: string, body: unknown, okMsg: string) => {
    try {
      await api(path, { body })
      toast.success(okMsg)
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '失敗しました')
    }
  }

  if (error) return <p role="alert" className="mt-4 text-destructive">読み込めませんでした</p>
  if (!users) return <p role="status" className="mt-4">読み込み中…</p>

  const q = query.trim().toLowerCase()
  const shown = users.filter(
    (u) =>
      !q ||
      u.name.toLowerCase().includes(q) ||
      (u.username ?? '').toLowerCase().includes(q) ||
      (u.mcid ?? '').toLowerCase().includes(q) ||
      u.id.includes(q),
  )

  return (
    <div className="mt-4 grid gap-3">
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="名前・@ID・MCID・Discord IDで検索" aria-label="ユーザーを検索" />
      <p className="text-xs text-muted-foreground">
        {users.length}人が登録しています。MCIDの連携を解除してもティアのデータは消えません（本人が正しいMCIDを登録し直せます）。
      </p>
      <ul className="grid gap-2">
        {shown.map((u) => {
          const hasTiers = Object.keys(u.playerTiers).length > 0
          return (
            <li key={u.id} className="grid gap-2 rounded-xl border bg-card p-3 text-sm sm:grid-cols-[1fr_auto]">
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{u.username ? `@${u.username}` : u.name}</strong>
                  {u.username && <span className="text-muted-foreground">（表示名: {u.name}）</span>}
                  {u.isAdmin && <Badge variant="outline">運営</Badge>}
                  {u.banned && <Badge variant="destructive">BAN中</Badge>}
                </div>
                <p className="text-muted-foreground">
                  Discord ID: {u.id} ・ 登録: {fmtDate(u.createdAt)}
                </p>
                <p>
                  MCID: {u.mcid ? <strong>{u.mcid}</strong> : <span className="text-muted-foreground">未登録</span>}
                  {u.region && ` / ${u.region}`}
                </p>
                {hasTiers && (
                  <p className="text-amber-400">
                    ⚠ 登録済みの選手のMCIDです（{tiersText(u.playerTiers)}）。本人か確認してください
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-start gap-2 sm:flex-col">
                {u.mcid && <UnlinkButton userId={u.id} mcid={u.mcid} onDone={load} />}
                {!u.isAdmin && (
                  <Button
                    size="sm"
                    variant={u.banned ? 'outline' : 'destructive'}
                    onClick={() => {
                      const msg = u.banned ? 'BANを解除します。よろしいですか？' : `${u.name} をBANします。よろしいですか？`
                      if (window.confirm(msg)) {
                        void act(`/api/admin/users/${encodeURIComponent(u.id)}/ban`, { banned: !u.banned }, u.banned ? 'BANを解除しました' : 'BANしました')
                      }
                    }}
                  >
                    {u.banned ? 'BAN解除' : 'BAN'}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
        {shown.length === 0 && <li className="text-sm text-muted-foreground">該当するユーザーはいません。</li>}
      </ul>
    </div>
  )
}
