import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import {
  AddEvidence,
  EvidenceFields,
  EvidenceSummary,
  FilePicker,
  parseLinks,
  uploadEvidence,
} from '@/components/evidence-field'
import { LoginRequired, PortalShell } from '@/components/portal-shell'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { MODES, type ModeId } from '@/data/rankings'
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import {
  EVIDENCE_MAX_LINKS,
  REGIONS,
  TEST_SERVER,
  type Application,
  type MyApplication,
  type MyApplications,
  type Region,
  type TierChange,
} from '@/lib/types'

export const STATUS_LABEL = {
  pending: '申請受付中',
  testing: 'テスト中',
  interrupted: 'テスト中断',
  done: '完了',
} as const

export const modeName = (m: ModeId) => MODES.find((x) => x.id === m)?.name ?? m
export const changesText = (cs: TierChange[]) =>
  cs.map((c) => `${modeName(c.mode)}: ${c.from ?? '未登録'} → ${c.to}`).join(' / ')

export function ApplyPage() {
  const { me, loading } = useMe()
  const [data, setData] = useState<MyApplications | undefined>(undefined)
  const [loadError, setLoadError] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await api<MyApplications>('/api/applications/mine'))
      setLoadError(false)
    } catch {
      setLoadError(true)
    }
  }, [])

  useEffect(() => {
    if (me.user) void load()
  }, [me.user, load])

  return (
    <PortalShell title="ティア申請・昇格試験">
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
      ) : data === undefined ? (
        <p role="status">読み込み中…</p>
      ) : (
        <div className="grid gap-8">
          {data.profile && (
            <p className="text-sm text-muted-foreground">
              登録MCID: <strong className="text-foreground">{data.profile.mcid}</strong> / 地域 {data.profile.region}
            </p>
          )}
          {data.active ? (
            <ApplicationStatus app={data.active} onChange={load} />
          ) : (
            <Tabs defaultValue="tier">
              <TabsList>
                <TabsTrigger value="tier">ティア申請</TabsTrigger>
                <TabsTrigger value="promotion">昇格試験</TabsTrigger>
              </TabsList>
              <TabsContent value="tier">
                <TierApplyForm data={data} onDone={load} />
              </TabsContent>
              <TabsContent value="promotion">
                <PromotionForm data={data} onDone={load} />
              </TabsContent>
            </Tabs>
          )}
          <History items={data.history} />
        </div>
      )}
    </PortalShell>
  )
}

type Check = 'idle' | 'checking' | 'exists' | 'not_found' | 'unknown'

