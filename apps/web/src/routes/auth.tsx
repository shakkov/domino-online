import { PASSWORD_MAX, PASSWORD_MIN } from '@domino/contracts'
import { useMutation } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { AvatarPicker, NicknameField, useNickname } from '../features/profile/nickname.tsx'
import { api, failureOf, queries, queryClient } from '../lib/api.ts'
import { errorText, textOf } from '../lib/errors.ts'
import { clock, plural } from '../lib/format.ts'
import { useNow } from '../lib/hooks.ts'
import { pendingEmail, returnTo, signedIn } from '../lib/session.ts'
import { toast } from '../lib/toast.ts'
import { ART_BIG, Art } from '../ui/domino.tsx'
import { Icon } from '../ui/icons.tsx'
import { Alert, BackLink, Button, Field, focusInvalid, Logo } from '../ui/ui.tsx'

const RESEND_MS = 60_000
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)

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
        <Art chain={ART_BIG} cols={12} w={300} h={300} />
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

export function SignUp() {
  const navigate = useNavigate()
  const [email, setEmail] = useState(pendingEmail.get)
  const [password, setPassword] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [errors, setErrors] = useState<{
    email?: string | undefined
    password?: string | undefined
    agreed?: boolean
  }>({})
  const signUp = useMutation({
    mutationFn: () => api.signUp(email.trim(), password),
    onSuccess: () => {
      pendingEmail.set(email.trim())
      codeSentAt = Date.now()
      return navigate({ to: '/code' })
    },
  })
  const failure = signUp.error && failureOf(signUp.error).code
  const submit = (form: HTMLFormElement) => {
    const next = {
      email: isEmail(email.trim()) ? undefined : errorText('INVALID_EMAIL'),
      password: passwordError(password),
      agreed: !agreed,
    }
    setErrors(next)
    if (next.email || next.password || next.agreed) return focusInvalid(form)
    signUp.mutate()
  }
  return (
    <Page caption="После регистрации на счёте будет 1 000 монет">
      <Head title="Регистрация">
        Уже есть аккаунт? <Link to="/login">Войти</Link>
      </Head>
      <Form onSubmit={submit}>
        {failure && <Alert>{errorText(failure)}</Alert>}
        <div className="col">
          <Field
            label="Почта"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            error={errors.email}
            onChange={(e) => {
              setEmail(e.target.value)
              setErrors({ ...errors, email: undefined })
              signUp.reset()
            }}
          />
          <Field
            label="Пароль"
            type="password"
            name="password"
            autoComplete="new-password"
            hint={`Не меньше ${PASSWORD_MIN} символов`}
            value={password}
            error={errors.password && passwordError(password)}
            onChange={(e) => setPassword(e.target.value)}
          />
          <label className="chk">
            <input
              type="checkbox"
              checked={agreed}
              aria-invalid={errors.agreed && !agreed ? true : undefined}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            <span>
              Мне есть 18 лет, и я понимаю, что монеты виртуальные
              {errors.agreed && !agreed && (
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

/** Когда ушло последнее письмо с кодом. Переживает переходы между экранами входа. */
let codeSentAt = 0

async function enter() {
  const me = await queryClient.fetchQuery({ ...queries.me, staleTime: 0 })
  signedIn.set(true)
  return me
}

export function Code() {
  const navigate = useNavigate()
  const email = pendingEmail.get()
  const [code, setCode] = useState('')
  const [left, setLeft] = useState(3)
  const [sentAt, setSentAt] = useState(() => codeSentAt || Date.now())
  const wait = sentAt + RESEND_MS - useNow()
  const verify = useMutation({
    mutationFn: (otp: string) => api.verify(email, otp).then(enter),
    onSuccess: (me) => {
      pendingEmail.set(null)
      return navigate(me.nickname ? { to: returnTo.take() } : { to: '/onboard' })
    },
    onError: () => setLeft((n) => n - 1),
  })
  const resend = useMutation({
    mutationFn: () => api.sendCode(email),
    onSuccess: () => {
      codeSentAt = Date.now()
      setSentAt(codeSentAt)
      setLeft(3)
      setCode('')
      verify.reset()
    },
  })
  const failure = verify.error && failureOf(verify.error).code
  const problem =
    failure === 'INVALID_OTP' && left > 0
      ? `Код не подошёл. Осталось попыток: ${left}.`
      : failure === 'INVALID_OTP' || failure === 'TOO_MANY_ATTEMPTS'
        ? 'Попытки закончились. Запросите новый код.'
        : failure === 'OTP_EXPIRED'
          ? 'Код устарел. Запросите новый.'
          : failure
            ? errorText(failure)
            : null
  const change = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setCode(digits)
    verify.reset()
    if (digits.length === 6 && !verify.isPending) verify.mutate(digits)
  }
  return (
    <Page>
      <BackLink to="/signup">Назад</BackLink>
      <Head title="Код из письма">
        Отправили 6 цифр на <b style={{ color: 'var(--ink)' }}>{email}</b>
      </Head>
      <Form onSubmit={() => code.length === 6 && verify.mutate(code)}>
        <div className="col" style={{ gap: 10 }}>
          <div className="code">
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              aria-label="Код из 6 цифр"
              aria-invalid={problem ? true : undefined}
              aria-describedby={problem ? 'code-problem' : undefined}
              // biome-ignore lint/a11y/noAutofocus: на экране одно поле
              autoFocus
              value={code}
              onChange={(e) => change(e.target.value)}
            />
            {Array.from({ length: 6 }, (_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: клетки не меняются местами
                key={i}
                aria-hidden="true"
                className={`in ${problem ? 'bad' : i === Math.min(code.length, 5) ? 'is-focus' : ''}`}
              >
                {code[i]}
              </span>
            ))}
          </div>
          {problem && (
            <p className="hint bad" id="code-problem" role="alert">
              <Icon name="alert" size={18} />
              <span>{problem}</span>
            </p>
          )}
        </div>
        <Button type="submit" className="big full" busy={verify.isPending} busyLabel="Проверяем">
          Подтвердить
        </Button>
      </Form>
      <p className="mute sm">
        {resend.isError ? (
          <span role="alert">{textOf(resend.error)}</span>
        ) : wait > 0 && !problem ? (
          `Новый код можно запросить через ${clock(wait)}`
        ) : (
          <button type="button" className="link" disabled={resend.isPending} onClick={() => resend.mutate()}>
            Отправить код ещё раз
          </button>
        )}
      </p>
    </Page>
  )
}

export function Onboard() {
  const navigate = useNavigate()
  const nickname = useNickname('')
  const [avatarId, setAvatarId] = useState(0)
  const save = useMutation({
    mutationFn: () => api.updateProfile(nickname.value, avatarId),
    onSuccess: (me) => {
      queryClient.setQueryData(queries.me.queryKey, me)
      toast('coin', 'Начислили 1 000 монет')
      return navigate({ to: returnTo.take() })
    },
    onError: nickname.fail,
  })
  const failure = save.isError ? failureOf(save.error).code : null
  return (
    <Page caption="Остался один шаг">
      <Head title="Как вас называть за столом?">
        Ник и аватар увидят соперники. Их можно сменить в кабинете.
      </Head>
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
        <NicknameField state={nickname} />
        <fieldset className="f">
          <legend style={{ fontWeight: 600, fontSize: 14, marginBottom: 12 }}>Аватар</legend>
          <AvatarPicker value={avatarId} onChange={setAvatarId} />
        </fieldset>
        <Button type="submit" className="big full" busy={save.isPending} busyLabel="Сохраняем">
          Сесть за стол
        </Button>
      </Form>
    </Page>
  )
}

const loginRoute = getRouteApi('/login')

export function Login() {
  const navigate = useNavigate()
  const { expired } = loginRoute.useSearch()
  const [email, setEmail] = useState(pendingEmail.get)
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ email?: string | undefined; password?: string | undefined }>({})
  const signIn = useMutation({
    mutationFn: () => api.signIn(email.trim(), password).then(enter),
    onSuccess: (me) => navigate(me.nickname ? { to: returnTo.take() } : { to: '/onboard' }),
    onError: (e) => {
      if (failureOf(e).code !== 'EMAIL_NOT_VERIFIED') return
      pendingEmail.set(email.trim())
      codeSentAt = Date.now()
      toast('alert', 'Сначала подтвердите почту')
      void navigate({ to: '/code' })
    },
  })
  const failure = signIn.error && failureOf(signIn.error).code
  const submit = (form: HTMLFormElement) => {
    const next = {
      email: isEmail(email.trim()) ? undefined : errorText('INVALID_EMAIL'),
      password: password ? undefined : 'Введите пароль',
    }
    setErrors(next)
    if (next.email || next.password) return focusInvalid(form)
    signIn.mutate()
  }
  return (
    <Page>
      <Head title="Вход">
        Нет аккаунта? <Link to="/signup">Зарегистрироваться</Link>
      </Head>
      {failure === 'INVALID_EMAIL_OR_PASSWORD' ? (
        <Alert>
          Почта или пароль не подошли. Проверьте раскладку или{' '}
          <Link to="/forgot" style={{ color: 'inherit', fontWeight: 700 }}>
            сбросьте пароль
          </Link>
          .
        </Alert>
      ) : failure && failure !== 'EMAIL_NOT_VERIFIED' ? (
        <Alert>{errorText(failure)}</Alert>
      ) : (
        expired && !signIn.isPending && <Alert>{errorText('UNAUTHORIZED')}</Alert>
      )}
      <Form onSubmit={submit}>
        <div className="col">
          <Field
            label="Почта"
            type="email"
            name="email"
            autoComplete="email"
            value={email}
            error={errors.email}
            onChange={(e) => {
              setEmail(e.target.value)
              setErrors({ ...errors, email: undefined })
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
  const known = queryClient.getQueryData(queries.me.queryKey)?.email
  const [email, setEmail] = useState(known ?? pendingEmail.get())
  const [invalid, setInvalid] = useState(false)
  const [sentAt, setSentAt] = useState(0)
  const wait = sentAt + RESEND_MS - useNow(sentAt > 0)
  const request = useMutation({
    mutationFn: () => api.forgot(email.trim()),
    onSuccess: () => setSentAt(Date.now()),
  })
  const problem = request.error && textOf(request.error)

  if (sentAt) {
    return (
      <Page>
        <span style={{ color: 'var(--act)' }}>
          <Icon name="mail" size={56} />
        </span>
        <Head title="Проверьте почту">
          Если аккаунт с адресом {email.trim()} существует, ссылка уже там. Она работает 30 минут.
        </Head>
        {known ? (
          <Link className="b sec big full" to="/profile/settings">
            Вернуться в настройки
          </Link>
        ) : (
          <Link className="b sec big full" to="/login">
            Вернуться ко входу
          </Link>
        )}
        <p className="mute sm">
          {problem ? (
            <span role="alert">{problem}</span>
          ) : wait > 0 ? (
            `Отправить ещё раз можно через ${clock(wait)}`
          ) : (
            <button
              type="button"
              className="link"
              disabled={request.isPending}
              onClick={() => request.mutate()}
            >
              Отправить ещё раз
            </button>
          )}
        </p>
      </Page>
    )
  }
  return (
    <Page>
      {known ? (
        <Link to="/profile/settings" className="row" style={{ gap: 6, minHeight: 44 }}>
          <Icon name="back" size={20} />К настройкам
        </Link>
      ) : (
        <BackLink to="/login">Ко входу</BackLink>
      )}
      <Head title={known ? 'Смена пароля' : 'Сброс пароля'}>
        Пришлём ссылку, по которой можно задать новый пароль.
      </Head>
      <Form
        onSubmit={(form) => {
          const bad = !isEmail(email.trim())
          setInvalid(bad)
          if (bad) focusInvalid(form)
          else request.mutate()
        }}
      >
        {problem && <Alert>{problem}</Alert>}
        <Field
          label="Почта"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          error={invalid ? errorText('INVALID_EMAIL') : null}
          onChange={(e) => {
            setEmail(e.target.value)
            setInvalid(false)
          }}
        />
        <Button type="submit" className="big full" busy={request.isPending} busyLabel="Отправляем">
          Отправить ссылку
        </Button>
      </Form>
    </Page>
  )
}

export function Reset() {
  const navigate = useNavigate()
  const token = useRef(location.hash.slice(1))
  // Ссылка из письма не должна оставаться в адресной строке и истории.
  useEffect(() => history.replaceState(history.state, '', location.pathname), [])
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const problem = passwordError(password)
  const save = useMutation({
    mutationFn: () => api.reset(token.current, password),
    onSuccess: () => {
      signedIn.set(false)
      queryClient.clear()
      toast('check', 'Пароль сохранён')
      return navigate({ to: '/login' })
    },
  })
  const failure = save.isError ? failureOf(save.error).code : null

  if (!token.current || failure === 'INVALID_TOKEN') {
    return (
      <Page>
        <Head title="Ссылка не работает">Она одноразовая и действует 30 минут. Запросите новую.</Head>
        <Link className="b big full" to="/forgot">
          Запросить ссылку
        </Link>
      </Page>
    )
  }
  return (
    <Page>
      <Head title="Новый пароль">После смены мы завершим вход на других устройствах.</Head>
      <Form
        onSubmit={(form) => {
          setTried(true)
          if (problem) focusInvalid(form)
          else save.mutate()
        }}
      >
        {failure && <Alert>{errorText(failure)}</Alert>}
        <Field
          label="Новый пароль"
          type="password"
          name="password"
          autoComplete="new-password"
          value={password}
          error={tried ? problem : null}
          ok={password && !problem ? 'Подходит' : null}
          hint={`Не меньше ${PASSWORD_MIN} ${plural(PASSWORD_MIN, 'символа', 'символов', 'символов')}`}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" className="big full" busy={save.isPending} busyLabel="Сохраняем">
          Сохранить пароль
        </Button>
      </Form>
    </Page>
  )
}
