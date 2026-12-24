import { AVATAR_COUNT, nicknameSchema } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, failureOf } from '../../lib/api.ts'
import { errorText } from '../../lib/errors.ts'
import { useDebounced } from '../../lib/hooks.ts'
import { Avatar, Field } from '../../ui/ui.tsx'

const FORMAT = 'От 3 до 16 символов: буквы, цифры, _'

/** Ник с проверкой занятости: запрос уходит через 400 мс после ввода. */
export function useNickname(initial: string) {
  const [value, setValue] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const settled = useDebounced(value, 400)
  const valid = nicknameSchema.safeParse(value).success
  const check = useQuery({
    queryKey: ['nickname', settled],
    queryFn: () => api.checkNickname(settled),
    enabled: settled === value && valid && value !== initial,
    staleTime: 10_000,
    retry: false,
  })
  const taken = settled === value && check.data?.available === false
  const free = settled === value && check.data?.available === true
  return {
    value,
    valid: valid && !taken,
    change: (next: string) => {
      setValue(next.trim())
      setError(null)
    },
    /** Показывает ошибку при отправке. */
    reject: () => setError(valid ? errorText('NICKNAME_TAKEN') : FORMAT),
    fail: (e: unknown) => {
      const { code } = failureOf(e)
      if (code !== 'NICKNAME_TAKEN' && code !== 'VALIDATION_FAILED') return false
      setError(code === 'NICKNAME_TAKEN' ? errorText(code) : FORMAT)
      return true
    },
    error:
      error ?? (taken ? errorText('NICKNAME_TAKEN') : settled === value && value && !valid ? FORMAT : null),
    ok: free ? 'Свободен' : null,
  }
}

export function NicknameField({
  state,
  login = false,
}: {
  state: ReturnType<typeof useNickname>
  /** При регистрации ник это логин: его запомнит менеджер паролей. */
  login?: boolean
}) {
  return (
    <Field
      label="Ник"
      name="nickname"
      autoComplete={login ? 'username' : 'off'}
      autoCapitalize="none"
      spellCheck={false}
      maxLength={16}
      value={state.value}
      error={state.error}
      ok={state.ok && login ? `${state.ok}. По нику вы входите, и его видят соперники.` : state.ok}
      hint={FORMAT}
      onChange={(e) => state.change(e.target.value)}
    />
  )
}

export function AvatarPicker({ value, onChange }: { value: number; onChange: (id: number) => void }) {
  return (
    <div className="avs">
      {Array.from({ length: AVATAR_COUNT }, (_, id) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: номер и есть аватар
        <label key={id}>
          <input
            type="radio"
            name="avatar"
            aria-label={`Аватар ${id + 1}`}
            checked={value === id}
            onChange={() => onChange(id)}
          />
          <Avatar id={id} size={56} />
        </label>
      ))}
    </div>
  )
}
