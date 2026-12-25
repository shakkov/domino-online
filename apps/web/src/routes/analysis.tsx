import type {
  Analysis as AnalysisData,
  AnalysisQuota,
  DominoDetail,
  DominoPlay,
  Grade,
  MatchDetail,
  MoveReview,
  NardyDetail,
  NardyStep,
} from '@domino/contracts'
import { ANALYSES_PER_DAY, GRADES } from '@domino/contracts'
import { startPoints } from '@domino/engine'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { boardSkins, tileSkins, useLooks } from '../features/match/looks.ts'
import { onScreen } from '../features/match/nardy/lines.ts'
import { monthly } from '../features/plus/PlusStrip.tsx'
import { useAnalysis } from '../features/plus/plus.ts'
import { Till } from '../features/progress/Midnight.tsx'
import { failureOf, queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { plural } from '../lib/format.ts'
import { TableChain, Tile, tileName, tilePair, toChain } from '../ui/domino.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { feltOf } from '../ui/items.tsx'
import { Board, positionOf } from '../ui/nardy.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Bar, Button, LoadError, PlusMark } from '../ui/ui.tsx'
import { NotFound } from './errors.tsx'

const route = getRouteApi('/app/profile/history/$id/analysis')
/** Как часто спрашиваем, сколько ходов уже разобрано. */
const ASK_EVERY = 2_000

export function Analysis() {
  const { id } = route.useParams()
  const match = useQuery(queries.match(id))
  const state = useQuery({
    ...queries.analysis(id),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? ASK_EVERY : false),
  })
  const order = useAnalysis(id)
  const m = match.data
  const failed = match.error ?? state.error
  if (failed && failureOf(failed).code === 'MATCH_NOT_FOUND') return <NotFound />
  const back = (
    <Link to="/profile/history/$id" params={{ id }} className="row" style={{ gap: 6, minHeight: 44 }}>
      <Icon name="back" size={20} />
      {m ? `Партия с ${m.mode === 'bot' ? 'ботом' : m.opponent.nickname}` : 'К партии'}
    </Link>
  )
  const run = (label: string) => (
    <Button busy={order.isPending} busyLabel="Начинаем" onClick={() => order.mutate()}>
      {label}
    </Button>
  )
  const page = (children: ReactNode) => (
    <Shell section="profile">
      <main className="main">{children}</main>
    </Shell>
  )
  const s = state.data
  if (m && s?.status === 'ready') {
    return page(
      <>
        <div className="col" style={{ gap: 8 }}>
          {back}
          <h1>Разбор партии</h1>
          <p className="mute">
            По оценке программы. Она сравнивает ход с остальными возможными и тоже может ошибаться.
          </p>
        </div>
        <Report m={m} analysis={s.analysis} />
      </>,
    )
  }
  return page(
    <>
      {back}
      {!m || !s ? (
        failed ? (
          <LoadError text={textOf(failed)} onRetry={() => Promise.all([match.refetch(), state.refetch()])} />
        ) : (
          <Waiting id={id} />
        )
      ) : s.status === 'locked' ? (
        <Locked id={id} ready={s.ready} />
      ) : s.status === 'running' ? (
        <section className="empty">
          <span className="spin dk" aria-hidden="true" />
          <div role="status">
            <h1 className="h2">Разбираем партию</h1>
          </div>
          <p className="mute">Обычно до двух минут. Можно уйти, готовый разбор останется в этой партии.</p>
          {s.total > 0 ? (
            <>
              <Bar value={s.done} max={s.total} label="Разобрано ходов" />
              <p className="num sm">
                {s.done} {plural(s.done, 'ход', 'хода', 'ходов')} из {s.total}
              </p>
            </>
          ) : (
            <p className="sm">Ждём очереди</p>
          )}
        </section>
      ) : s.status === 'failed' ? (
        <section className="empty">
          <span style={{ color: 'var(--err)' }}>
            <Icon name="alert" size={56} />
          </span>
          <h1 className="h2">Разбор не получился</h1>
          <p className="mute">Попытка не потрачена. Попробуйте ещё раз чуть позже.</p>
          {run('Повторить')}
        </section>
      ) : s.quota.left < 1 ? (
        <Limit id={id} quota={s.quota} />
      ) : (
        <section className="empty">
          <span style={{ color: 'var(--act)' }}>
            <Icon name="chart" size={56} />
          </span>
          <h1 className="h2">Разбор партии</h1>
          <p className="mute">Где вы выбрали лучший ход, а где был ход сильнее.</p>
          {run('Разобрать')}
        </section>
      )}
    </>,
  )
}

