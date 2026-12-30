/**
 * プレイヤーのスキン（顔）を表示する。スキンが取得できない間・取得できなかった場合は、
 * 名前から生成した8×8のピクセルアートを表示する。
 */
import { useEffect, useState } from 'react'

import { useSkinTexture } from '@/lib/skins'

const SKINS = ['#f2c7a0', '#e0ac7e', '#c68a5c', '#8d5a3b', '#f6d5b8', '#b97a56']
const HAIR = ['#2a1d14', '#4b3020', '#111318', '#7a5230', '#d9b45a', '#c4c8d0', '#6b2a2a', '#2f3e66']
const EYES = ['#3d6fd1', '#2d8a52', '#5a3b22', '#7b3fb8', '#1d1d1d', '#c0392b']
const ACCENT = ['#ffb927', '#59c3ff', '#ff6b8b', '#7ee081', '#b38cff', '#ffffff']

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function pick<T>(list: T[], n: number): T {
  return list[n % list.length]
}

function PixelFallback({
  name,
  size = 40,
  className,
}: {
  name: string
  size?: number
  className?: string
}) {
  const h = hash(name)
  const skin = pick(SKINS, h)
  const hair = pick(HAIR, h >>> 3)
  const eye = pick(EYES, h >>> 6)
  const accent = pick(ACCENT, h >>> 9)
  const fringe = (h >>> 12) % 4
  const hasBand = ((h >>> 15) & 3) === 0
  const hasBeard = ((h >>> 17) & 7) === 0

  const cells: { x: number; y: number; c: string }[] = []
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let c = skin
      if (y < 2) c = hair
      if (y === 2 && (x === 0 || x === 7 || (fringe > 0 && (x + fringe) % 3 === 0)))
        c = hair
      if (y === 3 && (x === 0 || x === 7) && fringe > 1) c = hair
      if (hasBand && y === 1) c = accent
      if (y === 4 && (x === 1 || x === 5)) c = '#ffffff'
      if (y === 4 && (x === 2 || x === 6)) c = eye
      if (y === 6 && x >= 3 && x <= 4) c = '#8a4f3a'
      if (hasBeard && y >= 6 && x > 0 && x < 7 && !(y === 6 && x >= 3 && x <= 4))
        c = hair
      cells.push({ x, y, c })
    }
  }

  return (
    <svg
      viewBox="0 0 8 8"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
      aria-hidden="true"
    >
      {cells.map(({ x, y, c }) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={c} />
      ))}
      <rect x={0} y={7} width={8} height={1} fill="#000" opacity={0.12} />
    </svg>
  )
}

const TEXTURE_BASE = 'https://textures.minecraft.net/texture/'

export function PixelAvatar({
  name,
  size = 40,
  className,
}: {
  name: string
  size?: number
  className?: string
}) {
  const textureId = useSkinTexture(name)
  const [loaded, setLoaded] = useState<string | null>(null)

  // 画像の読み込みが終わってから切り替える（ちらつき防止）
  useEffect(() => {
    if (!textureId) return
    const img = new Image()
    img.onload = () => setLoaded(textureId)
    img.src = TEXTURE_BASE + textureId
  }, [textureId])

  if (!textureId || loaded !== textureId) {
    return <PixelFallback name={name} size={size} className={className} />
  }

  // スキン(64×64)の顔 (8,8) と帽子レイヤー (40,8) を、背景画像2枚で重ねて表示する。
  // 位置・大きさはCSS側（.hg-avatar など）で決まるので、inline では position / width / height を指定しない
  const url = `url(${TEXTURE_BASE}${textureId})`
  return (
    <span
      className={`hg-skin ${className ?? ''}`}
      style={
        {
          '--s': `${size}px`,
          backgroundImage: `${url}, ${url}`,
          backgroundSize: '800% 800%, 800% 800%',
          // 800%拡大した画像の 40px / 8px の位置（= 5/7, 1/7）
          backgroundPosition: '71.4286% 14.2857%, 14.2857% 14.2857%',
        } as React.CSSProperties
      }
      aria-hidden="true"
    />
  )
}

/* ───────── プロフィール用: 頭と上半身を3Dで表示 ───────── */

type UV = [number, number]
type Face = 'front' | 'back' | 'right' | 'left' | 'top'
type BoxUV = Record<Face, UV>

