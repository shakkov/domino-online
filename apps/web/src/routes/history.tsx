import type {
  DominoDetail,
  DominoMove,
  Game,
  MatchDetail,
  MatchSummary,
  NardyDetail,
  Page,
} from '@domino/contracts'
import { type DealCheck, verifyDeal, verifyNardy } from '@domino/fair'
import { type InfiniteData, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { NamedTile, Remains } from '../features/match/domino/Hands.tsx'
import { boardSkins, tileSkins, useLooks } from '../features/match/looks.ts'
import { nardyLines } from '../features/match/nardy/lines.ts'
import { GAME_FULL, resultLabel } from '../features/match/texts.ts'
import { useAnalysis } from '../features/plus/plus.ts'
import { failureOf, queries, queryClient } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { lowerFirst, money, plural, signed, when } from '../lib/format.ts'
import { DOMINO, MATCH_ROW, NARDY } from '../lib/samples.ts'
import { matchSeen, nardySeen, savedFair } from '../lib/session.ts'
import { useSettings } from '../lib/settings.ts'
import { TableChain, tileName, toChain } from '../ui/domino.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { feltOf } from '../ui/items.tsx'
import { Board, BorneOff, positionOf, RollItem } from '../ui/nardy.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Alert, BackLink, Button, CoinIcon, CopyButton, LoadError, Nick, PlusMark } from '../ui/ui.tsx'
import { NotFound } from './errors.tsx'

const detailRoute = getRouteApi('/app/profile/history/$id')

const rivalOf = (m: MatchDetail) => (m.you === 0 ? 1 : 0)
const lead = (m: MatchDetail) =>
  `${GAME_FULL[m.game]} · соперник ${m.opponent.nickname} · ${lowerFirst(when(m.finishedAt))}`

export function MatchReview() {
  const { id } = detailRoute.useParams()
  const query = useQuery(queries.match(id))
  const m = query.data
  const sample = sampleOf(id)
  if (query.isError && failureOf(query.error).code === 'MATCH_NOT_FOUND') return <NotFound />
  return (
    <Shell section="profile">
      <main className="main">
        <div className="col" style={{ gap: 8 }}>
          <BackLink to="/profile/history">Все партии</BackLink>
          {m ? (
            <Title m={m} />
          ) : (
            !query.isError && (
              <Ghost>
                <Title m={sample} />
              </Ghost>
            )
          )}
        </div>
        {m ? (
          <Review m={m} />
        ) : query.isError ? (
          <LoadError text={textOf(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <Ghost>
            <Review m={sample} />
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

const Title = ({ m }: { m: MatchDetail }) => (
  <>
    <div className="row sp wrap">
      <h1>{resultLabel(m)}</h1>
      {m.mode !== 'bot' && (
        <span className={`tag ${m.outcome === 'win' ? 's' : 'n'}`} style={{ height: 40, fontSize: 18 }}>
          <CoinIcon size={22} />
          {signed(m.delta)}
        </span>
      )}
    </div>
    <p className="mute">
      {lead(m)} · {m.stake ? `ставка ${money(m.stake)}` : 'без ставки'}
      {m.ratingBefore !== null &&
        m.ratingAfter !== null &&
        ` · рейтинг ${money(m.ratingBefore)} → ${money(m.ratingAfter)}`}
      {m.unratedReason && ' · рейтинг не изменился: это уже четвёртая партия с этим соперником за день'}
    </p>
  </>
)

const Review = ({ m }: { m: MatchDetail }) => (
  <>
    {m.game === 'nardy' ? <NardyReview m={m} /> : <DominoReview m={m} />}
    <ToAnalysis id={m.id} />
  </>
)

/** Образец той же игры и с той же подписью: партию обычно уже видели, целиком или строкой в списке. */
function sampleOf(id: string): MatchDetail {
  const lists = queryClient.getQueriesData<InfiniteData<Page<MatchSummary>>>({ queryKey: ['matches'] })
  const row = lists.flatMap(([, d]) => d?.pages.flatMap((p) => p.items) ?? []).find((m) => m.id === id)
  // По прямой ссылке список пуст: берём игру прошлой открытой партии, а если её не было, выбранную.
  const last = nardySeen.get()
  const seen = matchSeen.get(id)
  // Рейтинг меняют только партии на ставку, в списке его нет.
  const unrated = row && row.mode !== 'ranked' && { ratingBefore: null, ratingAfter: null }
  const known = { ...row, ...unrated, ...seen, id: MATCH_ROW.id }
  const game = known.game ?? (last === null ? useSettings.getState().game : last ? 'nardy' : 'domino')
  return game === 'nardy'
    ? { ...NARDY, ...known, game, moves: NARDY.moves.slice(0, seen?.moves) }
    : { ...DOMINO, ...known, game, moves: DOMINO.moves.slice(0, seen?.moves) }
}

/** Вход в разбор партии: заказать, посмотреть, как идёт, или открыть готовый. */
function ToAnalysis({ id }: { id: string }) {
  const plus = useQuery(queries.me).data?.plus.active
  // У образца партии нет: спрашивать о нём сервер незачем.
  const { data: state, isPending } = useQuery({
    ...queries.analysis(id),
    enabled: plus === true && id !== MATCH_ROW.id,
  })
  const order = useAnalysis(id)
  if (plus && !state) {
    if (!isPending) return null
    return (
      <Ghost>
        <AnalysisCard text={ABOUT_ANALYSIS} action={<span className="b">Разобрать</span>} />
      </Ghost>
    )
  }
  const locked = !plus || !state || state.status === 'locked'
  const status = state?.status
  return (
    <AnalysisCard
      text={
        locked
          ? `${ABOUT_ANALYSIS} Входит в «Дубль+».`
          : `Где был ход сильнее.${status === 'ready' ? '' : ` Сегодня осталось ${state.quota.left} из ${state.quota.limit}.`}`
      }
      action={
        locked ? (
          <Link className="b" to="/profile/history/$id/analysis" params={{ id }}>
            Подробнее
          </Link>
        ) : status === 'ready' || status === 'running' ? (
          <Link className="b" to="/profile/history/$id/analysis" params={{ id }}>
            {status === 'ready' ? 'Открыть разбор' : 'Разбираем'}
          </Link>
        ) : (
          <Button busy={order.isPending} busyLabel="Начинаем" onClick={() => order.mutate()}>
            Разобрать
          </Button>
        )
      }
    />
  )
}

const ABOUT_ANALYSIS = 'Где вы выбрали лучший ход, а где был ход сильнее.'
const AnalysisCard = ({ text, action }: { text: string; action: ReactNode }) => (
  <section className="panel row sp wrap">
    <span style={{ flex: '1 1 260px' }}>
      <b className="row" style={{ gap: 8 }}>
        <PlusMark size={22} plain />
        Разбор партии
      </b>
      <span className="mute">{text}</span>
    </span>
    {action}
  </section>
)

const ToFair = ({ id, children }: { id: string; children: ReactNode }) => (
  <Link
    className="b sec full"
    style={{ marginTop: 12, background: '#fff' }}
    to="/profile/history/$id/fair"
    params={{ id }}
  >
    <Icon name="shield" size={20} />
    {children}
  </Link>
)

/** Сколько ходов показываем сразу. */
const FIRST_LINES = 12
const AllMoves = ({ count, onClick }: { count: number; onClick: () => void }) =>
  count > FIRST_LINES && (
    <button type="button" className="b sec" style={{ alignSelf: 'flex-start' }} onClick={onClick}>
      Показать все ходы: {count}
    </button>
  )

function DominoReview({ m }: { m: DominoDetail }) {
  const [all, setAll] = useState(false)
  const chain = toChain(m.chain, m.opening)
  const skinOf = tileSkins(m.moves, m.you, useLooks(m.looks, m.you))
  return (
    <>
      <div className="tbl" data-felt={useFelt()} style={{ height: 380, flex: 'none' }}>
        {chain ? (
          <div className="ch">
            <TableChain chain={chain} skinOf={skinOf} />
          </div>
        ) : (
          <p style={{ margin: 'auto', color: '#fff' }}>До первого хода дело не дошло</p>
        )}
      </div>
      <div className="two">
        <section className="col">
          <h2>Ходы</h2>
          <ol className="col" style={{ gap: 10 }}>
            {(all ? m.moves : m.moves.slice(0, FIRST_LINES)).map((move, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: порядок ходов не меняется
              <li key={i} className="row">
                <span className="mute num" style={{ width: 24 }}>
                  {i + 1}
                </span>
                <span>{moveText(move, move.seat === m.you ? 'Вы' : m.opponent.nickname)}</span>
              </li>
            ))}
          </ol>
          {!all && <AllMoves count={m.moves.length} onClick={() => setAll(true)} />}
        </section>
        <section className="panel">
          <h2>Остались на руках</h2>
          <Remains name={m.players[m.you].nickname} tiles={m.hands[m.you]} pips={m.pips[m.you]} />
          <Remains name={<Nick of={m.opponent} />} tiles={m.hands[rivalOf(m)]} pips={m.pips[rivalOf(m)]} />
          <ToFair id={m.id}>Проверить раздачу</ToFair>
        </section>
      </div>
    </>
  )
}

/** Партию показываем на фоне, который выбран сейчас. */
const useFelt = () => feltOf(useQuery(queries.me).data?.equipped.background)

const boardLabel = 'Доска в конце партии'

function NardyReview({ m }: { m: NardyDetail }) {
  const [all, setAll] = useState(false)
  const lines = nardyLines(m.moves, m.you, m.opponent.nickname)
  const rival = rivalOf(m)
  const skins = boardSkins(useLooks(m.looks, m.you))
  const pos = positionOf(m.points[m.you], m.points[rival])
  return (
    <>
      <div className="nb big" data-felt={useFelt()}>
        <div className="ch">
          <Board pos={pos} off={[m.off[m.you], m.off[rival]]} skins={skins} label={boardLabel} />
        </div>
      </div>
      <div className="two">
        <section className="col">
          <h2>Ходы</h2>
          <ol className="col" style={{ gap: 10 }}>
            {(all ? lines : lines.slice(0, FIRST_LINES)).map((text, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: порядок ходов не меняется
              <li key={i} className="row" style={{ alignItems: 'flex-start' }}>
                <span className="mute num" style={{ width: 28, flex: 'none' }}>
                  {i + 1}
                </span>
                <span>{text}</span>
              </li>
            ))}
          </ol>
          {!all && <AllMoves count={lines.length} onClick={() => setAll(true)} />}
        </section>
        <section className="panel">
          <h2 style={{ marginBottom: 12 }}>Снято с доски</h2>
          <BorneOff name={m.players[m.you].nickname} off={m.off[m.you]} />
          <BorneOff name={<Nick of={m.opponent} />} off={m.off[rival]} rival />
          <ToFair id={m.id}>Проверить броски</ToFair>
        </section>
      </div>
    </>
  )
}

function moveText(move: DominoMove, who: string) {
  if (move.type === 'played') return `${who}: ${tileName(move.tile)}`
  if (move.type === 'passed') return `${who}: нечем ходить, базар пуст`
  return `${who}: из базара ${move.tiles.map(tileName).join(', ')}`
}

const fairRoute = getRouteApi('/app/profile/history/$id/fair')
const SHORTEST = 400
const WORDS: Record<Game, Record<'title' | 'busy' | 'good' | 'empty', string>> = {
  domino: {
    title: 'Проверка раздачи',
    busy: 'Проверяем раздачу',
    good: 'Раздача честная',
    empty: 'Партия закончилась до раздачи, проверять нечего.',
  },
  nardy: {
    title: 'Проверка бросков',
    busy: 'Проверяем броски',
    good: 'Броски честные',
    empty: 'Партия закончилась до первого броска, проверять нечего.',
  },
}

/** Всё считает браузер: сервер только отдаёт открытые данные законченной партии. */
function verify(m: MatchDetail): Promise<DealCheck> {
  const common = { matchId: m.id, you: m.you, saved: savedFair.get(m.id) }
  if (!m.deal) throw new Error('Нет данных партии')
  return m.game === 'nardy'
    ? verifyNardy({ ...common, proof: m.deal, moves: m.moves, final: { points: m.points, off: m.off } })
    : verifyDeal({ ...common, proof: m.deal, moves: m.moves, finalHands: m.hands })
}

export function FairCheck() {
  const { id } = fairRoute.useParams()
  const match = useQuery(queries.match(id))
  const m = match.data
  const deal = m?.deal
  const words = WORDS[m?.game ?? 'domino']
  const check = useQuery({
    queryKey: ['fair', id],
    enabled: !!deal,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    queryFn: async () => {
      if (!m) throw new Error('Нет данных партии')
      const [result] = await Promise.all([verify(m), new Promise((r) => setTimeout(r, SHORTEST))])
      return result
    },
  })
  if (match.isError && failureOf(match.error).code === 'MATCH_NOT_FOUND') return <NotFound />

  const full = savedFair.get(id) !== null
  const passed = full ? words.good : 'Данные сервера сходятся'
  const page = (title: string, children: ReactNode, next = title) => (
    <Shell section="profile">
      <main className="main" style={{ maxWidth: 920 }}>
        <div className="col" style={{ gap: 8 }}>
          <Link to="/profile/history/$id" params={{ id }} className="row" style={{ gap: 6, minHeight: 44 }}>
            <Icon name="back" size={20} />
            {m ? `Партия с ${m.mode === 'bot' ? 'ботом' : m.opponent.nickname}` : 'К партии'}
          </Link>
          <h1 className="stk" data-next={next}>
            <span>{title}</span>
          </h1>
          {!match.isError && (
            <Ghost when={!m}>
              <p className="mute">{lead(m ?? sampleOf(id))}</p>
            </Ghost>
          )}
        </div>
        {children}
      </main>
    </Shell>
  )
  if (match.isError) {
    return page(words.title, <LoadError text={textOf(match.error)} onRetry={() => match.refetch()} />)
  }
  if (m && !deal) {
    return page(words.title, <Alert kind="info">{words.empty}</Alert>)
  }
  // Данные не разобрать, например секрет не в том виде: это тоже несовпадение.
  if (m && deal && check.isError) return page('Проверка не сошлась', <Report m={m} check={null} />)
  if (m && deal && check.data) {
    return page(check.data.ok ? passed : 'Проверка не сошлась', <Report m={m} check={check.data} />)
  }
  return page(words.busy, <Report m={m ?? sampleOf(id)} check={{ ...GOOD, full }} waiting />, passed)
}

/** С этим рисуем скелетон отчёта, пока браузер считает. */
const GOOD: DealCheck = {
  ok: true,
  full: true,
  hashOk: true,
  ownSeedOk: null,
  orderOk: true,
  movesOk: true,
  computedHash: '0'.repeat(64),
}

function Value({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="f">
      <b className="sm">{title}</b>
      {children}
    </div>
  )
}

function Deck({ title, tiles }: { title: string; tiles: string[] }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      <b>{title}</b>
      <div className="deck">
        {tiles.map((t) => (
          <NamedTile key={t} tile={t} width={46} />
        ))}
      </div>
    </div>
  )
}

/** Как легли кости: руки и базар. */
function Dealt({ m, tiles }: { m: DominoDetail; tiles: string[] }) {
  const rival = rivalOf(m)
  const own = tiles.slice(m.you * 7, m.you * 7 + 7)
  const theirs = tiles.slice(rival * 7, rival * 7 + 7)
  const boneyard = tiles.slice(14)
  const count = (n: number) => `${n} ${plural(n, 'кость', 'кости', 'костей')}`
  return (
    <section className="col" style={{ gap: 24 }}>
      <h2>Как легли кости</h2>
      <Deck title={`${m.players[m.you].nickname}, ${count(own.length)}`} tiles={own} />
      <Deck title={`${m.opponent.nickname}, ${count(theirs.length)}`} tiles={theirs} />
      <Deck title={`Базар, ${count(boneyard.length)} по порядку`} tiles={boneyard} />
    </section>
  )
}

const FIRST_ROLLS = 24

function Rolls({ m, rolls }: { m: NardyDetail; rolls: NonNullable<NardyDetail['deal']>['rolls'] }) {
  const [all, setAll] = useState(false)
  const rival = rivalOf(m)
  const name = m.opponent.nickname
  const draws = rolls.filter((r) => r.seat === null).length
  return (
    <section className="col" style={{ gap: 16 }}>
      <h2>Все броски по порядку</h2>
      <p className="mute">
        Белые кубики ваши, красные {name}.{' '}
        {draws > 1 ? `Броски с 0 по ${draws - 1} решали` : 'Бросок 0 решал'}, кто начинает.
      </p>
      <ol className="rolls">
        {(all ? rolls : rolls.slice(0, FIRST_ROLLS)).map(({ n, seat, dice }) => {
          if (seat !== null) {
            const theirs = seat !== m.you
            const label = `${theirs ? name : 'Вы'}: ${dice[0]} и ${dice[1]}`
            return <RollItem key={n} n={n} dice={dice} rival={[theirs, theirs]} label={label} />
          }
          const [own, other] = [dice[m.you], dice[rival]]
          const label = `Розыгрыш хода: вы ${own}, ${name} ${other}`
          return <RollItem key={n} n={n} dice={[own, other]} rival={[false, true]} label={label} />
        })}
      </ol>
      {!all && rolls.length > FIRST_ROLLS && (
        <button
          type="button"
          className="b sec"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => setAll(true)}
        >
          Показать все броски: {rolls.length}
        </button>
      )}
    </section>
  )
}

/** Что именно не сошлось. */
function failureText(m: MatchDetail, check: DealCheck | null) {
  const nardy = m.game === 'nardy'
  if (check && !check.hashOk) return 'Отпечаток до игры и отпечаток секрета отличаются'
  if (check?.ownSeedOk === false)
    return `В ${nardy ? 'броски' : 'раздачу'} попало не то число, которое отправил ваш браузер`
  if (!nardy) return 'Порядок костей не сходится с секретом и числами игроков'
  if (check?.orderOk && !check.movesOk) return 'Ходы партии не сходятся с бросками'
  return 'Броски не сходятся с секретом и числами игроков'
}

type ReportProps = { m: MatchDetail; check: DealCheck | null; waiting?: boolean }

function Report({ m, check, waiting = false }: ReportProps) {
  const { deal } = m
  if (!deal) return null
  const nardy = m.game === 'nardy'
  const ok = check?.ok ?? false
  const full = check?.full ?? true
  const saved = savedFair.get(m.id)
  const before = saved?.hash ?? deal.hash
  const rival = rivalOf(m)
  const hash = (value: string) => <code className="hash">{value}</code>
  const late = (
    <p className="mute sm">
      Не пришло вовремя, вместо него взято пустое. Менять {nardy ? 'броски' : 'раздачу'} по ходу партии всё
      равно было нельзя.
    </p>
  )
  const all = [
    `Партия: ${m.id}`,
    `Отпечаток до игры: ${before}`,
    `Отпечаток от сервера после игры: ${deal.hash}`,
    `Секрет сервера: ${deal.secret}`,
    `Число игрока 1: ${deal.seeds[0] || 'пустое'}`,
    `Число игрока 2: ${deal.seeds[1] || 'пустое'}`,
    `Ваше место: ${m.you + 1}`,
    `Сохранённое ваше число: ${saved?.seed ?? 'нет'}`,
    'rolls' in deal
      ? `Броски: ${deal.rolls.map((r) => `${r.n}: ${r.dice.join('-')}`).join(', ')}`
      : `Порядок костей: ${deal.tiles.join(' ')}`,
  ].join('\n')
  const verdict = !ok ? (
    <Alert>
      {failureText(m, check)}: {nardy ? 'броски' : 'раздачу'} могли изменить. Скопируйте данные, чтобы
      сохранить доказательство.
    </Alert>
  ) : full ? (
    <Alert kind="info" icon="check">
      {'rolls' in deal
        ? `Ваш браузер заново посчитал отпечаток и все броски, их ${deal.rolls.length}. Всё совпало с тем, что было в партии.`
        : 'Ваш браузер заново посчитал отпечаток и порядок костей. Всё совпало с тем, что было до первого хода.'}
    </Alert>
  ) : (
    <Alert kind="warn">
      Вы играли с другого устройства, отпечаток до игры сохранён там. Здесь мы сверили только данные сервера.
      Для полной проверки откройте партию на том устройстве.
    </Alert>
  )

  return (
    <>
      {waiting ? (
        // Итог занимает больше строк, чем ожидание: место под него держим сразу.
        <div className="stk">
          <div className="al info" role="status">
            <span className="spin dk" />
            <span>Считаем отпечаток в вашем браузере.</span>
          </div>
          <div className="nx">{verdict}</div>
        </div>
      ) : (
        verdict
      )}
      <Ghost when={waiting}>
        <section className="panel wh col">
          <Value title={saved ? 'Отпечаток до игры' : 'Отпечаток от сервера'}>{hash(before)}</Value>
          <Value title="Отпечаток секрета сейчас">
            {hash(check?.computedHash ?? 'не удалось посчитать')}
          </Value>
          <span className={`tag ${check?.hashOk ? 'w' : ''}`} style={{ alignSelf: 'flex-start' }}>
            <Icon name={check?.hashOk ? 'check' : 'x'} size={16} />
            {check?.hashOk ? 'Совпадают' : 'Не совпадают'}
          </span>
        </section>
        {ok && m.game === 'domino' && m.deal && <Dealt m={m} tiles={m.deal.tiles} />}
        {ok && m.game === 'nardy' && m.deal && <Rolls m={m} rolls={m.deal.rolls} />}
        <section className="panel col">
          <h2>Данные для своей проверки</h2>
          <Value title="Секрет сервера">{hash(deal.secret)}</Value>
          {nardy && <Value title="Номер партии">{hash(m.id)}</Value>}
          <Value title="Ваше число">{deal.seeds[m.you] ? hash(deal.seeds[m.you]) : late}</Value>
          <Value title="Число соперника">
            {deal.seeds[rival] ? (
              hash(deal.seeds[rival])
            ) : m.mode === 'bot' ? (
              <p className="mute sm">У бота числа нет.</p>
            ) : (
              late
            )}
          </Value>
          <span style={{ alignSelf: 'flex-start' }}>
            <CopyButton className="b sec white" text={all}>
              Скопировать всё
            </CopyButton>
          </span>
        </section>
      </Ghost>
    </>
  )
}