const Limit = ({ id, quota }: { id: string; quota: AnalysisQuota }) => (
  <Refusal
    id={id}
    title="На сегодня разборы закончились"
    icon={
      <span style={{ color: 'var(--act)' }}>
        <Icon name="chart" size={56} />
      </span>
    }
  >
    Вы разобрали {quota.limit} {plural(quota.limit, 'партию', 'партии', 'партий')}. Новые {quota.limit} будут
    через <Till at={quota.resetsAt} />.
  </Refusal>
)

const Waiting = ({ id }: { id: string }) => (
  <Ghost>
    <Refusal
      id={id}
      title="Разбор входит в «Дубль+»"
      icon={<PlusMark size={64} plain />}
      action={<span className="b">Подключить от 2,08 $ в месяц</span>}
    >
      Увидите оценку каждого своего хода и ход, который был сильнее. До {ANALYSES_PER_DAY} партий в день.
    </Refusal>
  </Ghost>
)

/** Подписки нет. ready: разбор этой партии сделали, пока она была. */
function Locked({ id, ready }: { id: string; ready: boolean }) {
  const plans = useQuery(queries.plans)
  if (plans.isPending) return <Waiting id={id} />
  const cost = monthly(plans.data?.plans)
  return (
    <Refusal
      id={id}
      title={ready ? 'Разбор сохранился' : 'Разбор входит в «Дубль+»'}
      icon={
        <span>
          <PlusMark size={64} plain />
        </span>
      }
      action={
        <Link className="b" to="/plus">
          {cost ? `Подключить от ${cost} в месяц` : 'Что входит'}
        </Link>
      }
    >
      {ready
        ? 'Он откроется, когда подписка снова заработает.'
        : `Увидите оценку каждого своего хода и ход, который был сильнее. До ${ANALYSES_PER_DAY} партий в день.`}
      {plans.data && !cost && ' Подписка скоро откроется, мы готовим оплату.'}
    </Refusal>
  )
}

function Refusal(props: {
  id: string
  title: string
  icon: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="empty">
      {props.icon}
      <h1 className="h2">{props.title}</h1>
      <p className="mute">{props.children}</p>
      <div className="row wrap" style={{ justifyContent: 'center', gap: 12 }}>
        {props.action}
        <Link className="b sec" to="/profile/history/$id" params={{ id: props.id }}>
          К партии
        </Link>
      </div>
    </section>
  )
}

// ---- готовый разбор

const GRADE: Record<Grade, readonly [name: string, tone: string, icon: IconName]> = {
  best: ['Лучший', 'best', 'check'],
  good: ['Хороший', 'good', 'check'],
  inaccuracy: ['Неточность', 'slip', 'alert'],
  mistake: ['Ошибка', 'miss', 'x'],
}
function GradeTag({ grade }: { grade: Grade | null }) {
  if (!grade) return <span className="mute sm">Без выбора</span>
  const [name, tone, icon] = GRADE[grade]
  return (
    <span className={`gr ${tone}`}>
      <Icon name={icon} size={14} />
      {name}
    </span>
  )
}

/** Ход готовыми словами и картинками. */
type Step = Omit<MoveReview<unknown>, 'played' | 'best' | 'why'> & {
  title: string
  played: string
  best: string
  pictures: ReactNode
  why: string | null
}

function Report({ m, analysis }: { m: MatchDetail; analysis: AnalysisData }) {
  const { accuracy, moves } = analysis
  const count = (grade: Grade) => moves.filter((r) => r.grade === grade).length
  const steps =
    analysis.game === 'nardy' && m.game === 'nardy'
      ? analysis.moves.map((r) => nardyStep(m, r))
      : analysis.game === 'domino'
        ? analysis.moves.map(dominoStep)
        : []
  return (
    <>
      <section className="asum">
        <div className="hot">
          <b className="num">{accuracy === null ? '—' : `${accuracy}%`}</b>
          <span>точность ходов</span>
        </div>
        {GRADES.map((grade) => (
          <div key={grade}>
            <GradeTag grade={grade} />
            <b className="num">{count(grade)}</b>
          </div>
        ))}
      </section>
      <Walk
        steps={steps}
        table={(seq) => (m.game === 'nardy' ? <NardyAt m={m} seq={seq} /> : <DominoAt m={m} seq={seq} />)}
      />
    </>
  )
}

