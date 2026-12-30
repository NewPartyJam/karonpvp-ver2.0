import { useState } from 'react'
import { Bell, LogIn, LogOut } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import type { Notice } from '@/lib/types'

/** ヘッダー右上: ログインボタン / 通知ベル / ログアウト */
export function AuthNav() {
  const { me, loading, refresh } = useMe()
  const [items, setItems] = useState<Notice[] | null>(null)
  const [error, setError] = useState(false)

  if (loading) return <div className="h-9 w-24" aria-hidden="true" />

  if (!me.user) {
    const next = typeof window !== 'undefined' ? window.location.pathname : '/apply'
    return (
      <Button asChild size="sm" variant="outline">
        <a href={`/api/auth/login?next=${encodeURIComponent(next === '/' ? '/apply' : next)}`}>
          <LogIn /> Discordでログイン
        </a>
      </Button>
    )
  }

  const onOpen = async (open: boolean) => {
    if (!open) return
    setError(false)
    try {
      const r = await api<{ notices: Notice[] }>('/api/notifications')
      setItems(r.notices) // 既読にする前の状態を表示（未読の強調を残す）
      if (r.notices.some((n) => !n.read)) {
        await api('/api/notifications/read', { method: 'POST' })
        await refresh()
      }
    } catch {
      setError(true)
    }
  }

  const logout = async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' })
      window.location.reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'ログアウトに失敗しました')
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Popover onOpenChange={(o) => void onOpen(o)}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={me.unread > 0 ? `通知（未読${me.unread}件）` : '通知'}
          >
            <Bell />
            {me.unread > 0 && (
              <span
                className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-red-500 ring-2 ring-background"
                aria-hidden="true"
              />
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="max-h-[70vh] w-[min(24rem,92vw)] overflow-y-auto p-0">
          <div className="border-b px-4 py-3 text-sm font-semibold">あなたへの通知</div>
          {error && <p className="p-4 text-sm text-destructive">通知を読み込めませんでした</p>}
          {!error && items === null && <p className="p-4 text-sm text-muted-foreground">読み込み中…</p>}
          {items?.length === 0 && <p className="p-4 text-sm text-muted-foreground">通知はありません</p>}
          <ul>
            {items?.map((n) => (
              <NoticeItem key={n.id} notice={n} />
            ))}
          </ul>
        </PopoverContent>
      </Popover>
      <span className="hidden max-w-32 truncate text-sm text-muted-foreground sm:inline">{me.user.name}</span>
      <Button variant="ghost" size="icon" onClick={() => void logout()} aria-label="ログアウト">
        <LogOut />
      </Button>
    </div>
  )
}

export function NoticeItem({ notice }: { notice: Notice }) {
  const [replying, setReplying] = useState(false)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  const send = async () => {
    setPending(true)
    try {
      await api(`/api/notifications/${encodeURIComponent(notice.id)}/reply`, {
        body: { message },
      })
      toast.success('返信を送信しました')
      setMessage('')
      setReplying(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <li className={`border-b px-4 py-3 last:border-b-0 ${notice.read ? '' : 'bg-accent/40'}`}>
      <div className="flex items-baseline justify-between gap-2">
        <strong className="text-sm">{notice.title}</strong>
        <time className="shrink-0 text-xs text-muted-foreground">{fmtDate(notice.createdAt)}</time>
      </div>
      <p className="text-xs text-muted-foreground">送り主: {notice.from}</p>
      <p className="mt-1 text-sm break-words whitespace-pre-wrap">{notice.body}</p>
      {notice.replyable &&
        (replying ? (
          <div className="mt-2 grid gap-2">
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={1000}
              aria-label="返信内容"
              placeholder="返信を入力…"
            />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setReplying(false)}>
                キャンセル
              </Button>
              <Button size="sm" disabled={pending || !message.trim()} onClick={() => void send()}>
                送信
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setReplying(true)}>
            返信
          </Button>
        ))}
    </li>
  )
}
