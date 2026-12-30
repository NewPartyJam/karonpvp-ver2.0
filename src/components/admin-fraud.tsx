import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, fmtDate } from '@/lib/api'
import type { FraudAppeal } from '@/lib/types'

/** MCID連携解除ボタン。理由（不正登録 / その他）を選んで解除する */
export function UnlinkButton({ userId, mcid, onDone }: { userId: string; mcid: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<'fraud' | 'other' | ''>('')
  const [detail, setDetail] = useState('')
  const [pending, setPending] = useState(false)

  const submit = async () => {
    setPending(true)
    try {
      await api(`/api/admin/users/${encodeURIComponent(userId)}/unlink`, { body: { reason, detail } })
      toast.success('連携を解除しました')
      setOpen(false)
      await onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        MCID連携を解除
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{mcid} の連携を解除</DialogTitle>
            <DialogDescription>理由を選んでください。理由は本人に通知されます。</DialogDescription>
          </DialogHeader>
          <fieldset className="grid gap-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="radio" name="unlink-reason" checked={reason === 'fraud'} onChange={() => setReason('fraud')} />
              不正登録（このMCIDは再登録できなくなり、選手のDiscord IDも削除します）
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="unlink-reason" checked={reason === 'other'} onChange={() => setReason('other')} />
              その他（同じMCIDを再登録できます）
            </label>
          </fieldset>
          <Label htmlFor="unlink-detail">補足（任意・本人に通知されます）</Label>
          <Textarea id="unlink-detail" value={detail} maxLength={1000} onChange={(e) => setDetail(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>キャンセル</Button>
            <Button disabled={pending || !reason} onClick={() => void submit()}>解除する</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** 不正登録への異議申し立ての一覧。受諾・拒否を選ぶ */
export function AppealsTab({ onChanged }: { onChanged: () => Promise<void> }) {
  const [appeals, setAppeals] = useState<FraudAppeal[] | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setAppeals((await api<{ appeals: FraudAppeal[] }>('/api/admin/appeals')).appeals)
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])

  const decide = async (a: FraudAppeal, accept: boolean) => {
    if (!window.confirm(`${a.mcid} の異議申し立てを${accept ? '受諾' : '拒否'}します。よろしいですか？`)) return
    setBusy(true)
    try {
      await api(`/api/admin/appeals/${encodeURIComponent(a.id)}/decide`, { body: { accept } })
      toast.success(accept ? '受諾しました' : '拒否しました')
      await load()
      await onChanged()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '失敗しました')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <p role="alert" className="mt-4 text-destructive">読み込めませんでした</p>
  if (!appeals) return <p role="status" className="mt-4">読み込み中…</p>
  if (appeals.length === 0) return <p className="mt-4 text-sm text-muted-foreground">対応待ちの異議申し立てはありません。</p>

  return (
    <ul className="mt-4 grid gap-3">
      {appeals.map((a) => (
        <li key={a.id} className="grid gap-2 rounded-xl border bg-card p-3 text-sm">
          <p><strong>{a.mcid}</strong> ・ {a.userName}（Discord ID: {a.userId}）・ {fmtDate(a.createdAt)}</p>
          <p className="break-words whitespace-pre-wrap">{a.message}</p>
          {a.screenshot && <img src={a.screenshot} alt="添付されたスクリーンショット" className="max-h-96 max-w-full justify-self-start rounded-md border" />}
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => void decide(a, true)}>受諾</Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void decide(a, false)}>拒否</Button>
          </div>
        </li>
      ))}
    </ul>
  )
}
