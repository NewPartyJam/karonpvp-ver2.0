import { createFileRoute } from '@tanstack/react-router'
import { handleApi } from '@/server/api'

// /api/* をすべて server/api.ts に渡す
const handler = ({ request }: { request: Request }) => handleApi(request)

export const Route = createFileRoute('/api/$')({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
    },
  },
})
