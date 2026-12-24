import { TOPUP_DAY_LIMIT, TOPUP_MAX, TOPUP_MIN, type WalletEntry } from '@domino/contracts'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { GAME_NAME } from '../features/match/texts.ts'
import { api, failureOf, patchMe, queries, queryClient } from '../lib/api.ts'
import { errorText, textOf } from '../lib/errors.ts'
import { isWhole, lowerFirst, money, NOT_WHOLE, shownSum, signed, typedSum, when } from '../lib/format.ts'
import { feltName } from '../ui/felts.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { Shell } from '../ui/Shell.tsx'
import {
  Alert,
  BackLink,
  Button,
  Coin,
  CoinIcon,
  Count,
  Dialog,
  Field,
  Filter,
  focusInvalid,
  LoadError,
} from '../ui/ui.tsx'
import { ListSkeleton } from './lobby.tsx'

const KINDS: Record<WalletEntry['kind'], { icon: IconName; tone: string; title: string }> = {
  payout: { icon: 'up', tone: 't', title: 'Выигрыш' },
  stake_hold: { icon: 'down', tone: '', title: 'Ставка в партии' },
  topup: { icon: 'plus', tone: 'y', title: 'Пополнение' },
  refund: { icon: 'undo', tone: '', title: 'Возврат ставки' },
  purchase: { icon: 'felt', tone: '', title: 'Фон стола' },
  signup_bonus: { icon: 'gift', tone: 'y', title: 'Подарок за регистрацию' },
}

function about({ kind, game, opponent, cancelled }: WalletEntry) {
  if (kind === 'topup') return 'тестовое'
  const what =
    kind !== 'refund'
      ? opponent && `соперник ${opponent}`
      : cancelled
        ? `партия отменена${opponent ? `, ${opponent}` : ''}`
        : `ничья${opponent ? ` с ${opponent}` : ''}`
  return [game && lowerFirst(GAME_NAME[game]), what].filter(Boolean).join(', ')
}

function EntryRow({ entry }: { entry: WalletEntry }) {
  const { icon, tone, title } = KINDS[entry.kind]
  return (
    <li className="li">
      <span className={`ic ${tone}`}>
        <Icon name={icon} />
      </span>
      <div>
        <b>{entry.backgroundId ? `Фон «${feltName(entry.backgroundId)}»` : title}</b>
        <div className="mute sm">{[when(entry.createdAt), about(entry)].filter(Boolean).join(' · ')}</div>
      </div>
      <span className="hide" />
      <span className={`amt ${entry.amount > 0 ? 'plus' : ''}`}>{signed(entry.amount)}</span>
    </li>
  )
}

export function Wallet() {
  const balance = useQuery(queries.me).data?.balance ?? 0
  const [kind, setKind] = useState<'all' | 'match' | 'topup'>('all')
  const entries = useInfiniteQuery(queries.entries(kind === 'all' ? undefined : kind))
  const items = entries.data?.pages.flatMap((p) => p.items)
  const empty = (
    <section className="empty">
      <span style={{ color: 'var(--act)' }}>
        <Icon name="wallet" size={56} />
      </span>
      <h2>Операций пока нет</h2>
      <p className="mute">Пополнения, ставки и выигрыши появятся здесь.</p>
    </section>
  )
  return (
    <Shell section="wallet">
      <main className="main">
        <h1>Кошелёк</h1>
        <section className="purse">
          <div>
            <p style={{ fontWeight: 600 }}>На счёте</p>
            <p className="d num">
              <Count value={balance} />
            </p>
            <p className="sm">монет</p>
          </div>
          <Link className="b big" to="/wallet/topup">
            Пополнить
          </Link>
        </section>
        {kind === 'all' && items?.length === 0 ? (
          empty
        ) : (
          <section className="col">
            <div className="row sp wrap">
              <h2>Операции</h2>
              <Filter
                value={kind}
                onChange={setKind}
                options={[
                  ['all', 'Все'],
                  ['match', 'Партии'],
                  ['topup', 'Пополнения'],
                ]}
              />
            </div>
            {items ? (
              items.length ? (
                <ul>
                  {items.map((e) => (
                    <EntryRow key={e.id} entry={e} />
                  ))}
                </ul>
              ) : (
                empty
              )
            ) : entries.isError ? (
              <LoadError text={textOf(entries.error)} onRetry={() => entries.refetch()} />
            ) : (
              <ListSkeleton />
            )}
            {entries.hasNextPage && (
              <MoreButton busy={entries.isFetchingNextPage} onClick={() => entries.fetchNextPage()} />
            )}
          </section>
        )}
      </main>
    </Shell>
  )
}

export const MoreButton = ({ busy, onClick }: { busy: boolean; onClick: () => void }) => (
  <Button className="sec" style={{ alignSelf: 'center' }} busy={busy} busyLabel="Загружаем" onClick={onClick}>
    Показать ещё
  </Button>
)

const PACKS = [
  { amount: 500, coin: 30 },
  { amount: 1000, coin: 36 },
  { amount: 2500, coin: 42 },
  { amount: 5000, coin: 48 },
]
const topupRoute = getRouteApi('/app/wallet/topup')

