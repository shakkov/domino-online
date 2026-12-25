import {
  type Badge,
  type CoinPurchase,
  type Game,
  isWeakPassword,
  type Me,
  type Outcome,
  PASSWORD_MAX,
  PASSWORD_MIN,
  type Progress,
  type Stats,
} from '@domino/contracts'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { askRefund, closeRefund, Refund, useRefund } from '../features/coins/Refund.tsx'
import { disconnect } from '../features/match/socket.ts'
import { GAME_NAME } from '../features/match/texts.ts'
import { badged, price } from '../features/plus/plus.ts'
import { type Honors, HonorsPicker } from '../features/profile/look.tsx'
import { AvatarPicker, NicknameField, useNickname } from '../features/profile/nickname.tsx'
import { CodeDialog, NewCodeDialog } from '../features/profile/recovery.tsx'
import { SeasonStrip } from '../features/progress/SeasonStrip.tsx'
import { api, failureOf, patchMe, queries, queryClient } from '../lib/api.ts'
import { errorText, textOf } from '../lib/errors.ts'
import { longDate, lowerFirst, money, when } from '../lib/format.ts'
import { PROGRESS, STATS } from '../lib/samples.ts'
import { questsSeen, signedIn } from '../lib/session.ts'
import { useSettings } from '../lib/settings.ts'
import { toast } from '../lib/toast.ts'
import { NoMatchesArt } from '../ui/brand.tsx'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { MatchRow } from '../ui/MatchRow.tsx'
import { Shell } from '../ui/Shell.tsx'
import { LeagueBadge, leagueName } from '../ui/season.tsx'
import { titleOf } from '../ui/skins.ts'
import {
  Alert,
  Bar,
  Button,
  Dialog,
  DialogHead,
  Field,
  Filter,
  FramedAvatar,
  focusInvalid,
  Level,
  LoadError,
  Nick,
  PlusMark,
  SubTabs,
  Switch,
} from '../ui/ui.tsx'
import { MatchesWait, RecentMatches } from './lobby.tsx'
import { FIRST_ROWS, MoreButton } from './wallet.tsx'

const TABS = [
  { to: '/profile', label: 'Обзор' },
  { to: '/profile/history', label: 'Партии' },
  { to: '/profile/settings', label: 'Настройки' },
] as const

export const Tabs = ({ at }: { at: (typeof TABS)[number]['to'] }) => (
  <SubTabs label="Разделы кабинета" at={at} tabs={TABS} />
)

export function Profile() {
  const me = useQuery(queries.me).data
  const game = useSettings((s) => s.game)
  const stats = useQuery(queries.stats(game))
  const matches = useInfiniteQuery(queries.matches())
  const empty = matches.data?.pages[0]?.items.length === 0
  return (
    <Shell section="profile">
      <main className="main">
        <Ghost when={!me}>
          <Who me={me} />
        </Ghost>
        <Tabs at="/profile" />
        <LevelCard />
        <section className="col">
          <GameSwitch light />
          {stats.data ? (
            <Totals s={stats.data} />
          ) : stats.isError ? (
            <LoadError text={textOf(stats.error)} onRetry={() => stats.refetch()} />
          ) : (
            <Ghost>
              <Totals s={STATS} />
            </Ghost>
          )}
        </section>
        <div className="ways">
          <Link className="way" to="/profile/stats">
            <i>
              <Icon name="chart" size={28} />
            </i>
            <span>
              <b>Подробная статистика</b>
              <br />
              <span className="mute sm">По периодам и соперникам</span>
            </span>
          </Link>
          <Link className="way" to="/plus">
            <i>
              <PlusMark size={28} plain />
            </i>
            <span>
              <b>Дубль+</b>
              <br />
              <span className="mute sm">
                {me?.plus.active ? 'Подписка включена' : 'Без рекламы, разбор, скины'}
              </span>
            </span>
          </Link>
        </div>
        <SeasonStrip />
        {!!me?.badges.length && <Badges badges={me.badges} />}
        {empty ? (
          <section className="empty">
            <NoMatchesArt tile={44} checker={70} />
            <h2>Партий пока не было</h2>
            <p className="mute">Сыграйте первую, и статистика начнёт считаться.</p>
            <Link className="b" to="/lobby">
              Найти соперника
            </Link>
          </section>
        ) : (
          <RecentMatches />
        )}
      </main>
    </Shell>
  )
}

