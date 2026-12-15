import { Link } from '@tanstack/react-router'
import { Headset, House, ShieldCheck, Swords, Trophy } from 'lucide-react'

import { AuthNav } from '@/components/auth-nav'
import { LogoMark } from '@/components/icons'
import { SITE } from '@/data/rankings'
import { useMe } from '@/lib/me'

/** ティア申請・サポート・運営パネル共通の枠 */
export function PortalShell({ title, children }: { title: string; children: React.ReactNode }) {
  const { me } = useMe()
  return (
    <div className="hg">
      <header className="hg-wrap hg-masthead">
        <Link to="/" className="hg-brand" aria-label={`${SITE.romaji} ランキング`}>
          <LogoMark size={34} />
          <span className="hg-brand-text">
            <strong>{SITE.name}</strong>
            <small>{SITE.romaji}</small>
          </span>
        </Link>
        <nav className="hg-topnav" aria-label="メインナビゲーション">
          <Link to="/">
            <House /> ホーム
          </Link>
          <Link to="/rankings/$mode" params={{ mode: 'ffa' }}>
            <Trophy /> ランキング
          </Link>
          <Link to="/apply">
            <Swords /> ティア申請
          </Link>
          <Link to="/support">
            <Headset /> サポート
          </Link>
          {me.isAdmin && (
            <Link to="/admin">
              <ShieldCheck /> 運営
              {me.adminPending > 0 && (
                <span className="rounded-full bg-red-500 px-1.5 text-xs font-bold text-white">
                  {me.adminPending}
                </span>
              )}
            </Link>
          )}
        </nav>
        <AuthNav />
      </header>
      <main className="hg-wrap mx-auto max-w-4xl py-10">
        <h1 className="mb-6 text-2xl font-black">{title}</h1>
        {children}
      </main>
    </div>
  )
}

export function LoginRequired({ next }: { next: string }) {
  return (
    <div className="rounded-xl border bg-card p-8 text-center">
      <p className="mb-4">この機能はDiscordアカウントでログインしたメンバーのみ利用できます。</p>
      <a
        className="inline-flex h-10 items-center rounded-md bg-primary px-6 text-sm font-medium text-primary-foreground"
        href={`/api/auth/login?next=${encodeURIComponent(next)}`}
      >
        Discordでログイン
      </a>
    </div>
  )
}
