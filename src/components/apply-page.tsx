import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import {
  AddEvidence,
  EvidenceFields,
  EvidenceSummary,
  parseLinks,
  uploadEvidence,
} from '@/components/evidence-field'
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
import { MODES, type ModeId } from '@/data/rankings'
import { ApiError, api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import {
  REGIONS,
  type Application,
  type MyApplication,
  type MyApplications,
  type Region,
  type TierChange,
} from '@/lib/types'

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


/** 情報不足で受け付けられなかったときの案内。「こちら」から異議を申し立てる */
function InsufficientNotice({ onObjection }: { onObjection: () => void }) {
  return (
    <p role="alert" className="rounded-md border border-destructive/60 p-3 text-sm text-destructive">
      情報が不足しているため、申請を受け付けられませんでした。<strong>play.karon.jp</strong>
      からかろEarthのサーバーに参加して、名を広めるか、PvPプレイ動画を作成してください。異議がある場合は
      <button type="button" className="mx-0.5 font-bold underline underline-offset-2" onClick={onObjection}>
        こちら
      </button>
      から申し立てできます。
    </p>
  )
}

/** 異議申し立ての確認。Java Edition の MCID は任意（見つからなければ送信できない） */
function ObjectionDialog({
  open,
  onClose,
  onSend,
}: {
  open: boolean
  onClose: () => void
  onSend: (javaMcid: string) => Promise<void>
}) {
  const [java, setJava] = useState('')
  const [check, setCheck] = useState<'idle' | 'checking' | 'exists' | 'not_found' | 'unknown'>('idle')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const verify = async () => {
    if (!java.trim()) return
    setCheck('checking')
    try {
      const r = await api<{ result: typeof check }>(`/api/verify?edition=java&mcid=${encodeURIComponent(java.trim())}`)
      setCheck(r.result)
    } catch {
      setCheck('unknown')
    }
  }

  const send = async () => {
    setPending(true)
    setError('')
    try {
      await onSend(java.trim())
    } catch (e) {
      setError(e instanceof Error ? e.message : '送信に失敗しました')
      if (e instanceof ApiError && e.code === 'java_not_found') setCheck('not_found')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>異議を申し立てる</DialogTitle>
          <DialogDescription className="leading-relaxed">
            異議を運営に通知します。異議を受け付けたモデレーターは、あなたのプレイヤー情報を参考に、知名度に基づいた強さを審査します。知名度が不足している場合、異議申し立ては却下されます。却下された異議に不服がある場合は、サポートメニューから運営に直接お問い合わせください。
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <Label htmlFor="java-mcid">
            Java EditionのMCID <span className="text-muted-foreground">（任意）</span>
          </Label>
          <Input
            id="java-mcid"
            value={java}
            maxLength={16}
            autoComplete="off"
            aria-invalid={check === 'not_found'}
            onChange={(e) => {
              setJava(e.target.value)
              setCheck('idle')
              setError('')
            }}
            onBlur={() => void verify()}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            審査員は、知名度を調べるため、Java Editionでの知名度も確認する場合があります。Java Editionをお持ちでない場合や、公開したくない場合は、この項目をスキップしてください。なお、記入してもティアの選定が確実になるわけではありません。ご了承ください。
          </p>
          <p className="text-xs" role="status">
            {check === 'checking' && '照合中…'}
            {check === 'exists' && '✓ MCIDを確認できました'}
            {check === 'not_found' && <span className="text-destructive">このMCIDは見つかりませんでした</span>}
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            キャンセル
          </Button>
          <Button type="button" disabled={pending || check === 'not_found' || check === 'checking'} onClick={() => void send()}>
            異議を送信
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** 新規ティア申請: カテゴリーは自由に複数選択（全選択も可）。登録済みのカテゴリーは選べない */
function TierApplyForm({ data, onDone }: { data: MyApplications; onDone: () => Promise<void> }) {
  const { profile, registered } = data
  const [mcid, setMcid] = useState('')
  const [region, setRegion] = useState<Region | ''>('')
  const [modes, setModes] = useState<ModeId[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [links, setLinks] = useState('')
  const [achievements, setAchievements] = useState('')
  const [insufficient, setInsufficient] = useState(false)
  const [objecting, setObjecting] = useState(false)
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

  const send = async (objection?: { javaMcid?: string }) => {
    await api('/api/apply', {
      body: {
        ...(profile ? {} : { mcid, region }),
        modes,
        links: parseLinks(links),
        fileCount: files.length,
        achievements,
        ...(objection ? { objection: { javaMcid: objection.javaMcid || undefined } } : {}),
      },
    })
    toast.success(objection ? '異議を送信しました' : '申請しました')
    for (const f of files) {
      try {
        await uploadEvidence(f)
      } catch (upErr) {
        toast.error(`${f.name}: ${upErr instanceof Error ? upErr.message : '送信に失敗しました'}。申請画面からもう一度添付できます`)
      }
    }
    await onDone()
  }

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setError('')
    setInsufficient(false)
    setPending(true)
    try {
      await send()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'insufficient') setInsufficient(true)
      else setError(err instanceof Error ? err.message : '申請に失敗しました')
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

      <EvidenceFields
        files={files}
        onFiles={setFiles}
        links={links}
        onLinks={setLinks}
        achievements={achievements}
        onAchievements={setAchievements}
      />

      {insufficient && <InsufficientNotice onObjection={() => setObjecting(true)} />}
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
      <ObjectionDialog
        open={objecting}
        onClose={() => setObjecting(false)}
        onSend={async (javaMcid) => {
          await send({ javaMcid })
          setObjecting(false)
        }}
      />
    </form>
  )
}

/** 昇格試験: ティアを登録済みのカテゴリーでのみ申請できる。申請された時点で審査が確定する */
function PromotionForm({ data, onDone }: { data: MyApplications; onDone: () => Promise<void> }) {
  const { profile, registered } = data
  const [mode, setMode] = useState<ModeId | ''>('')
  const [files, setFiles] = useState<File[]>([])
  const [links, setLinks] = useState('')
  const [achievements, setAchievements] = useState('')
  const [insufficient, setInsufficient] = useState(false)
  const [objecting, setObjecting] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  const owned = MODES.filter((m) => registered[m.id])

  const send = async (objection?: { javaMcid?: string }) => {
    await api('/api/promotion', {
      body: {
        mode,
        links: parseLinks(links),
        fileCount: files.length,
        achievements,
        ...(objection ? { objection: { javaMcid: objection.javaMcid || undefined } } : {}),
      },
    })
    toast.success(objection ? '異議を送信しました' : '昇格試験を申請しました')
    for (const f of files) {
      try {
        await uploadEvidence(f)
      } catch (upErr) {
        toast.error(`${f.name}: ${upErr instanceof Error ? upErr.message : '送信に失敗しました'}。申請画面からもう一度添付できます`)
      }
    }
    await onDone()
  }

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setError('')
    setInsufficient(false)
    setPending(true)
    try {
      await send()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'insufficient') setInsufficient(true)
      else setError(err instanceof Error ? err.message : '申請に失敗しました')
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
          <li>申請した時点で審査が確定します（運営側で拒否することはできません）。</li>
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

          <EvidenceFields
            files={files}
            onFiles={setFiles}
            links={links}
            onLinks={setLinks}
            achievements={achievements}
            onAchievements={setAchievements}
          />

          {insufficient && <InsufficientNotice onObjection={() => setObjecting(true)} />}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending || !mode}>
            {pending ? '送信中…' : '昇格試験を申請する'}
          </Button>
          <ObjectionDialog
            open={objecting}
            onClose={() => setObjecting(false)}
            onSend={async (javaMcid) => {
              await send({ javaMcid })
              setObjecting(false)
            }}
          />
        </form>
      )}
    </div>
  )
}

