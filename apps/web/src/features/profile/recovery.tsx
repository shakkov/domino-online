import { APP_NAME } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { api, failureOf, patchMe, queries, queryClient } from '../../lib/api.ts'
import { errorText, textOf } from '../../lib/errors.ts'
import { Icon } from '../../ui/icons.tsx'
import { Alert, Button, CopyButton, Dialog, DialogHead, Field, focusInvalid } from '../../ui/ui.tsx'

/** Код после регистрации или сброса. Живёт только в памяти вкладки: второй раз сервер его не покажет. */
export const freshCode = { value: null as string | null, reset: false }

function download(code: string) {
  const nickname = queryClient.getQueryData(queries.me.queryKey)?.nickname ?? ''
  const text = `${APP_NAME}, ${location.origin}\nНик: ${nickname}\nКод восстановления: ${code}\n`
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  link.download = 'dubl-recovery.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

/** Код, который показываем один раз. note стоит между кодом и подтверждением. */
export function RecoveryCode({
  code,
  checkbox = false,
  done,
  note,
  onDone,
}: {
  code: string
  checkbox?: boolean
  done: string
  note: ReactNode
  onDone: () => void
}) {
  const [saved, setSaved] = useState(!checkbox)
  const confirm = useMutation({
    mutationFn: api.confirmRecoveryCode,
    onSuccess: () => {
      patchMe({ recovery: 'saved' })
      onDone()
    },
  })
  const groups = code.split('-')
  return (
    <>
      <div className="rc" role="img" aria-label={`Код восстановления ${groups.join(' ')}`}>
        {groups.map((group, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: группы не меняются местами
          <span key={i}>{group}</span>
        ))}
      </div>
      <div className="acts2">
        <CopyButton className="b sec" text={code}>
          Скопировать
        </CopyButton>
        <button type="button" className="b sec" onClick={() => download(code)}>
          <Icon name="down" size={20} />
          Скачать файл
        </button>
      </div>
      {note}
      {confirm.isError && <Alert>{textOf(confirm.error)}</Alert>}
      {checkbox && (
        <label className="chk">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>Код сохранён в надёжном месте</span>
        </label>
      )}
      <Button
        type="button"
        className="big full"
        disabled={!saved}
        busy={confirm.isPending}
        busyLabel="Сохраняем"
        onClick={() => confirm.mutate()}
      >
        {done}
      </Button>
    </>
  )
}

/** Закрыть можно только кнопкой: второй раз код не покажем. */
export function NewCodeDialog({ code, onClose }: { code: string; onClose: () => void }) {
  return (
    <Dialog label="Новый код восстановления" wide>
      <h2>Сохраните новый код</h2>
      <RecoveryCode
        code={code}
        done="Код сохранён"
        note={<p className="mute sm">Показываем один раз. Старый код больше не работает.</p>}
        onDone={onClose}
      />
    </Dialog>
  )
}

/** Новый код взамен потерянного или для старого аккаунта. */
export function CodeDialog({ onClose }: { onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [missing, setMissing] = useState(false)
  const create = useMutation({
    mutationFn: () => api.newRecoveryCode(password),
    onSuccess: () => patchMe({ recovery: 'unconfirmed' }),
  })
  const failure = create.error && failureOf(create.error)
  if (create.data) return <NewCodeDialog code={create.data.recoveryCode} onClose={onClose} />
  return (
    <Dialog label="Новый код восстановления" onClose={onClose}>
      <DialogHead title="Новый код восстановления" onClose={onClose} />
      <p>Старый код сразу перестанет работать.</p>
      {failure && !failure.fields.password && <Alert>{errorText(failure.code)}</Alert>}
      <form
        noValidate
        className="col"
        style={{ gap: 20 }}
        onSubmit={(e) => {
          e.preventDefault()
          setMissing(!password)
          if (password) create.mutate()
          else focusInvalid(e.currentTarget)
        }}
      >
        <Field
          label="Пароль для подтверждения"
          type="password"
          name="password"
          autoComplete="current-password"
          data-autofocus
          value={password}
          error={missing ? 'Введите пароль' : failure?.fields.password}
          onChange={(e) => {
            setPassword(e.target.value)
            setMissing(false)
            create.reset()
          }}
        />
        <div className="acts">
          <button type="button" className="b out" onClick={onClose}>
            Отмена
          </button>
          <Button type="submit" busy={create.isPending} busyLabel="Создаём">
            Создать код
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
