import { createFileRoute } from '@tanstack/react-router'

import { SupportPage } from '@/components/support-page'

export const Route = createFileRoute('/support')({
  head: () => ({ meta: [{ title: 'support · KaroPvP' }] }),
  component: SupportPage,
})
