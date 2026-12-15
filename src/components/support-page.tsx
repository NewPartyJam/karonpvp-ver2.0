import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { LoginRequired, PortalShell } from '@/components/portal-shell'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { api, fmtDate } from '@/lib/api'
import { useMe } from '@/lib/me'
import type { SupportThread } from '@/lib/types'

export function SupportPage() {
  const { me, loading } = useMe()
  const [threads, setThreads] = useState<SupportThread[] | null>(null)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)

  const load = useCallback(async () => {
    try {
      setThreads((await api<{ threads: SupportThread[] }>('/api/support')).threads)
    } catch {
      toast.error('サポート履歴を読み込めませんでした')
    }
  }, [])

  useEffect(() => {
    if (me.user) void load()
  }, [me.user, load])

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault()
    setPending(true)
    try {
      await api('/api/support', { body: { message } })
      toast.success('運営に送信しました。返信は通知に届きます')
      setMessage('')
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '送信に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <PortalShell title="サポート">
      {loading ? (
        <p role="status">読み込み中…</p>
      ) : !me.user ? (
        <LoginRequired next="/support" />
      ) : (
        <div className="grid gap-8">
          <form onSubmit={(e) => void submit(e)} className="grid gap-3 rounded-xl border bg-card p-6">
            <Label htmlFor="support-msg">運営へのメッセージ</Label>
            <Textarea
              id="support-msg"
              value={message}
              maxLength={2000}
              required
              onChange={(e) => setMessage(e.target.value)}
            />
            <Button type="submit" disabled={pending || !message.trim()} className="justify-self-end">
              送信
            </Button>
          </form>

          <section aria-labelledby="hist">
            <h2 id="hist" className="mb-3 text-lg font-bold">
              送信履歴
            </h2>
            {threads === null ? (
              <p role="status">読み込み中…</p>
            ) : threads.length === 0 ? (
              <p className="text-sm text-muted-foreground">まだ送信したメッセージはありません。</p>
            ) : (
              <ul className="grid gap-3">
                {threads.map((t) => (
                  <li key={t.id} className="grid gap-2 rounded-md border bg-card p-4 text-sm">
                    {t.messages.map((m) => (
                      <div key={m.createdAt + m.from} className={m.from === 'staff' ? 'text-primary' : ''}>
                        <span className="text-xs text-muted-foreground">
                          {m.from === 'staff' ? 'サポートチーム' : 'あなた'} ・ {fmtDate(m.createdAt)}
                        </span>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </PortalShell>
  )
}