function Who({ me }: { me: Me | undefined }) {
  const now = new Date().toISOString()
  const today = me && new Date(me.createdAt).toDateString() === new Date().toDateString()
  const title = titleOf(me?.equipped.title)
  return (
    <section className="who">
      <FramedAvatar id={me?.avatarId ?? 0} frame={me?.equipped.frame} size={96} name={me?.nickname ?? ''} />
      <div style={{ flex: '1 1 220px' }}>
        <h1>
          {me?.nickname ? (
            <Nick of={{ nickname: me.nickname, plus: badged(me) }} size={28} />
          ) : (
            'Ваш ник здесь'
          )}
        </h1>
        <p className="mute">
          {title && (
            <>
              <b style={{ color: 'var(--ink)' }}>{title}</b>
              {' · '}
            </>
          )}
          {today ? 'зарегистрирован сегодня' : `играет с ${longDate(me?.createdAt ?? now)}`}
        </p>
      </div>
      <Link className="b sec" to="/profile/settings">
        Изменить профиль
      </Link>
    </section>
  )
}

function Totals({ s }: { s: Stats }) {
  const rows: [string, string][] = [
    ['Рейтинг', money(s.rating)],
    ['Партии', money(s.games)],
    [
      s.mars ? `Победы, из них марсов ${money(s.mars)}` : 'Победы',
      s.games ? `${money(s.wins)} (${Math.round((s.wins / s.games) * 100)}%)` : '0',
    ],
    ['Лучшая серия', money(s.bestStreak)],
  ]
  return (
    <dl className="stats">
      {rows.map(([title, value], i) => (
        <div key={title} className={i ? '' : 'hot'}>
          <dt>{title}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const Badges = ({ badges }: { badges: Badge[] }) => (
  <section className="col">
    <h2>Значки прошлых сезонов</h2>
    <ul className="bdg">
      {badges.map(({ seasonId, number, game, league }) => (
        <li key={`${seasonId}:${game}`}>
          <LeagueBadge league={league} size={56} />
          <b>{leagueName(league)}</b>
          <span className="sm mute">
            {GAME_NAME[game]}, сезон {number}
          </span>
        </li>
      ))}
    </ul>
  </section>
)

/** Уровень и опыт. Без данных карточки нет, остальной кабинет работает. */
function LevelCard() {
  const { data, isPending } = useQuery(queries.progress)
  if (!data && !isPending) return null
  return (
    <Ghost when={!data}>
      <LevelRow progress={data ?? { ...PROGRESS, ...questsSeen.get() }} />
    </Ghost>
  )
}

function LevelRow({ progress }: { progress: Progress }) {
  const { level, stars, xp, xpNext } = progress
  return (
    <Link className="lvc" to="/profile/levels">
      <Level n={level} size={56} />
      <span>
        <b>
          {level}-й уровень{stars > 0 && `, звёзд ${money(stars)}`}
        </b>
        <Bar value={xp} max={xpNext} label="Опыт" />
        <span className="sm num mute">
          {money(xp)} из {money(xpNext)} опыта
        </span>
      </span>
      <span className="b sec">Награды</span>
    </Link>
  )
}

export function History() {
  const [result, setResult] = useState<'all' | Outcome>('all')
  const [game, setGame] = useState<'all' | Game>('all')
  const matches = useInfiniteQuery(
    queries.matches(game === 'all' ? undefined : game, result === 'all' ? undefined : result),
  )
  const items = matches.data?.pages.flatMap((p) => p.items)
  return (
    <Shell section="profile">
      <main className="main">
        <h1>Партии</h1>
        <Tabs at="/profile/history" />
        <section className="col">
          <div className="row wrap" style={{ gap: '12px 28px' }}>
            <Filter
              label="Игра"
              value={game}
              onChange={setGame}
              options={[
                ['all', 'Все игры'],
                ['domino', 'Домино'],
                ['nardy', 'Нарды'],
              ]}
            />
            <Filter
              label="Итог"
              value={result}
              onChange={setResult}
              options={[
                ['all', 'Любой итог'],
                ['win', 'Победы'],
                ['loss', 'Поражения'],
                ['draw', 'Ничьи'],
              ]}
            />
          </div>
          {items?.length ? (
            <ul>
              {items.map((m) => (
                <MatchRow key={m.id} match={m} />
              ))}
            </ul>
          ) : items ? (
            <section className="empty">
              <h2>{result === 'all' && game === 'all' ? 'Партий пока не было' : 'Таких партий нет'}</h2>
              <Link className="b" to="/lobby">
                Найти соперника
              </Link>
            </section>
          ) : matches.isError ? (
            <LoadError text={textOf(matches.error)} onRetry={() => matches.refetch()} />
          ) : (
            <MatchesWait rows={FIRST_ROWS} />
          )}
          {matches.hasNextPage && (
            <MoreButton busy={matches.isFetchingNextPage} onClick={() => matches.fetchNextPage()} />
          )}
        </section>
      </main>
    </Shell>
  )
}

function Row({ title, note, children }: { title: string; note?: string | undefined; children?: ReactNode }) {
  return (
    <div className="set">
      {note ? (
        <span>
          <b>{title}</b>
          <br />
          <span className="mute sm">{note}</span>
        </span>
      ) : (
        <b>{title}</b>
      )}
      {children}
    </div>
  )
}

export function Settings() {
  const me = useQuery(queries.me).data
  const settings = useSettings()
  const navigate = useNavigate()
  const nickname = useNickname(me?.nickname ?? '')
  const [avatarId, setAvatarId] = useState(me?.avatarId ?? 0)
  const [honors, setHonors] = useState<Honors>({
    frame: me?.equipped.frame ?? 'none',
    title: me?.equipped.title ?? 'none',
  })
  const [dialog, setDialog] = useState<'password' | 'code' | 'delete' | null>(null)
  const save = useMutation({
    mutationFn: async () => {
      const next = await api.updateProfile(nickname.value, avatarId)
      for (const kind of ['frame', 'title'] as const) {
        if (honors[kind] !== next.equipped[kind])
          next.equipped = (await api.equip(kind, honors[kind])).equipped
      }
      return next
    },
    onSuccess: (next) => {
      queryClient.setQueryData(queries.me.queryKey, next)
      void queryClient.invalidateQueries({ queryKey: queries.shop.queryKey })
      toast('check', 'Профиль сохранён')
    },
    onError: nickname.fail,
  })
  const failure = save.isError ? failureOf(save.error).code : null
  const signOut = useMutation({
    mutationFn: api.signOut,
    onSuccess: async () => {
      forget()
      await navigate({ to: '/login' })
      queryClient.clear()
    },
    onError: (e) => toast('alert', textOf(e)),
  })
  return (
    <Shell section="profile">
      <main className="main">
        <h1>Настройки</h1>
        <Tabs at="/profile/settings" />
        <Ghost when={!me}>
          <div className="two">
            <div className="col" style={{ gap: 36 }}>
              <section>
                <form
                  className="col"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (nickname.valid) return save.mutate()
                    nickname.reject()
                    focusInvalid(e.currentTarget)
                  }}
                >
                  <h2>Профиль</h2>
                  {failure && failure !== 'NICKNAME_TAKEN' && failure !== 'VALIDATION_FAILED' && (
                    <Alert>{errorText(failure)}</Alert>
                  )}
                  <NicknameField state={nickname} />
                  <AvatarPicker value={avatarId} onChange={setAvatarId} />
                  <HonorsPicker avatarId={avatarId} value={honors} onChange={setHonors} />
                  <Button
                    type="submit"
                    style={{ alignSelf: 'flex-start' }}
                    busy={save.isPending}
                    busyLabel="Сохраняем"
                  >
                    Сохранить
                  </Button>
                </form>
              </section>
              <section className="col" style={{ gap: 4 }}>
                <h2>Игра</h2>
                <Switch
                  title="Звук игры"
                  note="Стук костей, шашек и кубиков"
                  checked={settings.sound}
                  onChange={(sound) => settings.set({ sound })}
                />
                <Switch
                  title="Подсветка ходов"
                  note="Показывать, чем можно ходить"
                  checked={settings.hints}
                  onChange={(hints) => settings.set({ hints })}
                />
                <Switch
                  title="Цветные точки"
                  note="Свой цвет для каждого числа в домино"
                  checked={settings.colorDots}
                  onChange={(colorDots) => settings.set({ colorDots })}
                />
                <Switch
                  title="Скины соперника"
                  note="Если выключить, его кости и шашки будут обычными"
                  checked={settings.rivalSkins}
                  onChange={(rivalSkins) => settings.set({ rivalSkins })}
                />
                <Switch
                  title="Чат с соперниками"
                  note="Если выключить, сообщения не придут"
                  checked={settings.chat}
                  onChange={(chat) => settings.set({ chat })}
                />
                {!me?.plus.active && (
                  <Row title="Реклама" note="Когда она бывает и что узнаёт сеть">
                    <Link to="/profile/settings/ads" style={{ padding: '10px 0' }}>
                      Настроить
                    </Link>
                  </Row>
                )}
              </section>
            </div>
            <section className="panel col" style={{ gap: 4 }}>
              <h2>Аккаунт</h2>
              <Row title="Дубль+">
                <Link to="/plus" style={{ padding: '10px 0' }}>
                  {me?.plus.active ? 'Управлять' : 'Подключить'}
                </Link>
              </Row>
              <Row title="Пароль">
                <button
                  type="button"
                  className="link"
                  style={{ padding: '10px 0' }}
                  onClick={() => setDialog('password')}
                >
                  Сменить
                </button>
              </Row>
              <Row title="Код восстановления" note="Нужен, если забудете пароль">
                <button
                  type="button"
                  className="link"
                  style={{ padding: '10px 0', whiteSpace: 'nowrap', flex: 'none' }}
                  onClick={() => setDialog('code')}
                >
                  {me?.recovery === 'none' ? 'Создать' : 'Создать новый'}
                </button>
              </Row>
              <Row title="Выйти на этом устройстве">
                <button
                  type="button"
                  className="link"
                  style={{ padding: '10px 0' }}
                  disabled={signOut.isPending}
                  onClick={() => signOut.mutate()}
                >
                  Выйти
                </button>
              </Row>
              <Row title="Удалить аккаунт">
                <button
                  type="button"
                  className="link"
                  style={{ padding: '10px 0', color: 'var(--err)' }}
                  onClick={() => setDialog('delete')}
                >
                  Удалить
                </button>
              </Row>
            </section>
          </div>
        </Ghost>
      </main>
      {dialog === 'password' && <PasswordDialog onClose={() => setDialog(null)} />}
      {dialog === 'code' && <CodeDialog onClose={() => setDialog(null)} />}
      {dialog === 'delete' && <DeleteDialog balance={me?.balance ?? 0} onClose={() => setDialog(null)} />}
    </Shell>
  )
}

function forget() {
  signedIn.set(false)
  disconnect()
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const nickname = useQuery(queries.me).data?.nickname ?? ''
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [tried, setTried] = useState(false)
  const change = useMutation({
    mutationFn: () => api.changePassword(current, next),
    onSuccess: () => {
      patchMe({ recovery: 'unconfirmed' })
      toast('check', 'Пароль сохранён')
    },
  })
  const failure = change.error && failureOf(change.error)
  const tooWeak = failure?.code === 'PASSWORD_TOO_WEAK' ? errorText(failure.code) : null
  const problem =
    next.length < PASSWORD_MIN
      ? errorText('PASSWORD_TOO_SHORT')
      : next.length > PASSWORD_MAX
        ? errorText('PASSWORD_TOO_LONG')
        : isWeakPassword(next, nickname || ' ')
          ? errorText('PASSWORD_TOO_WEAK')
          : null
  if (change.data) return <NewCodeDialog code={change.data.recoveryCode} onClose={onClose} />
  return (
    <Dialog label="Сменить пароль" onClose={onClose}>
      <DialogHead title="Сменить пароль" onClose={onClose} />
      <p>Вход на других устройствах завершится, а код восстановления сменится.</p>
      {failure && !tooWeak && !failure.fields.password && <Alert>{errorText(failure.code)}</Alert>}
      <form
        noValidate
        className="col"
        style={{ gap: 20 }}
        onSubmit={(e) => {
          e.preventDefault()
          setTried(true)
          if (current && !problem) change.mutate()
          else focusInvalid(e.currentTarget)
        }}
      >
        <Field
          label="Старый пароль"
          type="password"
          name="current"
          autoComplete="current-password"
          data-autofocus
          value={current}
          error={tried && !current ? 'Введите пароль' : failure?.fields.password}
          onChange={(e) => {
            setCurrent(e.target.value)
            change.reset()
          }}
        />
        <Field
          label="Новый пароль"
          type="password"
          name="next"
          autoComplete="new-password"
          hint={`Не меньше ${PASSWORD_MIN} символов`}
          value={next}
          error={tried ? (problem ?? tooWeak) : null}
          onChange={(e) => {
            setNext(e.target.value)
            change.reset()
          }}
        />
        <p className="sm">
          <Link to="/forgot">Не помню старый пароль</Link>
        </p>
        <div className="acts">
          <button type="button" className="b out" onClick={onClose}>
            Отмена
          </button>
          <Button type="submit" busy={change.isPending} busyLabel="Меняем">
            Сменить
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** Перед удалением аккаунта: деньги за нетронутые монеты ещё можно вернуть. */
function MoneyBack() {
  const purchases = useQuery(queries.coins).data?.purchases ?? []
  const sumOf = (list: CoinPurchase[]) =>
    price(
      list.reduce((sum, p) => sum + p.amount, 0),
      list[0]?.currency ?? 'USD',
    )
  const open = purchases.filter((p) => p.refundable)
  const waiting = purchases.filter((p) => p.status === 'refunding')
  const [first, second] = open
  if (!first)
    return waiting.length ? (
      <section className="debt rf">
        <b className="num">Возврат {sumOf(waiting)} завершится и после удаления</b>
      </section>
    ) : null
  const [day = ''] = when(first.paidAt).split(',')
  return (
    <section className="debt rf">
      <span>
        <b className="num">
          За монеты можно вернуть {second && 'до '}
          {sumOf(open)}
        </b>
        <span>
          {second
            ? 'Купленные монеты не потрачены.'
            : `${money(first.coins)} монет куплены ${lowerFirst(day)} и не потрачены.`}{' '}
          После удаления аккаунта попросить возврат будет нельзя.
        </span>
      </span>
      {second ? (
        <Link className="b" to="/wallet" search={{ show: 'purchase' }}>
          К покупкам
        </Link>
      ) : (
        <button type="button" className="b" onClick={() => askRefund(first.id)}>
          Вернуть деньги
        </button>
      )}
    </section>
  )
}

function DeleteDialog({ balance, onClose }: { balance: number; onClose: () => void }) {
  const navigate = useNavigate()
  const refunding = useRefund((s) => s.open !== null)
  useEffect(() => closeRefund, [])
  const [password, setPassword] = useState('')
  const [missing, setMissing] = useState(false)
  const remove = useMutation({
    mutationFn: () => api.deleteAccount(password),
    onSuccess: async () => {
      forget()
      await navigate({ to: '/' })
      queryClient.clear()
      toast('check', 'Аккаунт удалён')
    },
  })
  const failure = remove.error && failureOf(remove.error)
  const wrong = missing ? 'Введите пароль' : failure?.fields.password
  if (refunding) return <Refund />
  return (
    <Dialog key="delete" label="Удалить аккаунт" onClose={onClose}>
      <h2>Удалить аккаунт?</h2>
      <MoneyBack />
      <p>Пропадут {money(balance)} монет, рейтинг и история партий. Восстановить их не получится.</p>
      {failure && !wrong && (
        <Alert>
          {failure.code === 'ALREADY_IN_MATCH' ? 'Сначала закончите партию' : errorText(failure.code)}
        </Alert>
      )}
      <form
        noValidate
        className="col"
        style={{ gap: 20 }}
        onSubmit={(e) => {
          e.preventDefault()
          setMissing(!password)
          if (password) remove.mutate()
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
          error={wrong}
          onChange={(e) => {
            setPassword(e.target.value)
            setMissing(false)
            remove.reset()
          }}
        />
        <div className="acts">
          <button type="button" className="b out" onClick={onClose}>
            Оставить
          </button>
          <Button
            type="submit"
            style={{ background: 'var(--err)' }}
            busy={remove.isPending}
            busyLabel="Удаляем"
          >
            Удалить навсегда
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
