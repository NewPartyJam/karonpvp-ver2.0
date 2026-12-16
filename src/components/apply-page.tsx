import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { AddEvidence, EvidenceFields, EvidenceSummary, parseLinks, uploadEvidence } from '@/components/evidence-field'
import { LoginRequired, PortalShell } from '@/components/portal-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import { REGIONS, TEST_SERVER, type MyApplication, type Region } from '@/lib/types'

export const STATUS_LABEL = {
  pending: '申請受付中',
  testing: 'テスト中',
  interrupted: 'テスト中断',
  done: '完了',
} as const

export function ApplyPage() {
  const { me, loading } = useMe()
  const [app, setApp] = useState<MyApplication | null | undefined>(undefined)
  const [loadError, setLoadError] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ application: MyApplication | null }>('/api/applications/mine')
      setApp(r.application)
      setLoadError(false)
    } catch {
      setLoadError(true)
    }
  }, [])

  useEffect(() => {
    if (me.user) void load()
  }, [me.user, load])

  return (
    <PortalShell title="ティア登録申請">
      {loading ? (
        <p role="status">読み込み中…</p>
      ) : !me.user ? (
        <LoginRequired next="/apply" />
      ) : loadError ? (
        <p role="alert" className="text-destructive">
          申請情報を読み込めませんでした。
          <Button variant="link" onClick={() => void load()}>
            再読み込み
          </Button>
        </p>
      ) : app === undefined ? (
        <p role="status">読み込み中…</p>
      ) : app === null ? (
        <ApplyForm onDone={load} />
      ) : (
        <ApplicationStatus app={app} onChange={load} />
      )}
    </PortalShell>
  )
}

type Check = 'idle' | 'checking' | 'exists' | 'not_found' | 'unknown'

function ApplyForm({ onDone }: { onDone: () => Promise<void> }) {
  const [mcid, setMcid] = useState('')
  const [region, setRegion] = useState<Region | ''>('')
  const [check, setCheck] = useState<Check>('idle')
  const [error, setError] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [links, setLinks] = useState('')
  const [pending, setPending] = useState(false)

  const verify = async () => {
    if (!mcid.trim()) return
    setCheck('checking')
    try {
      const r = await api<{ result: Check; message?: string }>(
        `/api/verify?mcid=${encodeURIComponent(mcid)}`,
      )
      setCheck(r.result)
      setError(r.result === 'not_found' ? (r.message ?? '') : '')
    } catch {
      setCheck('unknown')
    }
  }

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setError('')
    setPending(true)
    try {
      await api('/api/apply', { body: { mcid, region, links: parseLinks(links) } })
      toast.success('申請しました')
      // 申請が通ったあとにファイルを送る。失敗しても申請は有効（あとから追加できる）
      for (const f of files) {
        try {
          await uploadEvidence(f)
        } catch (upErr) {
          toast.error(`${f.name}: ${upErr instanceof Error ? upErr.message : '送信に失敗しました'}。申請画面からもう一度添付できます`)
        }
      }
      await onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : '申請に失敗しました')
      setCheck(err instanceof Error && err.message.includes('見つかりません') ? 'not_found' : check)
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-6 rounded-xl border bg-card p-6" noValidate>
      <div className="grid gap-2">
        <Label htmlFor="mcid">MCID（統合版のゲーマータグ）</Label>
        <Input
          id="mcid"
          value={mcid}
          maxLength={16}
          required
          autoComplete="off"
          onChange={(e) => {
            setMcid(e.target.value)
            setCheck('idle')
            setError('')
          }}
          onBlur={() => void verify()}
          aria-describedby="mcid-hint"
          aria-invalid={check === 'not_found'}
        />
        <p id="mcid-hint" className="text-sm text-muted-foreground" role="status">
          {check === 'checking' && '照合中…'}
          {check === 'exists' && '✓ MCIDを確認できました'}
          {check === 'unknown' && '照合サービスに接続できませんでした。申請後に運営が確認します'}
          {check === 'idle' && '入力後、自動で存在を確認します'}
        </p>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">地域</legend>
        <div className="flex gap-4">
          {REGIONS.map((r) => (
            <label key={r} className="flex items-center gap-2">
              <input
                type="radio"
                name="region"
                value={r}
                checked={region === r}
                onChange={() => setRegion(r)}
                required
              />
              {r}
            </label>
          ))}
        </div>
      </fieldset>

      <EvidenceFields files={files} onFiles={setFiles} links={links} onLinks={setLinks} />

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending || check === 'not_found' || !mcid.trim() || !region}>
        {pending ? '送信中…' : '申請する'}
      </Button>
    </form>
  )
}

