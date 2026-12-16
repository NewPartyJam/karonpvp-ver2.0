import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_FILES,
  EVIDENCE_MAX_LINKS,
  EVIDENCE_TYPES,
  type EvidenceFile,
} from '@/lib/types'

const ACCEPT = Object.keys(EVIDENCE_TYPES).join(',')
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`

/** 選んだファイルが条件に合うか。合わなければ理由を返す */
function checkFile(file: File): string | null {
  if (!(file.type in EVIDENCE_TYPES)) return `${file.name}: この形式は添付できません`
  if (file.size > EVIDENCE_MAX_BYTES) return `${file.name}: 5MBまでです（${mb(file.size)}）`
  if (file.size === 0) return `${file.name}: ファイルが空です`
  return null
}

export async function uploadEvidence(file: File): Promise<void> {
  const res = await fetch(`/api/applications/mine/evidence?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': file.type, 'X-Upload': '1' },
    body: file,
  })
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(data?.error ?? 'アップロードに失敗しました')
  }
}

export function parseLinks(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

/** ファイル選択（最大3つ・各5MB）。remaining は追加できる残り枚数 */
export function FilePicker({
  files,
  onChange,
  remaining = EVIDENCE_MAX_FILES,
}: {
  files: File[]
  onChange: (files: File[]) => void
  remaining?: number
}) {
  const input = useRef<HTMLInputElement>(null)

  const add = (picked: FileList | null) => {
    if (!picked) return
    const next = [...files]
    for (const f of Array.from(picked)) {
      const problem = checkFile(f)
      if (problem) {
        toast.error(problem)
      } else if (next.length >= remaining) {
        toast.error(`添付できるファイルは${EVIDENCE_MAX_FILES}個までです`)
        break
      } else {
        next.push(f)
      }
    }
    onChange(next)
    if (input.current) input.current.value = ''
  }

  return (
    <div className="grid gap-2">
      <input
        ref={input}
        id="evidence-files"
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        onChange={(e) => add(e.target.files)}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        disabled={files.length >= remaining}
        onClick={() => input.current?.click()}
      >
        画像・動画・ファイルを選ぶ
      </Button>
      <p className="text-xs text-muted-foreground">
        最大{EVIDENCE_MAX_FILES}個・1つ5MBまで（png / jpg / gif / webp / mp4 / webm / mov / pdf / txt / zip）。
        長い動画はファイルではなく、下の動画リンクをお使いください。
      </p>
      {files.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5">
              <span className="truncate">
                {f.name} <span className="text-muted-foreground">({mb(f.size)})</span>
              </span>
              <Button type="button" size="xs" variant="ghost" onClick={() => onChange(files.filter((_, j) => j !== i))}>
                外す
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** 申請フォーム用: 任意項目のまとまり */
export function EvidenceFields({
  files,
  onFiles,
  links,
  onLinks,
}: {
  files: File[]
  onFiles: (f: File[]) => void
  links: string
  onLinks: (v: string) => void
}) {
  return (
    <fieldset className="grid gap-3 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">
        PvPプレイ動画の貼り付け（審査員がチェックし、暫定ティアを作成します）<span className="text-muted-foreground">【任意】</span>
      </legend>
      <p className="text-sm font-medium text-amber-400">
        ※捏造・盗用はやめてください。本人のプレイ動画のみを許可します
      </p>
      <FilePicker files={files} onChange={onFiles} />
      <div className="grid gap-2">
        <Label htmlFor="evidence-links">動画リンク（YouTube・Medalなど。1行に1つ、最大{EVIDENCE_MAX_LINKS}つ）</Label>
        <Textarea
          id="evidence-links"
          value={links}
          rows={3}
          placeholder={'https://www.youtube.com/watch?v=...'}
          onChange={(e) => onLinks(e.target.value)}
        />
      </div>
    </fieldset>
  )
}

/** 提出済みの添付を、申請者本人に見せる（ファイル名のみ） */
export function EvidenceSummary({ files, links }: { files: EvidenceFile[]; links: string[] }) {
  if (files.length === 0 && links.length === 0) return null
  return (
    <div className="grid gap-1 text-sm">
      <span className="text-muted-foreground">提出したプレイ動画</span>
      <ul className="grid gap-1">
        {files.map((f) => (
          <li key={f.id}>
            📎 {f.name} <span className="text-muted-foreground">({mb(f.size)})</span>
          </li>
        ))}
        {links.map((l) => (
          <li key={l} className="break-all">
            🔗 {l}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 申請済みの画面から、あとで添付を追加する */
export function AddEvidence({ current, onDone }: { current: number; onDone: () => Promise<void> }) {
  const [files, setFiles] = useState<File[]>([])
  const [pending, setPending] = useState(false)
  const remaining = EVIDENCE_MAX_FILES - current
  if (remaining <= 0) return null

  const send = async () => {
    setPending(true)
    try {
      for (const f of files) await uploadEvidence(f)
      toast.success('添付しました')
      setFiles([])
      await onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'アップロードに失敗しました')
      await onDone()
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="grid gap-2 border-t pt-4">
      <p className="text-sm font-medium">プレイ動画を追加する（任意）</p>
      <p className="text-sm font-medium text-amber-400">※捏造・盗用はやめてください。本人のプレイ動画のみを許可します</p>
      <FilePicker files={files} onChange={setFiles} remaining={remaining} />
      {files.length > 0 && (
        <Button size="sm" className="justify-self-start" disabled={pending} onClick={() => void send()}>
          {pending ? '送信中…' : '添付する'}
        </Button>
      )}
    </div>
  )
}
