import type { ItemRef, Me, PlusInfo, PlusPlan, PlusPlanId } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { type ReactNode, useEffect, useId, useState } from 'react'
import { price, useOutside } from '../features/plus/plus.ts'
import { useHoldToasts } from '../features/progress/rewards.ts'
import { api, patchMe, queries, queryClient } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { longDate, plural } from '../lib/format.ts'
import { PLUS } from '../lib/samples.ts'
import { chosenPlan, plusSeen, returnTo } from '../lib/session.ts'
import { toast } from '../lib/toast.ts'
import { Tile } from '../ui/domino.tsx'
import { Ghost, useOpening } from '../ui/Ghost.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { ItemPicture } from '../ui/items.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Alert, BackLink, Button, Dialog, LoadError, PlusMark, Switch } from '../ui/ui.tsx'

/** Как часто спрашиваем о подтверждении, если уведомление потерялось. */
const ASK_EVERY = 3_000

const INTRO = 'Играйте без рекламы и разбирайте свои партии. На раздачу, кубики и рейтинг подписка не влияет.'

/** Кто ещё не вошёл, видит, что даёт подписка, и сначала создаёт аккаунт. */
export function Plus() {
  const opening = useOpening()
  return useQuery({ ...queries.me, enabled: false }).data || opening ? <MyPlus /> : <GuestPlus />
}

function GuestPlus() {
  const { data, isPending } = useQuery(queries.plans)
  const [first, second] = [...(data?.plans ?? [])].sort((a, b) => b.amount - a.amount)
  const back = () => returnTo.set('/plus')
  const cost = (p: PlusPlan) => `${price(p.amount, p.currency)} ${TERM[p.id].per}`
  return (
    <Shell>
      <main className="main">
        <Head />
        <div className="two">
          <Features skins={6} />
          <section className="panel col" style={{ alignSelf: 'start' }}>
            {isPending ? (
              <Ghost>
                <h2>24,99 $ в год</h2>
                <p>Или 3,99 $ в месяц. Подписка привязана к аккаунту, поэтому сначала создайте его.</p>
              </Ghost>
            ) : first ? (
              <>
                <h2>{cost(first)}</h2>
                <p>
                  {second && `Или ${cost(second)}. `}Подписка привязана к аккаунту, поэтому сначала создайте
                  его.
                </p>
              </>
            ) : (
              <>
                <h2>Скоро</h2>
                <p>Мы готовим оплату. Играть можно уже сейчас, бесплатно.</p>
              </>
            )}
            <Link className="b big full" to="/signup" onClick={back}>
              Создать аккаунт
            </Link>
            <p className="mute sm">
              Уже есть аккаунт?{' '}
              <Link to="/login" onClick={back}>
                Войти
              </Link>
            </p>
          </section>
        </div>
      </main>
    </Shell>
  )
}

const Head = () => (
  <section className="phd">
    <div className="col" style={{ gap: 12 }}>
      <h1 className="row" style={{ gap: 12 }}>
        <PlusMark size={44} plain />
        Дубль+
      </h1>
      <p style={{ fontSize: 18 }}>{INTRO}</p>
    </div>
    <div className="pim" aria-hidden="true">
      <Tile a={6} b={6} skin="garland" />
      <Tile a={5} b={4} skin="jan" />
      <ItemPicture kind="checkers" id="wreath" scale={1.5} />
    </div>
  </section>
)

