import { useState } from 'react'
import { toast } from 'sonner'

import { NoticeItem } from '@/components/auth-nav'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { APPEAL_SCREENSHOT_MAX_LENGTH, type Notice } from '@/lib/types'

/** MCID未登録の画面（連携解除の直後など）でも、通知だけは読めるようにする */
export function GateNotices() {
  const { me, refresh } = useMe()
  const [items, setItems] = useState<Notice[] | null>(null)
  const [open, setOpen] = useState(false)

  const toggle = async () => {
    setOpen(!open)
    if (open) return
    try {
      const r = await api<{ notices: Notice[] }>('/api/notifications')
      setItems(r.notices)
      if (r.notices.some((n) => !n.read)) {
        await api('/api/notifications/read', { method: 'POST' })
        await refresh()
      }
    } catch {
      toast.error('通知を読み込めませんでした')
    }
  }

  return (
    <div className="grid gap-2">
      <Button type="button" variant="outline" aria-expanded={open} onClick={() => void toggle()}>
        通知を見る{me.unread > 0 && `（未読${me.unread}件）`}
      </Button>
      {open && (
        <ul className="max-h-56 overflow-y-auto rounded-md border">
          {items === null && <li className="p-3 text-sm text-muted-foreground">読み込み中…</li>}
          {items?.length === 0 && <li className="p-3 text-sm text-muted-foreground">通知はありません</li>}
          {items?.map((n) => <NoticeItem key={n.id} notice={n} />)}
        </ul>
      )}
    </div>
  )
}

/** スクリーンショットを長辺1600pxまでのJPEGに縮小する */
async function toDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

/** 不正登録と認定されたMCIDを入力したときの異議申し立て */
export function FraudAppealForm({ mcid }: { mcid: string }) {
  const [message, setMessage] = useState('')
  const [screenshot, setScreenshot] = useState('')
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  const pick = async (file: File | undefined) => {
    setScreenshot('')
    setError('')
    if (!file) return
    try {
      const url = await toDataUrl(file)
      if (url.length > APPEAL_SCREENSHOT_MAX_LENGTH) throw new Error('too large')
      setScreenshot(url)
    } catch {
      setError('この画像は添付できません。別の画像を選んでください')
    }
  }

  const send = async () => {
    setPending(true)
    setError('')
    try {
      await api('/api/appeals', { body: { mcid, message, screenshot: screenshot || undefined } })
      setSent(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  if (sent) return <p role="status" className="text-sm">異議申し立てを送信しました。結果は通知でお知らせします。</p>

  return (
    <div className="grid gap-2 rounded-md border p-3">
      <Label htmlFor="appeal-message">異議申し立て</Label>
      <Textarea id="appeal-message" value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder="ご本人のMCIDである理由を書いてください" />
      <Label htmlFor="appeal-shot">スクリーンショット（任意）</Label>
      <input id="appeal-shot" type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" onChange={(e) => void pick(e.target.files?.[0])} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="button" disabled={pending || !message.trim()} onClick={() => void send()}>
        異議申し立てを送信
      </Button>
    </div>
  )
}
