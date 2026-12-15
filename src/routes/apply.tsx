import { createFileRoute } from '@tanstack/react-router'

import { ApplyPage } from '@/components/apply-page'

export const Route = createFileRoute('/apply')({
  head: () => ({ meta: [{ title: 'apply · KaroPvP' }] }),
  component: ApplyPage,
})
