import type { Game } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from '../../lib/api.ts'

export function usePlayBot(game: Game) {
  const navigate = useNavigate()
  return useMutation({
    mutationFn: () => api.playBot(game),
    onSuccess: ({ matchId }) =>
      navigate({
        to: '/match/$id',
        params: { id: matchId },
        replace: location.pathname === '/search',
      }),
  })
}
