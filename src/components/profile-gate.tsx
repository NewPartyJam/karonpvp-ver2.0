import { useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { toast } from 'sonner'

import { FraudAppealForm, GateNotices } from '@/components/gate-extras'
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
import { ApiError, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { REGIONS, REGION_NAMES, type Region } from '@/lib/types'

/**
 * ログイン直後に、MCIDと地域の登録を必須にする。
 * （運営が先に選手を追加している場合でも、本人のMCIDを連携しないと昇格試験などを受けられないため）
 */
export function ProfileGate() {
  const { me, refresh } = useMe()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  if (!me.user) return null
  if (me.banned) return <BannedNotice />
  // サポートへの問い合わせは、MCIDを登録していなくてもできる
  if (!me.needsProfile || pathname === '/support') return null
  return <ProfileDialog onDone={refresh} />
}

function ProfileDialog({ onDone }: { onDone: () => Promise<void> }) {
  const [mcid, setMcid] = useState('')
  const [region, setRegion] = useState<Region | ''>('')
  const [check, setCheck] = useState<'idle' | 'checking' | 'exists' | 'not_found' | 'unknown'>('idle')
  const [error, setError] = useState('')
  const [taken, setTaken] = useState(false)
  const [pending, setPending] = useState(false)
  const [fraudMcid, setFraudMcid] = useState('')

  const verify = async () => {
    if (!mcid.trim()) return
    setCheck('checking')
    try {
      const r = await api<{ result: typeof check; message?: string }>(`/api/verify?mcid=${encodeURIComponent(mcid)}`)
      setCheck(r.result)
      setError(r.result === 'not_found' ? (r.message ?? 'このMCIDは見つかりませんでした') : '')
    } catch {
      setCheck('unknown')
    }
  }

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setPending(true)
    setError('')
    setTaken(false)
    setFraudMcid('')
    try {
      await api('/api/profile', { body: { mcid, region } })
      toast.success('MCIDと地域を登録しました')
      await onDone()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'mcid_taken') setTaken(true)
      else {
        setError(err instanceof Error ? err.message : '登録に失敗しました')
        if (err instanceof ApiError && err.code === 'mcid_fraud') setFraudMcid(mcid)
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        showCloseButton={false}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        className="max-h-[92vh] overflow-y-auto"
      >
        <form onSubmit={(e) => void submit(e)} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>最初に、MCIDと地域を登録してください</DialogTitle>
            <DialogDescription className="leading-relaxed">
              ティア申請・昇格試験には、あなたのMCID（統合版のゲーマータグ）と地域が必要です。すでにティアが登録されている方も、ここで入力してください。
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-2">
            <Label htmlFor="gate-mcid">MCID（統合版のゲーマータグ）</Label>
            <Input
              id="gate-mcid"
              value={mcid}
              maxLength={16}
              autoComplete="off"
              aria-invalid={check === 'not_found'}
              onChange={(e) => {
                setMcid(e.target.value)
                setCheck('idle')
                setError('')
                setTaken(false)
                setFraudMcid('')
              }}
              onBlur={() => void verify()}
            />
            <p className="text-xs text-muted-foreground" role="status">
              {check === 'checking' && '照合中…'}
              {check === 'exists' && '✓ MCIDを確認できました'}
              {check === 'unknown' && '照合サービスに接続できませんでした。登録後に運営が確認します'}
              {check === 'idle' && '登録したMCIDは、あなたのアカウントに紐づけられます'}
            </p>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">地域</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {REGIONS.map((r) => (
                <label key={r} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="gate-region" checked={region === r} onChange={() => setRegion(r)} />
                  {r}
                  <span className="text-xs text-muted-foreground">{REGION_NAMES[r]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {taken && (
            <p role="alert" className="rounded-md border border-destructive/60 p-3 text-sm text-destructive">
              このMCIDはすでに他の人に使われています。心当たりがありませんか？{' '}
              <Link to="/support" className="font-bold underline underline-offset-2">
                カスタマーサポート
              </Link>
              にご連絡ください。
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          {fraudMcid && <FraudAppealForm key={fraudMcid} mcid={fraudMcid} />}

          <DialogFooter>
            <Button type="submit" disabled={pending || check === 'not_found' || !mcid.trim() || !region}>
              {pending ? '登録中…' : '登録する'}
            </Button>
          </DialogFooter>
        </form>
        <GateNotices />
      </DialogContent>
    </Dialog>
  )
}

function BannedNotice() {
  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' })
    } finally {
      window.location.reload()
    }
  }
  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        showCloseButton={false}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>このアカウントは利用できません</DialogTitle>
          <DialogDescription className="leading-relaxed">
            運営によって、このアカウントの利用が停止されています。心当たりがない場合は、Discordで運営にご連絡ください。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => void logout()}>
            ログアウト
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