function ApplicationStatus({ app, onChange }: { app: MyApplication; onChange: () => Promise<void> }) {
  const lastAppeal = app.appeals[app.appeals.length - 1]
  return (
    <div className="grid gap-6">
      <section className="grid gap-3 rounded-xl border bg-card p-6" aria-labelledby="app-title">
        <div className="flex items-center justify-between gap-2">
          <h2 id="app-title" className="text-lg font-bold">
            あなたの申請
          </h2>
          <Badge variant={app.status === 'interrupted' ? 'destructive' : 'secondary'}>
            {STATUS_LABEL[app.status]}
          </Badge>
        </div>
        <dl className="grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
          <dt className="text-muted-foreground">MCID</dt>
          <dd>{app.mcid}</dd>
          <dt className="text-muted-foreground">地域</dt>
          <dd>{app.region}</dd>
          <dt className="text-muted-foreground">申請日時</dt>
          <dd>{fmtDate(app.createdAt)}</dd>
        </dl>

        <EvidenceSummary files={app.evidence ?? []} links={app.links ?? []} />
        {app.status !== 'done' && <AddEvidence current={(app.evidence ?? []).length} onDone={onChange} />}

        {app.status === 'pending' && <p className="text-sm">運営がテストを開始するまでお待ちください。結果は右上の通知でお知らせします。</p>}
        {app.status === 'testing' && app.testType === 'server' && (
          <p className="text-sm">
            テスト用サーバー（統合版）に参加してください: <strong>{TEST_SERVER.address}</strong> / ポート{' '}
            <strong>{TEST_SERVER.port}</strong>
          </p>
        )}
        {app.status === 'testing' && app.testType === 'skip' && (
          <p className="text-sm">テストは免除されました。ティアは運営が直接振り分けます。</p>
        )}
        {app.status === 'interrupted' && (
          <p className="text-sm">
            <strong>テストを受け付けられませんでした。</strong>
            <br />
            理由：{app.interruptReason}
          </p>
        )}
      </section>

      {app.status === 'interrupted' && (
        <AppealSection app={app} lastAppealPending={lastAppeal?.status === 'pending'} onChange={onChange} />
      )}
    </div>
  )
}

function AppealSection({
  app,
  lastAppealPending,
  onChange,
}: {
  app: MyApplication
  lastAppealPending: boolean
  onChange: () => Promise<void>
}) {
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setPending(true)
    try {
      await api('/api/appeal', { body: { message } })
      toast.success('異議申し立てを送信しました')
      setMessage('')
      await onChange()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="grid gap-4 rounded-xl border bg-card p-6" aria-labelledby="appeal-title">
      <h2 id="appeal-title" className="text-lg font-bold">
        異議申し立て
      </h2>

      {app.appeals.length > 0 && (
        <ul className="grid gap-3 text-sm">
          {app.appeals.map((a) => (
            <li key={a.createdAt} className="rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                {fmtDate(a.createdAt)} ・{' '}
                {a.status === 'pending' ? '審査中' : a.status === 'accepted' ? '受理' : '拒否'}
              </p>
              <p className="whitespace-pre-wrap">{a.message}</p>
              {a.reply && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">運営の回答：{a.reply}</p>}
            </li>
          ))}
        </ul>
      )}

      {app.canAppeal ? (
        <form onSubmit={(e) => void submit(e)} className="grid gap-3">
          <Label htmlFor="appeal">異議申し立ての内容</Label>
          <Textarea id="appeal" value={message} maxLength={1000} required onChange={(e) => setMessage(e.target.value)} />
          <Button type="submit" disabled={pending || !message.trim()} className="justify-self-end">
            送信
          </Button>
        </form>
      ) : lastAppealPending ? (
        <p className="text-sm text-muted-foreground">異議申し立てを審査中です。結果は通知でお知らせします。</p>
      ) : (
        <p className="text-sm text-muted-foreground">これ以上、異議申し立てはできません。</p>
      )}
    </section>
  )
}