/** С чего открыть: ход, на котором потеряно больше всего. */
const worst = (steps: Step[]) => {
  const lost = steps.map((s) => s.bestChance - s.chance)
  return Math.max(0, lost.indexOf(Math.max(...lost)))
}

function Walk({ steps, table }: { steps: Step[]; table: (seq: number) => ReactNode }) {
  const [at, setAt] = useState(() => worst(steps))
  const last = steps.length - 1
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
      if (!by) return
      e.preventDefault()
      setAt((now) => Math.min(last, Math.max(0, now + by)))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [last])
  const step = steps[at]
  if (!step) return null
  const { grade, played, best, why, chance, bestChance } = step
  // Одна подсказка для хода лучше, другая для хода без выбора.
  const note =
    grade === null ? 'Другого хода не было.' : grade === 'best' ? 'Сильнее хода программа не нашла.' : why
  return (
    <div className="alay">
      <div className="col" style={{ gap: 14 }}>
        {table(step.seq)}
        <div className="ast">
          <button
            type="button"
            className="b sec"
            aria-label="Предыдущий ход"
            aria-disabled={at === 0}
            onClick={() => setAt(Math.max(0, at - 1))}
          >
            <Icon name="back" size={22} />
          </button>
          <span className="num">
            Ваш ход {at + 1} из {steps.length}
          </span>
          <button
            type="button"
            className="b sec"
            aria-label="Следующий ход"
            aria-disabled={at === last}
            onClick={() => setAt(Math.min(last, at + 1))}
          >
            <span className="flip">
              <Icon name="back" size={22} />
            </span>
          </button>
        </div>
      </div>
      <div className="col" style={{ gap: 16 }}>
        <section className="amv" aria-live="polite">
          <div className="row sp">
            <h2>Ход {at + 1}</h2>
            <GradeTag grade={grade} />
          </div>
          <div className="acmp">
            <span>
              Вы сыграли<b>{played}</b>
            </span>
            {grade && grade !== 'best' && (
              <span>
                Сильнее<b>{best}</b>
              </span>
            )}
          </div>
          {step.pictures}
          {note && <p>{note}</p>}
          {grade && (
            <p className="num">
              <b>Шанс победы: {chance}%</b>
              {bestChance > chance && `, с лучшим ходом ${bestChance}%`}.
            </p>
          )}
        </section>
        <ol className="aml">
          {steps.map((s, i) => (
            <li key={s.seq} className={i === at ? 'on' : ''} aria-current={i === at || undefined}>
              <button type="button" onClick={() => setAt(i)}>
                <span className="num mute">{i + 1}</span>
                <b>{s.title}</b>
                <GradeTag grade={s.grade} />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

const useFelt = () => feltOf(useQuery(queries.me).data?.equipped.background)

/** Стол сразу после хода. Кости соперника не показываем: во время партии игрок их не видел. */
function DominoAt({ m, seq }: { m: DominoDetail; seq: number }) {
  const skinOf = tileSkins(m.moves, m.you, useLooks(m.looks, m.you))
  const felt = useFelt()
  const laid = new Set(m.moves.slice(0, seq + 1).flatMap((e) => (e.type === 'played' ? [e.tile] : [])))
  const chain = toChain(
    m.chain.filter((p) => laid.has(p.tile)),
    m.opening,
  )
  const move = m.moves[seq]
  return (
    <div className="tbl" data-felt={felt} style={{ height: 360, flex: 'none' }}>
      <div className="ch">
        {chain && (
          <TableChain chain={chain} skinOf={skinOf} last={move?.type === 'played' ? move.tile : null} />
        )}
      </div>
    </div>
  )
}

/** Доска сразу после хода: пункты, на которые встали шашки, подсвечены. */
function NardyAt({ m, seq }: { m: NardyDetail; seq: number }) {
  const skins = boardSkins(useLooks(m.looks, m.you))
  const felt = useFelt()
  const points = [startPoints(), startPoints()] as const
  const off: [number, number] = [0, 0]
  for (const e of m.moves.slice(0, seq + 1)) {
    if (e.type !== 'moved') continue
    const own = points[e.seat]
    for (const { from, die } of e.moves) {
      own[from] = (own[from] ?? 0) - 1
      if (from + die < own.length) own[from + die] = (own[from + die] ?? 0) + 1
      else off[e.seat]++
    }
  }
  const rival = m.you === 0 ? 1 : 0
  const move = m.moves[seq]
  const dice = diceAt(m, seq)
  return (
    <div className="nb big" data-felt={felt}>
      <div className="ch">
        <Board
          pos={positionOf(points[m.you], points[rival])}
          off={[off[m.you], off[rival]]}
          dice={dice && { values: dice, used: [], rival: false }}
          last={move?.type === 'moved' ? onScreen(move.moves, true).flatMap(({ to }) => to || []) : []}
          skins={skins}
          label={`Доска после ${seq + 1}-го события партии, ваши шашки белые`}
        />
      </div>
    </div>
  )
}

const diceAt = (m: NardyDetail, seq: number) =>
  m.moves
    .slice(0, seq)
    .reduce<[number, number] | null>((dice, e) => (e.type === 'rolled' ? e.dice : dice), null)

// ---- слова

const SIDE = { left: 'слева', right: 'справа' }

function dominoStep({ played, best, why, ...r }: MoveReview<DominoPlay>): Step {
  const same = played.tile === best.tile
  // Одна и та же кость с разных концов: без стороны ходы выглядели бы одинаково.
  const name = ({ tile, end }: DominoPlay) =>
    same && played.end !== best.end ? `${tileName(tile)} ${SIDE[end]}` : tileName(tile)
  const tile = (p: DominoPlay) => {
    const [a, b] = tilePair(p.tile)
    return <Tile a={a} b={b} width={40} />
  }
  return {
    ...r,
    title: tileName(played.tile),
    played: name(played),
    best: name(best),
    pictures: !same && (
      <div className="row" style={{ gap: 18, justifyContent: 'center' }} aria-hidden="true">
        {tile(played)}
        <Icon name="swap" size={24} />
        {tile(best)}
      </div>
    ),
    why: reasonText(why, name(played), name(best)),
  }
}

function nardyStep(m: NardyDetail, { played, best, why, ...r }: MoveReview<NardyStep[]>): Step {
  const dice = diceAt(m, r.seq)
  return {
    ...r,
    title: `${dice ? `${dice.join('–')}: ` : ''}${stepsText(played)}`,
    played: stepsText(played),
    best: stepsText(best),
    pictures: null,
    why: reasonText(why, '', ''),
  }
}

/** «24 на 18, 24 на 19»: подряд идущие ходы одной шашки складываем в один. */
function stepsText(steps: NardyStep[]) {
  const runs: { from: number; to: number }[] = []
  for (const { from, to } of onScreen(steps, true)) {
    const run = runs.find((r) => r.to === from)
    if (run) run.to = to
    else runs.push({ from, to })
  }
  return runs.map(({ from, to }) => (to ? `${from} на ${to}` : `${from} снята`)).join(', ')
}

/** Чем сильнейший ход лучше: одна главная причина с числами. */
function reasonText(why: MoveReview<never>['why'], played: string, best: string): string | null {
  if (!why) return null
  const [mine, top] = [why.played, why.best]
  switch (why.reason) {
    case 'stuck':
      return best
        ? `После ${best} сопернику чаще нечем ответить: в ${top}% случаев. После ${played} только в ${mine}%.`
        : `Сильнейший ход чаще оставлял соперника без хода: при ${top}% бросков, а ваш при ${mine}%.`
    case 'follow':
      return `После ${best} к концам подошло бы ваших костей: ${top}. После ${played} подходит ${mine}.`
    case 'weight':
      return `${best} сбрасывает больше очков с руки: ${top} против ${mine}.`
    case 'off':
      return `Сильнейший ход снимал больше шашек. Снято стало бы ${top}, а у вас ${mine}.`
    case 'head':
      return `На голове осталось шашек: ${mine}. После сильнейшего хода осталось бы ${top}.`
    case 'wall':
      return `Сильнейший ход строил стенку из ${top} пунктов подряд на пути соперника. После вашего хода в ней ${mine}.`
  }
}
