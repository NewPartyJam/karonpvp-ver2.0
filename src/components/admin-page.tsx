import { useCallback, useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'

import { STATUS_LABEL } from '@/components/apply-page'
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
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import type { Application, SupportThread } from '@/lib/types'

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
            <TabsTrigger value="apps">ティア申請</TabsTrigger>
            <TabsTrigger value="support">サポート</TabsTrigger>
            <TabsTrigger value="notify">通知を送る</TabsTrigger>
          </TabsList>
          <TabsContent value="apps">
            <Applications onChanged={refresh} />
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
  | { kind: 'interrupt'; app: Application }
  | { kind: 'accept' | 'reject'; app: Application }
  | { kind: 'start'; app: Application }

function Applications({ onChanged }: { onChanged: () => Promise<void> }) {
  const [apps, setApps] = useState<Application[] | null>(null)
  const [error, setError] = useState(false)
  const [action, setAction] = useState<Action | null>(null)

  const load = useCallback(async () => {
    try {
      setApps((await api<{ applications: Application[] }>('/api/admin/applications')).applications)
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

  const base = (a: Application) => `/api/admin/applications/${encodeURIComponent(a.id)}`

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
                  <Badge variant={a.status === 'interrupted' ? 'destructive' : 'secondary'}>
                    {STATUS_LABEL[a.status]}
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
                {a.interruptReason && <p>中断理由：{a.interruptReason}</p>}
                <EvidenceReview app={a} />
                {pendingAppeal && (
                  <p className="rounded-md border border-amber-500/50 p-2">
                    異議申し立て：{pendingAppeal.message}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:w-44">
                {a.status === 'pending' && (
                  <Button size="sm" onClick={() => setAction({ kind: 'start', app: a })}>
                    テストを開始する
                  </Button>
                )}
                {a.status === 'testing' && (
                  <Button
                    size="sm"
                    onClick={() =>
                      void run(`${base(a)}/done`, {}, '完了にしました').catch((e: unknown) =>
                        toast.error(e instanceof Error ? e.message : '失敗しました'),
                      )
                    }
                  >
                    テストを完了にする
                  </Button>
                )}
                {(a.status === 'pending' || a.status === 'testing') && (
                  <Button size="sm" variant="destructive" onClick={() => setAction({ kind: 'interrupt', app: a })}>
                    テストを中断する
                  </Button>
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
