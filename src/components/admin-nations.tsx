import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { norm, type PlayerInput } from '@/data/rankings'
import { api } from '@/lib/api'
import { NATION_FLAG_MAX_LENGTH, nationOf, type Nation } from '@/lib/nations'

/** 国旗画像を長辺256pxまで縮小して data URL にする */
async function toFlagDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** 国家の追加・編集・削除 */
export function NationsTab() {
  const [data, setData] = useState<{ nations: Nation[]; players: PlayerInput[] } | null>(null)
  const [error, setError] = useState(false)
  const [editing, setEditing] = useState<Nation | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      const [n, p] = await Promise.all([
        api<{ nations: Nation[] }>('/api/admin/nations'),
        api<{ players: PlayerInput[] }>('/api/admin/players'),
      ])
      setData({ nations: n.nations, players: p.players })
      setError(false)
    } catch {
      setError(true)
    }
  }, [])
  useEffect(() => void load(), [load])

  if (error) return <p role="alert" className="mt-4 text-destructive">読み込めませんでした</p>
  if (!data) return <p role="status" className="mt-4">読み込み中…</p>

  return (
    <div className="mt-4 grid gap-3">
      <Button className="justify-self-start" onClick={() => setEditing('new')}>国家を追加</Button>
      <ul className="grid gap-2">
        {data.nations.map((n) => (
          <li key={n.id} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
            <span className="flex items-center gap-3">
              <img src={n.flag} alt="" className="h-8 w-12 rounded border-2 object-contain" style={{ borderColor: n.color }} />
              <strong>{n.name}</strong>
              <span className="text-muted-foreground">{n.members.length}人</span>
            </span>
            <Button size="sm" variant="outline" onClick={() => setEditing(n)}>編集</Button>
          </li>
        ))}
        {data.nations.length === 0 && <li className="text-sm text-muted-foreground">国家はまだありません。</li>}
      </ul>
      {editing && (
        <NationEditor
          key={editing === 'new' ? 'new' : editing.id}
          nation={editing === 'new' ? null : editing}
          nations={data.nations}
          players={data.players}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      )}
    </div>
  )
}

function NationEditor({
  nation,
  nations,
  players,
  onClose,
  onSaved,
}: {
  nation: Nation | null
  nations: Nation[]
  players: PlayerInput[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [name, setName] = useState(nation?.name ?? '')
  const [flag, setFlag] = useState(nation?.flag ?? '')
  const [color, setColor] = useState(nation?.color ?? '#e8b43c')
  const [link, setLink] = useState(nation?.link ?? '')
  const [members, setMembers] = useState<string[]>(nation?.members ?? [])
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  const others = nations.filter((n) => n.id !== nation?.id)
  const has = (mcid: string) => members.some((m) => norm(m) === norm(mcid))
  const toggle = (mcid: string) =>
    setMembers((c) => (has(mcid) ? c.filter((m) => norm(m) !== norm(mcid)) : [...c, mcid]))
  // 削除済みの選手がメンバーに残っていても外せるように、一覧に含める
  const names = [...players.map((p) => p.name), ...members.filter((m) => !players.some((p) => norm(p.name) === norm(m)))]
  const shown = names.filter((n) => n.toLowerCase().includes(query.trim().toLowerCase()))

  const pickFlag = async (file: File | undefined) => {
    if (!file) return
    try {
      const url = await toFlagDataUrl(file)
      if (url.length > NATION_FLAG_MAX_LENGTH) throw new Error('too large')
      setFlag(url)
      setError('')
    } catch {
      setError('この画像は使えません。別の画像を選んでください')
    }
  }

  const run = async (path: string, body: unknown, done: string) => {
    setPending(true)
    setError('')
    try {
      await api(path, { body })
      toast.success(done)
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました')
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void run('/api/admin/nations/save', { id: nation?.id, name, flag, color, link, members }, '保存しました')
          }}
        >
          <DialogHeader>
            <DialogTitle>{nation ? `${nation.name} を編集` : '国家を追加'}</DialogTitle>
            <DialogDescription>保存すると、国家ランキングに反映されます。</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="na-flag">国旗（画像）</Label>
            <Input id="na-flag" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void pickFlag(e.target.files?.[0])} />
            {flag && <img src={flag} alt="国旗のプレビュー" className="h-20 justify-self-start rounded border-4" style={{ borderColor: color }} />}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="na-name">国名</Label>
            <Input id="na-name" value={name} maxLength={30} required onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="na-color">アバターカラー</Label>
            <input id="na-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-16" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="na-link">リンク（Mapの URL）</Label>
            <Input id="na-link" type="url" value={link} maxLength={500} required placeholder="https://" onChange={(e) => setLink(e.target.value)} />
          </div>
          <fieldset className="grid gap-2 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">メンバー（{members.length}人）</legend>
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="MCIDで検索" aria-label="メンバーをMCIDで検索" />
            <div className="grid max-h-48 gap-1 overflow-y-auto">
              {shown.map((mcid) => {
                const taken = nationOf(others, mcid)
                return (
                  <label key={mcid} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={has(mcid)} disabled={!!taken && !has(mcid)} onChange={() => toggle(mcid)} />
                    {mcid}
                    {taken && <span className="text-muted-foreground">（{taken.name}に所属）</span>}
                  </label>
                )
              })}
            </div>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="sm:justify-between">
            {nation ? (
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(`${nation.name} を削除します。よろしいですか？`)) void run('/api/admin/nations/remove', { id: nation.id }, '削除しました')
                }}
              >
                国家を削除
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>キャンセル</Button>
              <Button type="submit" disabled={pending || !name.trim() || !flag || !link.trim() || members.length === 0}>保存</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