function MyPlus() {
  const me = useQuery(queries.me).data
  const info = useQuery(queries.plus)
  const { payment } = useSearch({ strict: false })
  const active = me?.plus.active ?? plusSeen.get()
  return (
    <Shell section="profile" overlay={payment && me && <Payment me={me} payment={payment} />}>
      <main className="main">
        {active ? (
          <div className="col" style={{ gap: 8 }}>
            <BackLink to="/profile/settings">Настройки</BackLink>
            <h1 className="row" style={{ gap: 12 }}>
              <PlusMark size={40} plain />
              Дубль+
            </h1>
          </div>
        ) : (
          <Head />
        )}
        {me && info.data ? (
          active ? (
            <Manage plus={me.plus} info={info.data} />
          ) : (
            <Offer info={info.data} />
          )
        ) : info.isError ? (
          <LoadError text={textOf(info.error)} onRetry={() => info.refetch()} />
        ) : (
          <Ghost>
            {active ? (
              <Manage plus={me?.plus ?? { until: null, badge: true }} info={PLUS} />
            ) : (
              <Offer info={PLUS} />
            )}
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

// ---- что входит и оплата

function Features({ skins }: { skins: number }) {
  const rows: [string, string, string][] = [
    ['Реклама', 'После партий и в лобби', 'Нет'],
    ['Разбор партий', 'Нет', 'До 20 в день'],
    ['Статистика', 'Общая', 'По периодам, соперникам и причинам поражений'],
    [
      'Награды сезона',
      'Одна дорожка',
      skins ? `Две, ещё ${skins} ${plural(skins, 'скин', 'скина', 'скинов')}` : 'Две',
    ],
    ['Скин месяца', 'Нет', 'Каждый месяц новый, остаётся навсегда'],
    ['Наборы вида', '1', '5'],
    ['Значок у ника', 'Нет', 'Есть, можно скрыть'],
  ]
  return (
    <section className="col">
      <h2>Что входит</h2>
      <table className="ptb">
        <thead>
          <tr>
            <th scope="col">
              <span className="vh">Возможность</span>
            </th>
            <th scope="col">Бесплатно</th>
            <th scope="col">Дубль+</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([title, free, plus]) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              <td>{free}</td>
              <td>{plus}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function Offer({ info: { track, plans } }: { info: PlusInfo }) {
  return (
    <div className="two">
      <Features skins={track.total} />
      <section className="ppl">
        {plans.length ? (
          <Plans plans={plans} />
        ) : (
          <>
            <Alert kind="info">Оформить подписку пока нельзя: мы готовим оплату.</Alert>
            <button type="button" className="b big full" disabled>
              Оформить
            </button>
          </>
        )}
      </section>
    </div>
  )
}

const TERM: Record<PlusPlanId, { name: string; per: string; every: string; on: string }> = {
  year: { name: 'Год', per: 'в год', every: 'каждый год', on: 'на год' },
  month: { name: 'Месяц', per: 'в месяц', every: 'каждый месяц', on: 'на месяц' },
}

function Plans({ plans }: { plans: PlusInfo['plans'] }) {
  const [chosen, setChosen] = useState(chosenPlan.get)
  const plan = plans.find((p) => p.id === chosen) ?? plans[0]
  const name = useId()
  const pay = useOutside(api.checkout)
  if (!plan) return null
  const { per, every } = TERM[plan.id]
  return (
    <>
      <fieldset disabled={pay.busy}>
        <legend>Срок</legend>
        {plans.map(({ id, amount, currency }) => (
          <label key={id}>
            <input type="radio" name={name} checked={id === plan.id} onChange={() => setChosen(id)} />
            <span>
              <b>{TERM[id].name}</b>
              <span className="num">
                {price(amount, currency)} {TERM[id].per}
              </span>
              {id === 'year' && (
                <span className="sm mute">Выходит {price(amount / 12, currency)} в месяц</span>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      {pay.isError && <Alert>{textOf(pay.error)}</Alert>}
      <Button
        className="big full"
        busy={pay.busy}
        busyLabel="Открываем оплату"
        onClick={() => {
          chosenPlan.set(plan.id)
          pay.mutate(plan.id)
        }}
      >
        Оформить за {price(plan.amount, plan.currency)} {per}
      </Button>
      <p className="mute sm">
        Продлевается сама {every}, пока вы не отмените. Отменить можно в любой момент в настройках, доступ
        останется до конца срока. Оплата откроется на странице платёжного сервиса, данные карты мы не видим.
      </p>
    </>
  )
}

// ---- управление

function Manage({ plus, info }: { plus: Pick<Me['plus'], 'until' | 'badge'>; info: PlusInfo }) {
  const { quota, looks, track, subscription } = info
  // После срока доступ держится ещё немного на случай задержки оплаты. Игроку называем сам срок.
  const end = subscription?.status === 'past_due' ? plus.until : (subscription?.periodEnd ?? plus.until)
  const until = longDate(end ?? new Date().toISOString())
  const badge = useMutation({
    scope: { id: 'plus-badge' },
    mutationFn: api.plusBadge,
    onMutate: (show) =>
      queryClient.setQueryData(
        queries.me.queryKey,
        (me) => me && { ...me, plus: { ...me.plus, badge: show } },
      ),
    onError: (e) => {
      toast('alert', textOf(e))
      void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
    },
  })
  const row = (icon: IconName, title: string, note: string, link: ReactNode) => (
    <li>
      <Icon name={icon} size={24} />
      <span>
        <b>{title}</b>
        <span>{note}</span>
      </span>
      {link}
    </li>
  )
  return (
    <>
      {subscription?.status === 'past_due' && (
        <Alert kind="warn">
          Не получилось продлить подписку. Обновите способ оплаты до {until}, иначе она закончится.
        </Alert>
      )}
      <div className="two">
        <div className="col" style={{ gap: 28 }}>
          <section className="col" style={{ gap: 4 }}>
            <h2>Что сейчас доступно</h2>
            <ul className="pav">
              {row(
                'chart',
                'Разбор партий',
                quota ? `Сегодня осталось ${quota.left} из ${quota.limit}` : 'До 20 в день',
                <Link className="b sec" to="/profile/history">
                  Выбрать партию
                </Link>,
              )}
              {row(
                'up',
                'Подробная статистика',
                'За всё время игры',
                <Link className="b sec" to="/profile/stats">
                  Открыть
                </Link>,
              )}
              {track.total > 0 &&
                row(
                  'gift',
                  'Вторая дорожка сезона',
                  `Получено ${track.owned} из ${track.total} скинов`,
                  <Link className="b sec" to="/season">
                    К сезону
                  </Link>,
                )}
              {row(
                'shop',
                'Наборы вида',
                `Сохранено ${looks.saved} из ${looks.limit}`,
                <Link className="b sec" to="/shop/looks">
                  Наборы
                </Link>,
              )}
            </ul>
          </section>
          <section className="col" style={{ gap: 4 }}>
            <h2>Вид</h2>
            <Switch
              title="Показывать значок"
              note="Его видят соперники рядом с ником"
              checked={plus.badge}
              onChange={(show) => badge.mutate(show)}
            />
          </section>
        </div>
        <Payments info={info} until={until} />
      </div>
    </>
  )
}

function Payments({ info: { subscription, plans }, until }: { info: PlusInfo; until: string }) {
  const [cancelling, setCancelling] = useState(false)
  const portal = useOutside(api.billingPortal)
  const toPortal = (label: string, className: string) => (
    <Button
      className={`${className} full`}
      busy={portal.busy}
      busyLabel="Открываем"
      onClick={() => portal.mutate(undefined)}
    >
      {label}
    </Button>
  )
  const cancel = (
    <button type="button" className="b out full" onClick={() => setCancelling(true)}>
      Отменить подписку
    </button>
  )
  const plan = plans.find((p) => p.id === subscription?.plan)
  return (
    <section className="panel col">
      {!subscription ? (
        <>
          <h2>Доступ открыт</h2>
          <p>До {until}, списаний не будет.</p>
        </>
      ) : subscription.status === 'cancelled' ? (
        <>
          <h2>Подписка отменена</h2>
          <p>Доступ до {until}, больше списаний не будет.</p>
          {toPortal('Возобновить', '')}
        </>
      ) : subscription.status === 'past_due' ? (
        <>
          <h2>Нужна оплата</h2>
          <p>Доступ пока сохраняется до {until}.</p>
          {toPortal('Обновить способ оплаты', '')}
          {cancel}
        </>
      ) : (
        <>
          <h2>Подписка {TERM[subscription.plan].on}</h2>
          <p>
            Следующее списание {longDate(subscription.periodEnd)}
            {plan && `, ${price(plan.amount, plan.currency)}`}.
          </p>
          {toPortal('Способ оплаты и чеки', 'sec white')}
          {cancel}
        </>
      )}
      {portal.isError && <Alert>{textOf(portal.error)}</Alert>}
      {cancelling && <CancelDialog until={until} onClose={() => setCancelling(false)} />}
    </section>
  )
}

function CancelDialog({ until, onClose }: { until: string; onClose: () => void }) {
  const cancel = useMutation({
    mutationFn: api.cancelPlus,
    onSuccess: ({ subscription }) => {
      queryClient.setQueryData(queries.plus.queryKey, (info) => info && { ...info, subscription })
      void queryClient.invalidateQueries({ queryKey: queries.me.queryKey })
      onClose()
    },
  })
  return (
    <Dialog label="Отменить подписку" onClose={onClose}>
      <div className="col" style={{ gap: 10 }}>
        <h2>Отменить подписку?</h2>
        <p>Всё останется доступно до {until}. Потом вернётся реклама и одна дорожка сезона.</p>
        <p className="mute">Полученные скины остаются у вас.</p>
      </div>
      {cancel.isError && <Alert>Подписка не отменена. {textOf(cancel.error)}</Alert>}
      <div className="acts">
        <Button className="sec" busy={cancel.isPending} busyLabel="Отменяем" onClick={() => cancel.mutate()}>
          Отменить
        </Button>
        <button type="button" className="b sec" disabled={cancel.isPending} onClick={onClose}>
          Оставить
        </button>
      </div>
    </Dialog>
  )
}

// ---- возвращение со страницы оплаты

function Payment({ me, payment }: { me: Me; payment: 'done' | 'failed' }) {
  const navigate = useNavigate()
  const stay = () => void navigate({ to: '/plus', search: {}, replace: true, resetScroll: false })
  const toLobby = () => void navigate({ to: '/lobby', replace: true })
  if (payment === 'failed') return me.plus.active ? null : <Failed onClose={stay} />
  return me.plus.active ? (
    <Done plus={me.plus} onClose={stay} toLobby={toLobby} />
  ) : (
    <Waiting onClose={toLobby} />
  )
}

/** Возврат в игру ещё не значит, что деньги пришли: ждём ответ сервера. */
function Waiting({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const timer = setInterval(
      () => void queryClient.invalidateQueries({ queryKey: queries.me.queryKey }),
      ASK_EVERY,
    )
    return () => clearInterval(timer)
  }, [])
  return (
    <Dialog label="Ждём оплату" onClose={onClose}>
      <div className="mid col">
        <span className="spin dk" aria-hidden="true" />
        <div role="status">
          <h2>Ждём подтверждение оплаты</h2>
        </div>
        <p className="mute">Обычно меньше минуты. Окно можно закрыть, подписка включится сама.</p>
      </div>
      <button type="button" className="b out full" onClick={onClose}>
        Закрыть
      </button>
    </Dialog>
  )
}

const SHOWN = 3
type Gift = { item: ItemRef; label: string }

function Done({ plus, onClose, toLobby }: { plus: Me['plus']; onClose: () => void; toLobby: () => void }) {
  useHoldToasts(true)
  const season = useQuery(queries.season).data
  const until = useQuery(queries.plus).data?.subscription?.periodEnd
  // Окно про скин месяца уже не нужно: он показан здесь.
  const [month] = useState(plus.monthSkin)
  useEffect(() => {
    if (!month) return
    api.plusSeen('month').then(
      () => patchMe({ plus: { ...plus, monthSkin: null } }),
      () => {},
    )
  }, [month, plus])
  const gifts: Gift[] = [
    ...(month ? [{ item: month, label: 'Скин месяца' }] : []),
    ...(season?.plusSteps ?? [])
      .filter((s) => s.owned)
      .map((s) => ({ item: s.item, label: `Шаг ${s.n} сезона` })),
  ]
  const more = gifts.length - SHOWN
  return (
    <Dialog label="Подписка включена" onClose={onClose}>
      <div className="mid col" style={{ gap: 14 }}>
        <span className="up">
          <span className="lvl">
            <PlusMark size={88} plain />
          </span>
        </span>
        <h2>Дубль+ включён</h2>
        <p className="mute">{until && `До ${longDate(until)}. `}Рекламы больше нет.</p>
        <div className="row wrap" style={{ justifyContent: 'center', gap: 12 }}>
          {gifts.slice(0, SHOWN).map(({ item, label }) => (
            <span className="gift" key={`${item.kind}:${item.id}`}>
              <ItemPicture {...item} />
              <b>{label}</b>
            </span>
          ))}
        </div>
        {more > 0 && (
          <p className="mute">
            И ещё {more} {plural(more, 'скин', 'скина', 'скинов')} за пройденные шаги.
          </p>
        )}
      </div>
      <button type="button" className="b big full" onClick={onClose}>
        Посмотреть
      </button>
      <button type="button" className="b out full" onClick={toLobby}>
        В лобби
      </button>
    </Dialog>
  )
}

function Failed({ onClose }: { onClose: () => void }) {
  const pay = useOutside(api.checkout)
  return (
    <Dialog label="Оплата не прошла" onClose={onClose}>
      <div className="mid col">
        <span style={{ color: 'var(--err)' }}>
          <Icon name="alert" size={56} />
        </span>
        <h2>Оплата не прошла</h2>
        <p className="mute">Подписка не включена. Попробуйте ещё раз или возьмите другую карту.</p>
      </div>
      {pay.isError && <Alert>{textOf(pay.error)}</Alert>}
      <Button
        className="big full"
        busy={pay.busy}
        busyLabel="Открываем оплату"
        onClick={() => pay.mutate(chosenPlan.get())}
      >
        Повторить
      </Button>
      <button type="button" className="b out full" onClick={onClose}>
        Не сейчас
      </button>
    </Dialog>
  )
}
