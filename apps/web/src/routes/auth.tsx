import {
  cleanRecoveryCode,
  isWeakPassword,
  PASSWORD_MAX,
  PASSWORD_MIN,
  RECOVERY_LENGTH,
} from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { AvatarPicker, NicknameField, useNickname } from '../features/profile/nickname.tsx'
import { freshCode, RecoveryCode } from '../features/profile/recovery.tsx'
import { api, type FailureCode, failureOf, queries, queryClient } from '../lib/api.ts'
import { errorText } from '../lib/errors.ts'
import { lastNickname, returnTo, signedIn } from '../lib/session.ts'
import { toast } from '../lib/toast.ts'
import { Scene } from '../ui/brand.tsx'
import { Alert, BackLink, Button, Field, focusInvalid, Logo } from '../ui/ui.tsx'

function Page({
  caption = 'Домино и длинные нарды один на один',
  children,
}: {
  caption?: string
  children: ReactNode
}) {
  return (
    <div className="auth">
      <div className="art">
        <Logo />
        <Scene />
        <p className="cap">{caption}</p>
      </div>
      <main className="form">
        <div className="mlogo">
          <Logo />
        </div>
        {children}
      </main>
    </div>
  )
}

function Head({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      <h1>{title}</h1>
      <p className="mute">{children}</p>
    </div>
  )
}

/** Форма внутри колонки входа: отступы те же, что у самой колонки. */
function Form({ onSubmit, children }: { onSubmit: (form: HTMLFormElement) => void; children: ReactNode }) {
  return (
    <form
      noValidate
      style={{ display: 'contents' }}
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        onSubmit(e.currentTarget)
      }}
    >
      {children}
    </form>
  )
}

const passwordError = (value: string) =>
  value.length < PASSWORD_MIN
    ? `Нужно не меньше ${PASSWORD_MIN} символов, сейчас ${value.length}.`
    : value.length > PASSWORD_MAX
      ? `Нужно не больше ${PASSWORD_MAX} символов.`
      : undefined

async function enter() {
  const me = await queryClient.fetchQuery({ ...queries.me, staleTime: 0 })
  signedIn.set(true)
  return me
}

export function SignUp() {
  const navigate = useNavigate()
  const nickname = useNickname('')
  const [password, setPassword] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [tried, setTried] = useState(false)
  const weak = isWeakPassword(password, nickname.value || ' ')
  const problem = passwordError(password) ?? (weak ? errorText('PASSWORD_TOO_WEAK') : undefined)
  const signUp = useMutation({
    mutationFn: async () => {
      const { recoveryCode } = await api.signUp(nickname.value, password)
      Object.assign(freshCode, { value: recoveryCode, reset: false })
      await enter()
    },
    onSuccess: () => {
      return navigate({ to: '/recovery-code', replace: true })
    },
    onError: (e) => void nickname.fail(e),
  })
  const failure = signUp.error && failureOf(signUp.error).code
  const tooWeak = failure === 'PASSWORD_TOO_WEAK' ? errorText(failure) : null
  const submit = (form: HTMLFormElement) => {
    setTried(true)
    if (!nickname.valid) nickname.reject()
    if (!nickname.valid || problem || !agreed) return focusInvalid(form)
    signUp.mutate()
  }
  return (
    <Page caption="После регистрации на счёте будет 1 000 монет">
      <Head title="Регистрация">
        Уже есть аккаунт? <Link to="/login">Войти</Link>
        <br />
        <Link to="/privacy">Как мы храним ваши данные</Link>
      </Head>
      <Form onSubmit={submit}>
        {failure && !tooWeak && failure !== 'NICKNAME_TAKEN' && failure !== 'VALIDATION_FAILED' && (
          <Alert>
            {failure === 'RATE_LIMITED'
              ? 'С вашего адреса уже создали несколько аккаунтов. Попробуйте позже или войдите в свой.'
              : errorText(failure)}
          </Alert>
        )}
        <div className="col">
          <NicknameField state={nickname} login />
          <Field
            label="Пароль"
            type="password"
            name="password"
            autoComplete="new-password"
            hint={`Не меньше ${PASSWORD_MIN} символов`}
            value={password}
            error={tried ? (problem ?? tooWeak) : null}
            onChange={(e) => {
              setPassword(e.target.value)
              signUp.reset()
            }}
          />
          <label className="chk">
            <input
              type="checkbox"
              checked={agreed}
              aria-invalid={tried && !agreed ? true : undefined}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            <span>
              Мне есть 18 лет, и я понимаю, что монеты виртуальные и вывести их нельзя
              {tried && !agreed && (
                <>
                  <br />
                  <b style={{ color: 'var(--err)' }}>Отметьте, чтобы продолжить</b>
                </>
              )}
            </span>
          </label>
        </div>
        <Button type="submit" className="big full" busy={signUp.isPending} busyLabel="Создаём">
          Создать аккаунт
        </Button>
      </Form>
    </Page>
  )
}