export function Topup() {
  const me = useQuery(queries.me).data
  const { simulate } = topupRoute.useSearch()
  const balance = me?.balance ?? 0
  const remaining = me?.topupRemaining ?? TOPUP_DAY_LIMIT
  const [pack, setPack] = useState<number | null>(1000)
  const [custom, setCustom] = useState('')
  const [dialog, setDialog] = useState<null | 'ok' | 'fail'>(null)
  const [added, setAdded] = useState(0)
  // Один ключ на одну попытку: повтор после сбоя не добавит монеты дважды.
  const key = useRef(crypto.randomUUID())
  const amount = pack ?? Number(custom)
  const renew = () => {
    key.current = crypto.randomUUID()
    topup.reset()
  }

  const topup = useMutation({
    mutationFn: (fail: boolean) => api.topup(amount, key.current, fail ? 'fail' : undefined),
    onSuccess: (result) => {
      patchMe({ balance: result.balance, topupRemaining: result.topupRemaining })
      void queryClient.invalidateQueries({ queryKey: ['entries'] })
      key.current = crypto.randomUUID()
      setAdded(result.amount)
      setDialog('ok')
    },
    onError: (e) => {
      const { code } = failureOf(e)
      if (code === 'TOPUP_LIMIT_EXCEEDED') void queryClient.invalidateQueries({ queryKey: ['me'] })
      setDialog(code === 'TOPUP_FAILED' || code === 'OFFLINE' || code === 'INTERNAL' ? 'fail' : null)
    },
  })
  const failure = topup.error && failureOf(topup.error).code

  const spent = remaining < TOPUP_MIN
  const typed = pack === null && custom !== ''
  const problem = spent
    ? null
    : typed && !isWhole(custom)
      ? NOT_WHOLE
      : typed && (amount < TOPUP_MIN || amount > TOPUP_MAX)
        ? `Можно добавить от ${money(TOPUP_MIN)} до ${money(TOPUP_MAX)} монет за раз.`
        : amount > remaining
          ? `Сейчас можно добавить не больше ${money(remaining)}.`
          : null
  const ready = !spent && !problem && amount > 0

  return (
    <Shell section="wallet">
      <main className="main" style={{ maxWidth: 800 }}>
        <div className="col" style={{ gap: 8 }}>
          <BackLink to="/wallet">Кошелёк</BackLink>
          <h1>Пополнение</h1>
        </div>
        <Alert kind="info">Пополнение тестовое: деньги не списываются, карта не нужна.</Alert>
        {spent && (
          <Alert>
            {remaining === 0
              ? errorText('TOPUP_LIMIT_EXCEEDED')
              : `За 24 часа можно добавить ${money(TOPUP_DAY_LIMIT)} монет, и этот предел почти выбран. Попробуйте позже.`}
          </Alert>
        )}
        {(failure === 'RATE_LIMITED' || failure === 'VALIDATION_FAILED') && (
          <Alert>{errorText(failure)}</Alert>
        )}
        <form
          noValidate
          style={{ display: 'contents' }}
          onSubmit={(e) => {
            e.preventDefault()
            if (ready) topup.mutate(simulate === 'fail')
            else focusInvalid(e.currentTarget)
          }}
        >
          <section className="col">
            <h2>Сколько монет добавить?</h2>
            <div className="packs" role="radiogroup" aria-label="Сумма">
              {PACKS.map((p) => (
                <label key={p.amount} className="pk">
                  <input
                    type="radio"
                    name="pack"
                    aria-label={`${money(p.amount)} монет`}
                    checked={pack === p.amount}
                    onChange={() => {
                      setPack(p.amount)
                      setCustom('')
                      renew()
                    }}
                  />
                  <span>
                    <CoinIcon size={p.coin} />
                    {money(p.amount)}
                  </span>
                </label>
              ))}
            </div>
            <Field
              label="Своя сумма"
              name="amount"
              inputMode="numeric"
              autoComplete="off"
              placeholder={`От ${money(TOPUP_MIN)} до ${money(TOPUP_MAX)}`}
              value={shownSum(custom)}
              error={problem}
              hint={spent ? undefined : `За 24 часа можно добавить ещё ${money(remaining)}`}
              onChange={(e) => {
                const text = typedSum(e.target.value, 7)
                setCustom(text)
                setPack(text ? null : 1000)
                renew()
              }}
            />
          </section>
          <section className="row sp wrap panel">
            <span>Будет на счёте</span>
            <span style={{ fontSize: 24 }}>
              <Coin size={28}>{money(balance + (ready ? amount : 0))}</Coin>
            </span>
          </section>
          <Button
            type="submit"
            className="big full"
            disabled={!ready}
            busy={topup.isPending && dialog === null}
            busyLabel="Добавляем"
          >
            {ready ? `Добавить ${money(amount)} монет` : 'Добавить монеты'}
          </Button>
        </form>
      </main>
      {dialog === 'ok' && (
        <Dialog label="Пополнение" onClose={() => setDialog(null)}>
          <div className="mid col">
            <CoinIcon size={88} />
            <h2>Добавили {money(added)} монет</h2>
            <p className="mute">Теперь на счёте {money(balance)}.</p>
          </div>
          <Link className="b big full" to="/lobby">
            Играть
          </Link>
          <Link className="b out full" to="/wallet">
            В кошелёк
          </Link>
        </Dialog>
      )}
      {dialog === 'fail' && (
        <Dialog label="Пополнение" onClose={() => setDialog(null)}>
          <div className="mid col">
            <span style={{ color: 'var(--err)' }}>
              <Icon name="alert" size={64} />
            </span>
            <h2>Монеты не добавились</h2>
            <p className="mute">Сервер не ответил. Баланс не изменился, попробуйте ещё раз.</p>
          </div>
          <Button
            className="big full"
            busy={topup.isPending}
            busyLabel="Повторяем"
            onClick={() => topup.mutate(false)}
          >
            Повторить
          </Button>
          <Link className="b out full" to="/wallet">
            Позже
          </Link>
        </Dialog>
      )}
    </Shell>
  )
}