// 標準スキン(64×64)のUV。right = キャラクターの右側
const HEAD: BoxUV = { front: [8, 8], back: [24, 8], right: [0, 8], left: [16, 8], top: [8, 0] }
const HAT: BoxUV = { front: [40, 8], back: [56, 8], right: [32, 8], left: [48, 8], top: [40, 0] }
const BODY: BoxUV = { front: [20, 20], back: [32, 20], right: [16, 20], left: [28, 20], top: [20, 16] }
const JACKET: BoxUV = { front: [20, 36], back: [32, 36], right: [16, 36], left: [28, 36], top: [20, 32] }
const R_ARM: BoxUV = { front: [44, 20], back: [52, 20], right: [40, 20], left: [48, 20], top: [44, 16] }
const R_SLEEVE: BoxUV = { front: [44, 36], back: [52, 36], right: [40, 36], left: [48, 36], top: [44, 32] }
const L_ARM: BoxUV = { front: [36, 52], back: [44, 52], right: [32, 52], left: [40, 52], top: [36, 48] }
const L_SLEEVE: BoxUV = { front: [52, 52], back: [60, 52], right: [48, 52], left: [56, 52], top: [52, 48] }

const S = 4.6 // スキン1ピクセルあたりの画面上の大きさ(px)

const RIGHT_SWING = { pivot: [-4, -6] as [number, number], deg: 8 }
const LEFT_SWING = { pivot: [4, -6] as [number, number], deg: -8 }

function boxFaces(
  key: string,
  url: string,
  uv: BoxUV,
  size: [number, number, number],
  pos: [number, number, number],
  lift = 0,
  swing?: { pivot: [number, number]; deg: number },
): React.ReactElement[] {
  // swing: 肩の位置(pivot)を軸にして腕を開く
  const open = swing
    ? `translate(${swing.pivot[0] * S}px, ${swing.pivot[1] * S}px) rotateZ(${swing.deg}deg) translate(${-swing.pivot[0] * S}px, ${-swing.pivot[1] * S}px) `
    : ''
  const [w, h, d] = size
  const defs: { face: Face; fw: number; fh: number; rot: string; dist: number }[] = [
    { face: 'front', fw: w, fh: h, rot: '', dist: d / 2 },
    { face: 'back', fw: w, fh: h, rot: 'rotateY(180deg)', dist: d / 2 },
    { face: 'right', fw: d, fh: h, rot: 'rotateY(-90deg)', dist: w / 2 },
    { face: 'left', fw: d, fh: h, rot: 'rotateY(90deg)', dist: w / 2 },
    { face: 'top', fw: w, fh: d, rot: 'rotateX(90deg)', dist: h / 2 },
  ]
  return defs.map(({ face, fw, fh, rot, dist }) => (
    <span
      key={`${key}-${face}`}
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: fw * S,
        height: fh * S,
        marginLeft: (-fw * S) / 2,
        marginTop: (-fh * S) / 2,
        backgroundImage: url,
        backgroundSize: `${64 * S}px ${64 * S}px`,
        backgroundPosition: `${-uv[face][0] * S}px ${-uv[face][1] * S}px`,
        backgroundRepeat: 'no-repeat',
        imageRendering: 'pixelated',
        backfaceVisibility: 'hidden',
        transform: `${open}translate3d(${pos[0] * S}px, ${pos[1] * S}px, ${pos[2] * S}px) ${rot} translateZ(${(dist + lift) * S}px)`,
      }}
    />
  ))
}

/**
 * プロフィール用の3Dアイコン。スキンの頭・胴体・腕を、CSSの3Dで少し斜めから見た形に組み立てる。
 * スキンを取得できないプレイヤーは、ピクセルアートの頭にする。
 */
export function SkinBust({ name }: { name: string }) {
  const textureId = useSkinTexture(name)
  if (!textureId) return <PixelAvatar name={name} size={76} className="hg-avatar" />
  const url = `url(${TEXTURE_BASE}${textureId})`
  return (
    <span className="hg-bust" aria-hidden="true">
      <span className="hg-bust-scene" style={{ transform: `translateY(${2.2 * S}px) rotateX(-12deg) rotateY(14deg)` }}>
        {boxFaces('body', url, BODY, [8, 12, 4], [0, 0, 0])}
        {boxFaces('jacket', url, JACKET, [8, 12, 4], [0, 0, 0], 0.35)}
        {boxFaces('rarm', url, R_ARM, [4, 12, 4], [-6, 0, 0], 0, RIGHT_SWING)}
        {boxFaces('rsleeve', url, R_SLEEVE, [4, 12, 4], [-6, 0, 0], 0.35, RIGHT_SWING)}
        {boxFaces('larm', url, L_ARM, [4, 12, 4], [6, 0, 0], 0, LEFT_SWING)}
        {boxFaces('lsleeve', url, L_SLEEVE, [4, 12, 4], [6, 0, 0], 0.35, LEFT_SWING)}
        {boxFaces('head', url, HEAD, [8, 8, 8], [0, -10, 0])}
        {boxFaces('hat', url, HAT, [8, 8, 8], [0, -10, 0], 0.5)}
      </span>
    </span>
  )
}
