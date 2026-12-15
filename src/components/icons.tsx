import type { Category } from '@/data/rankings'

export const CATEGORY_ICONS: Record<Category, string> = {
  overall: '/icons/overall.PNG',
  ffa: '/icons/ffa.PNG',
  sword: '/icons/sword.PNG',
  mace: '/icons/mace.WEBP',
  netherite: '/icons/netherite.PNG',
  pot: '/icons/pot.PNG',
  crystal: '/icons/crystal.WEBP',
  ticket: '/icons/ticket.WEBP',
}

export function CategoryIcon({
  category,
  className,
}: {
  category: Category
  className?: string
}) {
  return (
    <img
      src={CATEGORY_ICONS[category]}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={className}
      style={{
        objectFit: 'contain',
        // ドット絵をぼかさず表示（トロフィーはベクター風なので通常表示）
        imageRendering: category === 'overall' ? 'auto' : 'pixelated',
      }}
    />
  )
}

/** サイトロゴ: KaroEarth */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <img
      src="/logo.WEBP"
      alt="KaroEarth"
      width={size}
      height={size}
      draggable={false}
      style={{ objectFit: 'contain' }}
    />
  )
}