/** 新規ティア申請: カテゴリーは自由に複数選択（全選択も可）。登録済みのカテゴリーは選べない */
function TierApplyForm({ data, onDone }: { data: MyApplications; onDone: () => Promise<void> }) {
  const { profile, registered } = data
  const [mcid, setMcid] = useState('')
  const [region, setRegion] = useState<Region | ''>('')
  const [modes, setModes] = useState<ModeId[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [links, setLinks] = useState('')
  const [check, setCheck] = useState<Check>('idle')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const available = MODES.filter((m) => !registered[m.id])

  const verify = async () => {
    if (!mcid.trim()) return
    setCheck('checking')
    try {
      const r = await api<{ result: Check; message?: string }>(`/api/verify?mcid=${encodeURIComponent(mcid)}`)
      setCheck(r.result)
      setError(r.result === 'not_found' ? (r.message ?? 'このMCIDは見つかりませんでした') : '')
    } catch {
      setCheck('unknown')
    }
  }

  const toggle = (id: ModeId) => setModes((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setError('')
    setPending(true)
    try {
      await api('/api/apply', {
        body: {
          ...(profile ? {} : { mcid, region }),
          modes,
          links: parseLinks(links),
        },
      })
      toast.success('申請しました')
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
    } finally {
      setPending(false)
    }
  }

  if (profile && available.length === 0) {
    return (
      <p className="mt-4 rounded-xl border bg-card p-6 text-sm">
        すべてのカテゴリーでティアが登録済みです。ティアを上げたい場合は「昇格試験」をご利用ください。
      </p>
    )
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 grid gap-6 rounded-xl border bg-card p-6" noValidate>
      {!profile && (
        <>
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
              {check === 'idle' && '入力後、自動で存在を確認します（登録したMCIDは、以後の申請でも使われます）'}
            </p>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">地域</legend>
            <div className="flex gap-4">
              {REGIONS.map((r) => (
                <label key={r} className="flex items-center gap-2">
                  <input type="radio" name="region" value={r} checked={region === r} onChange={() => setRegion(r)} required />
                  {r}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">カテゴリー（複数選択できます）</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {MODES.map((m) => {
            const have = registered[m.id]
            return (
              <label key={m.id} className={`flex items-center gap-2 ${have ? 'opacity-50' : ''}`}>
                <input
                  type="checkbox"
                  checked={modes.includes(m.id)}
                  disabled={!!have}
                  onChange={() => toggle(m.id)}
                />
                {m.name}
                {have && <span className="text-xs text-muted-foreground">（登録済み {have}）</span>}
              </label>
            )
          })}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="justify-self-start"
          onClick={() => setModes(modes.length === available.length ? [] : available.map((m) => m.id))}
        >
          {modes.length === available.length ? '選択を解除' : '選べるものをすべて選択'}
        </Button>
        {profile && Object.keys(registered).length > 0 && (
          <p className="text-xs text-muted-foreground">登録済みのカテゴリーは、新規申請では選べません。</p>
        )}
      </fieldset>

      <EvidenceFields files={files} onFiles={setFiles} links={links} onLinks={setLinks} />

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending || check === 'not_found' || modes.length === 0 || (!profile && (!mcid.trim() || !region))}
      >
        {pending ? '送信中…' : '申請する'}
      </Button>
    </form>
  )
}

/** 昇格試験: ティアを登録済みのカテゴリーでのみ申請できる。申請 = 試験開始確定 */
function PromotionForm({ data, onDone }: { data: MyApplications; onDone: () => Promise<void> }) {
  const { profile, registered } = data
  const [mode, setMode] = useState<ModeId | ''>('')
  const [method, setMethod] = useState<'server' | 'video' | ''>('')
  const [files, setFiles] = useState<File[]>([])
  const [links, setLinks] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const owned = MODES.filter((m) => registered[m.id])

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setError('')
    setPending(true)
    try {
      const linkList = method === 'video' ? parseLinks(links) : []
      const fileList = method === 'video' ? files : []
      await api('/api/promotion', { body: { mode, method, links: linkList, fileCount: fileList.length } })
      toast.success('昇格試験を申請しました')
      for (const f of fileList) {
        try {
          await uploadEvidence(f)
        } catch (upErr) {
          toast.error(`${f.name}: ${upErr instanceof Error ? upErr.message : '送信に失敗しました'}。申請画面からもう一度添付できます`)
        }
      }
      await onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : '申請に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-4 grid gap-4">
      <div className="rounded-xl border border-amber-500/50 bg-card p-4 text-sm">
        <p className="mb-2 font-bold text-amber-400">昇格試験についての注意</p>
        <ul className="grid list-disc gap-1 pl-5">
          <li>昇格試験と書いていますが、登録したときよりパフォーマンスが落ちている場合は、降格することがあります。</li>
          <li>以前と同じパフォーマンスだった場合は、ティアが変動しないこともあります。</li>
          <li>ティアを登録しているカテゴリーでのみ申請できます。</li>
          <li>申請した時点で試験の開始が確定します（運営側で拒否することはできません）。</li>
        </ul>
      </div>

      {!profile || owned.length === 0 ? (
        <p className="rounded-xl border bg-card p-6 text-sm">
          昇格試験は、ティアを登録済みのカテゴリーでのみ受けられます。先に「ティア申請」でティアを登録してください。
        </p>
      ) : (
        <form onSubmit={(e) => void submit(e)} className="grid gap-6 rounded-xl border bg-card p-6" noValidate>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">試験を受けるカテゴリー</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {MODES.map((m) => {
                const have = registered[m.id]
                return (
                  <label key={m.id} className={`flex items-center gap-2 ${have ? '' : 'opacity-40'}`}>
                    <input
                      type="radio"
                      name="promo-mode"
                      checked={mode === m.id}
                      disabled={!have}
                      onChange={() => setMode(m.id)}
                    />
                    {m.name}
                    <span className="text-xs text-muted-foreground">{have ? `（現在 ${have}）` : '（未登録）'}</span>
                  </label>
                )
              })}
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">試験の方法</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="method" checked={method === 'server'} onChange={() => setMethod('server')} />
              <span>
                テスト用サーバー（{TEST_SERVER.address} / {TEST_SERVER.port}）で審査員と戦う
                <span className="block text-xs text-muted-foreground">
                  サーバーでプレイしたあと、試合結果に応じてティアが変動します。
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="method" checked={method === 'video'} onChange={() => setMethod('video')} />
              <span>
                事前のPvPプレイ動画を貼り付ける
                <span className="block text-xs text-muted-foreground">動画を審査員が確認して判断します。</span>
              </span>
            </label>
          </fieldset>

          {method === 'video' && (
            <fieldset className="grid gap-3 rounded-lg border p-4">
              <legend className="px-1 text-sm font-medium">PvPプレイ動画</legend>
              <p className="text-sm font-medium text-amber-400">
                ※捏造・盗用はやめてください。本人のプレイ動画のみを許可します
              </p>
              <FilePicker files={files} onChange={setFiles} />
              <div className="grid gap-2">
                <Label htmlFor="promo-links">動画リンク（1行に1つ、最大{EVIDENCE_MAX_LINKS}つ）</Label>
                <Textarea id="promo-links" value={links} rows={3} onChange={(e) => setLinks(e.target.value)} />
              </div>
              <p className="text-xs text-muted-foreground">リンクかファイルのどちらか1つ以上が必要です。</p>
            </fieldset>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button
            type="submit"
            disabled={
              pending ||
              !mode ||
              !method ||
              (method === 'video' && files.length === 0 && parseLinks(links).length === 0)
            }
          >
            {pending ? '送信中…' : '昇格試験を申請する'}
          </Button>
        </form>
      )}
    </div>
  )
}

function ApplicationStatus({ app, onChange }: { app: MyApplication; onChange: () => Promise<void> }) {
  const lastAppeal = app.appeals[app.appeals.length - 1]
  const isPromo = app.kind === 'promotion'
  return (
    <div className="grid gap-6">
      <section className="grid gap-3 rounded-xl border bg-card p-6" aria-labelledby="app-title">
        <div className="flex items-center justify-between gap-2">
          <h2 id="app-title" className="text-lg font-bold">
            {isPromo ? '昇格試験' : 'ティア申請'}（進行中）
          </h2>
          <Badge variant={app.status === 'interrupted' ? 'destructive' : 'secondary'}>
            {isPromo ? '試験中' : STATUS_LABEL[app.status]}
          </Badge>
        </div>
        <dl className="grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
          <dt className="text-muted-foreground">MCID</dt>
          <dd>{app.mcid}</dd>
          <dt className="text-muted-foreground">地域</dt>
          <dd>{app.region}</dd>
          <dt className="text-muted-foreground">カテゴリー</dt>
          <dd>{app.modes.map(modeName).join('・') || '—'}</dd>
          {isPromo && (
            <>
              <dt className="text-muted-foreground">試験の方法</dt>
              <dd>{app.method === 'server' ? 'テスト用サーバーで審査員と対戦' : 'プレイ動画の審査'}</dd>
            </>
          )}
          <dt className="text-muted-foreground">申請日時</dt>
          <dd>{fmtDate(app.createdAt)}</dd>
        </dl>

        <EvidenceSummary files={app.evidence ?? []} links={app.links ?? []} />
        {app.status !== 'done' && <AddEvidence current={(app.evidence ?? []).length} onDone={onChange} />}

        {app.status === 'pending' && (
          <p className="text-sm">運営がテストを開始するまでお待ちください。結果は右上の通知でお知らせします。</p>
        )}
        {app.status === 'testing' && isPromo && app.method === 'server' && (
          <p className="text-sm">
            テスト用サーバー（統合版）に参加して審査員と対戦してください: <strong>{TEST_SERVER.address}</strong> / ポート{' '}
            <strong>{TEST_SERVER.port}</strong>
          </p>
        )}
        {app.status === 'testing' && isPromo && app.method === 'video' && (
          <p className="text-sm">提出されたプレイ動画を審査員が確認しています。結果は通知でお知らせします。</p>
        )}
        {app.status === 'testing' && !isPromo && app.testType === 'server' && (
          <p className="text-sm">
            テスト用サーバー（統合版）に参加してください: <strong>{TEST_SERVER.address}</strong> / ポート{' '}
            <strong>{TEST_SERVER.port}</strong>
          </p>
        )}
        {app.status === 'testing' && !isPromo && app.testType === 'skip' && (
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

function History({ items }: { items: Application[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="hist-title">
      <h2 id="hist-title" className="mb-3 text-lg font-bold">
        過去の結果
      </h2>
      <ul className="grid gap-2 text-sm">
        {items.map((a) => (
          <li key={a.id} className="rounded-md border bg-card p-3">
            <p className="text-xs text-muted-foreground">
              {fmtDate(a.updatedAt)} ・ {a.kind === 'promotion' ? '昇格試験' : 'ティア申請'} ・ {a.modes.map(modeName).join('・')}
            </p>
            {a.result && (
              <p>
                {{ register: '登録', promote: '昇格', keep: '変動なし', demote: '降格' }[a.result.outcome]}
                {a.result.changes.length > 0 && `：${changesText(a.result.changes)}`}
              </p>
            )}
            {a.result?.reason && <p className="text-muted-foreground">理由：{a.result.reason}</p>}
          </li>
        ))}
      </ul>
    </section>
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
                {fmtDate(a.createdAt)} ・ {a.status === 'pending' ? '審査中' : a.status === 'accepted' ? '受理' : '拒否'}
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