export function SaveCode() {
  const navigate = useNavigate()
  const [{ value, reset }] = useState(() => ({ ...freshCode }))
  // Ушли с экрана любым путём: «Назад» код больше не покажет.
  useEffect(
    () => () => {
      freshCode.value = null
    },
    [],
  )
  return (
    <Page caption={reset ? undefined : 'Осталось сохранить код и выбрать аватар'}>
      {reset ? (
        <Head title="Новый код восстановления">
          Пароль сменили, старый код больше не работает. Сохраните новый.
        </Head>
      ) : (
        <Head title="Сохраните код восстановления">
          Почты у аккаунта нет, поэтому забытый пароль можно сбросить только этим кодом.
        </Head>
      )}
      <RecoveryCode
        code={value ?? ''}
        checkbox
        done="Продолжить"
        note={
          <Alert kind="warn">
            Показываем код один раз. Если потерять и пароль, и код, вернуть аккаунт не сможем даже мы.
          </Alert>
        }
        onDone={() => {
          void navigate({ to: reset ? returnTo.take() : '/onboard', replace: true })
        }}
      />
    </Page>
  )
}

/** Аватар после регистрации. У старого аккаунта без ника здесь выбирают и ник. */
export function Onboard() {
  const navigate = useNavigate()
  const known = queryClient.getQueryData(queries.me.queryKey)?.nickname ?? null
  const [old] = useState(known === null)
  const nickname = useNickname(known ?? '')
  const [avatarId, setAvatarId] = useState(0)
  const save = useMutation({
    mutationFn: () => api.updateProfile(nickname.value, avatarId),
    onSuccess: (me) => {
      queryClient.setQueryData(queries.me.queryKey, me)
      if (!old) toast('coin', 'Начислили 1 000 монет')
      return navigate({ to: returnTo.take(), replace: true })
    },
    onError: (e) => void nickname.fail(e),
  })
  const failure = save.isError ? failureOf(save.error).code : null
  return (
    <Page caption="Остался один шаг">
      {old ? (
        <Head title="Как вас называть за столом?">
          Дальше вы будете входить по нику, почта больше не нужна. Его увидят и соперники.
        </Head>
      ) : (
        <Head title="Выберите аватар">
          Его увидят соперники рядом с ником {known}. Сменить можно в кабинете.
        </Head>
      )}
      <Form
        onSubmit={(form) => {
          if (nickname.valid) return save.mutate()
          nickname.reject()
          focusInvalid(form)
        }}
      >
        {failure && failure !== 'NICKNAME_TAKEN' && failure !== 'VALIDATION_FAILED' && (
          <Alert>{errorText(failure)}</Alert>
        )}
        {old && <NicknameField state={nickname} login />}
        <fieldset className="f">
          <legend style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>Аватар</legend>
          <AvatarPicker value={avatarId} onChange={setAvatarId} />
        </fieldset>
        <Button type="submit" className="big full" busy={save.isPending} busyLabel="Сохраняем">
          {old ? 'Сохранить' : 'Сесть за стол'}
        </Button>
      </Form>
    </Page>
  )
}

/** Вход и сброс ждут дольше остальных действий. */
const authError = (code: FailureCode) =>
  code === 'RATE_LIMITED' ? 'Слишком много попыток. Подождите 15 минут.' : errorText(code)

const loginRoute = getRouteApi('/login')

