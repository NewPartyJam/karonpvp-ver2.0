import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import type { Me } from '@/lib/types'

const EMPTY: Me = { user: null, isAdmin: false, unread: 0, adminPending: 0, needsProfile: false, banned: false }

type Ctx = { me: Me; loading: boolean; refresh: () => Promise<void> }
const MeContext = createContext<Ctx>({ me: EMPTY, loading: true, refresh: async () => {} })

export function MeProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me>(EMPTY)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      setMe(await api<Me>('/api/me'))
    } catch {
      /* 通信失敗時は直前の状態を維持 */
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), 30_000) // 通知バッジの更新
    return () => clearInterval(t)
  }, [refresh])

  const value = useMemo(() => ({ me, loading, refresh }), [me, loading, refresh])
  return <MeContext.Provider value={value}>{children}</MeContext.Provider>
}

export const useMe = () => useContext(MeContext)