function ApplicationStatus({ app, onChange }: { app: MyApplication; onChange: () => Promise<void> }) {
  const isPromo = app.kind === 'promotion'
  return (
    <section className="grid gap-3 rounded-xl border bg-card p-6" aria-labelledby="app-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="app-title" className="text-lg font-bold">
          {isPromo ? '昇格試験' : 'ティア申請'}（{app.via === 'objection' ? '異議申し立て・' : ''}審査中）
        </h2>
        <Badge variant="secondary">審査中</Badge>
      </div>
      <dl className="grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
        <dt className="text-muted-foreground">MCID</dt>
        <dd>{app.mcid}</dd>
        <dt className="text-muted-foreground">地域</dt>
        <dd>{app.region}</dd>
        <dt className="text-muted-foreground">カテゴリー</dt>
        <dd>{app.modes.map(modeName).join('・') || '—'}</dd>
        {app.javaMcid && (
          <>
            <dt className="text-muted-foreground">Java MCID</dt>
            <dd>{app.javaMcid}</dd>
          </>
        )}
        <dt className="text-muted-foreground">申請日時</dt>
        <dd>{fmtDate(app.createdAt)}</dd>
      </dl>

      {app.achievements && (
        <div className="grid gap-1 text-sm">
          <span className="text-muted-foreground">記入した実績</span>
          <p className="whitespace-pre-wrap">{app.achievements}</p>
        </div>
      )}
      <EvidenceSummary files={app.evidence ?? []} links={app.links ?? []} />
      <AddEvidence current={(app.evidence ?? []).length} onDone={onChange} />

      <p className="text-sm">
        {app.via === 'objection'
          ? 'モデレーターが、あなたのプレイヤー情報を参考に審査しています。結果は右上の通知でお知らせします。'
          : '審査員が提出内容を確認しています。結果は右上の通知でお知らせします。'}
      </p>
    </section>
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
                {{ register: '登録', promote: '昇格', keep: '変動なし', demote: '降格', reject: '棄却' }[a.result.outcome]}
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