export function Login() {
  const navigate = useNavigate()
  const { expired } = loginRoute.useSearch()
  const [nickname, setNickname] = useState(lastNickname.get)
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ nickname?: string | undefined; password?: string | undefined }>({})
  const signIn = useMutation({
    mutationFn: () => api.signIn(nickname.trim(), password).then(enter),
    onSuccess: (me) => navigate(me.nickname ? { to: returnTo.take() } : { to: '/onboard' }),
  })
  const failure = signIn.error && failureOf(signIn.error).code
  const submit = (form: HTMLFormElement) => {
    const next = {
      nickname: nickname.trim() ? undefined : 'Введите ник',
      password: password ? undefined : 'Введите пароль',
    }
    setErrors(next)
    if (next.nickname || next.password) return focusInvalid(form)
    lastNickname.set(nickname.trim())
    signIn.mutate()
  }
  return (
    <Page>
      <Head title="Вход">
        Нет аккаунта? <Link to="/signup">Зарегистрироваться</Link>
        <br />
        <Link to="/privacy">Как мы храним ваши данные</Link>
      </Head>
      {failure === 'INVALID_CREDENTIALS' ? (
        <Alert>
          Ник или пароль не подошли. Проверьте раскладку или{' '}
          <Link to="/forgot" style={{ color: 'inherit', fontWeight: 700 }}>
            сбросьте пароль
          </Link>
          .
        </Alert>
      ) : failure ? (
        <Alert>{authError(failure)}</Alert>
      ) : (
        expired && !signIn.isPending && <Alert>{errorText('UNAUTHORIZED')}</Alert>
      )}
      <Form onSubmit={submit}>
        <div className="col">
          <Field
            label="Ник"
            name="nickname"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={nickname}
            error={errors.nickname}
            onChange={(e) => {
              setNickname(e.target.value)
              setErrors({ ...errors, nickname: undefined })
            }}
          />
          <Field
            label="Пароль"
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            error={errors.password}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors({ ...errors, password: undefined })
            }}
          />
          <Link to="/forgot" style={{ alignSelf: 'flex-start', minHeight: 44, padding: '10px 0' }}>
            Забыли пароль?
          </Link>
        </div>
        <Button type="submit" className="big full" busy={signIn.isPending} busyLabel="Входим">
          Войти
        </Button>
      </Form>
    </Page>
  )
}

export function Forgot() {
  const navigate = useNavigate()
  const [nickname, setNickname] = useState(lastNickname.get)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const problems = {
    nickname: nickname.trim() ? null : 'Введите ник',
    code: cleanRecoveryCode(code).length === RECOVERY_LENGTH ? null : `В коде ${RECOVERY_LENGTH} знаков`,
    password:
      passwordError(password) ??
      (isWeakPassword(password, nickname.trim() || ' ') ? errorText('PASSWORD_TOO_WEAK') : null),
  }
  const recover = useMutation({
    mutationFn: async () => {
      const { recoveryCode } = await api.recover(nickname.trim(), code, password)
      Object.assign(freshCode, { value: recoveryCode, reset: true })
      queryClient.clear()
      await enter()
    },
    onSuccess: () => navigate({ to: '/recovery-code', replace: true }),
  })
  const failure = recover.error && failureOf(recover.error).code
  const tooWeak = failure === 'PASSWORD_TOO_WEAK' ? errorText(failure) : null
  return (
    <Page>
      <BackLink to="/login">Ко входу</BackLink>
      <Head title="Сброс пароля">
        Нужен код восстановления: вы сохранили его при регистрации или создали в настройках.
      </Head>
      <Form
        onSubmit={(form) => {
          setTried(true)
          if (problems.nickname || problems.code || problems.password) return focusInvalid(form)
          lastNickname.set(nickname.trim())
          recover.mutate()
        }}
      >
        {failure && !tooWeak && <Alert>{authError(failure)}</Alert>}
        <div className="col">
          <Field
            label="Ник"
            name="nickname"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={nickname}
            error={tried ? problems.nickname : null}
            onChange={(e) => setNickname(e.target.value)}
          />
          <Field
            label="Код восстановления"
            name="code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            error={tried ? problems.code : null}
            onChange={(e) => setCode(e.target.value)}
          />
          <Field
            label="Новый пароль"
            type="password"
            name="password"
            autoComplete="new-password"
            hint={`Не меньше ${PASSWORD_MIN} символов`}
            value={password}
            error={tried ? (problems.password ?? tooWeak) : null}
            onChange={(e) => {
              setPassword(e.target.value)
              recover.reset()
            }}
          />
        </div>
        <Button type="submit" className="big full" busy={recover.isPending} busyLabel="Сохраняем">
          Сменить пароль и войти
        </Button>
      </Form>
      <p className="mute sm">
        После смены завершим вход на других устройствах. Без кода сбросить пароль нельзя.
      </p>
    </Page>
  )
}
