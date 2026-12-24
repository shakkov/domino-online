import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api } from '../../lib/api.ts'

export function usePlayBot() {
  const navigate = useNavigate()
  return useMutation({
    mutationFn: api.playBot,
    onSuccess: ({ matchId }) => navigate({ to: '/match/$id', params: { id: matchId } }),
  })
}
