import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { disconnect } from './features/match/socket.ts'
import { queryClient } from './lib/api.ts'
import { nav } from './lib/nav.ts'
import { returnTo, signedIn } from './lib/session.ts'
import { router } from './router.tsx'
import './styles/fonts.css'
import './styles/ui.css'
import './styles/app.css'
import './styles/felts.css'

nav.toMatch = (id) =>
  void router.navigate({ to: '/match/$id', params: { id }, replace: location.pathname === '/search' })
nav.sessionLost = () => {
  if (!signedIn.here) return
  signedIn.set(false)
  disconnect()
  returnTo.set(location.pathname)
  void router.navigate({ to: '/login', search: { expired: true } }).then(() => queryClient.clear())
}
signedIn.onLost(() => nav.sessionLost())

const root = document.getElementById('root')
if (!root) throw new Error('Нет корневого элемента')
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
