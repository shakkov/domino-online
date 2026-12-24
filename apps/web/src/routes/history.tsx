import type { MatchDetail as Detail, MatchMove } from '@domino/contracts'
import { type DealCheck, verifyDeal } from '@domino/fair'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { NamedTile, Remains } from '../features/match/Hands.tsx'
import { resultLabel } from '../features/match/texts.ts'
import { failureOf, queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { lowerFirst, money, plural, signed, when } from '../lib/format.ts'
import { savedFair } from '../lib/session.ts'
import { TableChain, tileName, toChain } from '../ui/domino.tsx'
import { Icon } from '../ui/icons.tsx'
import { Shell } from '../ui/Shell.tsx'
import { Alert, BackLink, CoinIcon, CopyButton, LoadError, Skeleton } from '../ui/ui.tsx'
import { NotFound } from './errors.tsx'

const detailRoute = getRouteApi('/app/profile/history/$id')

const rivalOf = (m: Detail) => (m.you === 0 ? 1 : 0)
const lead = (m: Detail) => `Соперник ${m.opponent.nickname} · ${lowerFirst(when(m.finishedAt))}`

export function MatchDetail() {
  const { id } = detailRoute.useParams()
  const query = useQuery(queries.match(id))
  const m = query.data
  if (query.isError && failureOf(query.error).code === 'MATCH_NOT_FOUND') return <NotFound />
  const chain = m && toChain(m.chain, m.opening)
  return (
    <Shell section="profile">
      <main className="main">
        <div className="col" style={{ gap: 8 }}>
          <BackLink to="/profile/history">Все партии</BackLink>
          {m && (
            <>
              <div className="row sp wrap">
                <h1>{resultLabel(m.outcome, m.reason)}</h1>
                {m.mode !== 'bot' && (
                  <span
                    className={`tag ${m.outcome === 'win' ? 's' : 'n'}`}
                    style={{ height: 40, fontSize: 18 }}
                  >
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
              </p>
            </>
          )}
        </div>
        {m ? (
          <>
            <div className="tbl" style={{ height: 380, flex: 'none' }}>
              {chain ? (
                <div className="ch">
                  <TableChain chain={chain} />
                </div>
              ) : (
                <p style={{ margin: 'auto', color: '#fff' }}>До первого хода дело не дошло</p>
              )}
            </div>
            <div className="two">
              <section className="col">
                <h2>Ходы</h2>
                <ol className="col" style={{ gap: 10 }}>
                  {m.moves.map((move, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: порядок ходов не меняется
                    <li key={i} className="row">
                      <span className="mute num" style={{ width: 24 }}>
                        {i + 1}
                      </span>
                      <span>{moveText(move, move.seat === m.you ? 'Вы' : m.opponent.nickname)}</span>
                    </li>
                  ))}
                </ol>
              </section>
              <section className="panel">
                <h2>Остались на руках</h2>
                <Remains name={m.players[m.you].nickname} tiles={m.hands[m.you]} pips={m.pips[m.you]} />
                <Remains name={m.opponent.nickname} tiles={m.hands[rivalOf(m)]} pips={m.pips[rivalOf(m)]} />
                <Link
                  className="b sec full"
                  style={{ marginTop: 12, background: '#fff' }}
                  to="/profile/history/$id/fair"
                  params={{ id }}
                >
                  <Icon name="shield" size={20} />
                  Проверить раздачу
                </Link>
              </section>
            </div>
          </>
        ) : query.isError ? (
          <LoadError text={textOf(query.error)} onRetry={() => query.refetch()} />
        ) : (
          <Skeleton height={380} radius={28} />
        )}
      </main>
    </Shell>
  )
}

function moveText(move: MatchMove, who: string) {
  if (move.type === 'played') return `${who}: ${tileName(move.tile)}`
  if (move.type === 'passed') return `${who}: нечем ходить, базар пуст`
  return `${who}: из базара ${move.tiles.map(tileName).join(', ')}`
}

const fairRoute = getRouteApi('/app/profile/history/$id/fair')
const SHORTEST = 400

/** Проверка раздачи. Всё считает браузер, сервер только отдаёт открытые данные партии. */
export function FairCheck() {
  const { id } = fairRoute.useParams()
  const match = useQuery(queries.match(id))
  const m = match.data
  const deal = m?.deal
  const check = useQuery({
    queryKey: ['fair', id],
    enabled: !!deal,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    queryFn: async () => {
      if (!m || !deal) throw new Error('Нет данных партии')
      const work = verifyDeal({
        matchId: id,
        proof: deal,
        you: m.you,
        saved: savedFair.get(id),
        moves: m.moves,
        finalHands: m.hands,
      })
      const [result] = await Promise.all([work, new Promise((r) => setTimeout(r, SHORTEST))])
      return result
    },
  })
  if (match.isError && failureOf(match.error).code === 'MATCH_NOT_FOUND') return <NotFound />

  const page = (title: string, children: ReactNode) => (
    <Shell section="profile">
      <main className="main" style={{ maxWidth: 920 }}>
        <div className="col" style={{ gap: 8 }}>
          <Link to="/profile/history/$id" params={{ id }} className="row" style={{ gap: 6, minHeight: 44 }}>
            <Icon name="back" size={20} />
            Разбор партии
          </Link>
          <h1>{title}</h1>
          {m && <p className="mute">{lead(m)}</p>}
        </div>
        {children}
      </main>
    </Shell>
  )
  if (match.isError) {
    return page('Проверка раздачи', <LoadError text={textOf(match.error)} onRetry={() => match.refetch()} />)
  }
  if (m && !deal) {
    return page(
      'Проверка раздачи',
      <Alert kind="info">Партия закончилась до раздачи, проверять нечего.</Alert>,
    )
  }
  // Данные не разобрать, например секрет не в том виде: это тоже несовпадение.
  if (m && deal && check.isError)
    return page('Проверка не сошлась', <Report m={m} deal={deal} check={null} />)
  if (m && deal && check.data) {
    const { ok, full } = check.data
    return page(
      !ok ? 'Проверка не сошлась' : full ? 'Раздача честная' : 'Данные сервера сходятся',
      <Report m={m} deal={deal} check={check.data} />,
    )
  }
  return page(
    'Проверяем раздачу',
    <>
      <div className="al info" role="status">
        <span className="spin" />
        <span>Считаем отпечаток в вашем браузере.</span>
      </div>
      <Skeleton height={150} radius={28} />
      <Skeleton height={320} radius={28} />
    </>,
  )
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

type ReportProps = { m: Detail; deal: NonNullable<Detail['deal']>; check: DealCheck | null }

function Report({ m, deal, check }: ReportProps) {
  const ok = check?.ok ?? false
  const full = check?.full ?? true
  const saved = savedFair.get(m.id)
  const before = saved?.hash ?? deal.hash
  const rival = rivalOf(m)
  const own = deal.tiles.slice(m.you * 7, m.you * 7 + 7)
  const theirs = deal.tiles.slice(rival * 7, rival * 7 + 7)
  const boneyard = deal.tiles.slice(14)
  const count = (n: number) => `${n} ${plural(n, 'кость', 'кости', 'костей')}`
  const hash = (value: string) => <code className="hash">{value}</code>
  const late = (
    <p className="mute sm">
      Не пришло вовремя, вместо него взято пустое. Менять раздачу по ходу партии всё равно было нельзя.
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
    `Порядок костей: ${deal.tiles.join(' ')}`,
  ].join('\n')

  return (
    <>
      {!ok ? (
        <Alert>
          {check && !check.hashOk
            ? 'Отпечаток до игры и отпечаток секрета отличаются'
            : check?.ownSeedOk === false
              ? 'В раздачу попало не то число, которое отправил ваш браузер'
              : 'Порядок костей не сходится с секретом и числами игроков'}
          : раздачу могли изменить. Скопируйте данные, чтобы сохранить доказательство.
        </Alert>
      ) : full ? (
        <Alert kind="info" icon="check">
          Ваш браузер заново посчитал отпечаток и порядок костей. Всё совпало с тем, что было до первого хода.
        </Alert>
      ) : (
        <Alert kind="warn">
          Вы играли с другого устройства, отпечаток до игры сохранён там. Здесь мы сверили только данные
          сервера. Для полной проверки откройте партию на том устройстве.
        </Alert>
      )}
      <section className="panel wh col">
        <Value title={saved ? 'Отпечаток до игры' : 'Отпечаток от сервера'}>{hash(before)}</Value>
        <Value title="Отпечаток секрета сейчас">{hash(check?.computedHash ?? 'не удалось посчитать')}</Value>
        <span className={`tag ${check?.hashOk ? 'w' : ''}`} style={{ alignSelf: 'flex-start' }}>
          <Icon name={check?.hashOk ? 'check' : 'x'} size={16} />
          {check?.hashOk ? 'Совпадают' : 'Не совпадают'}
        </span>
      </section>
      {ok && (
        <section className="col" style={{ gap: 24 }}>
          <h2>Как легли кости</h2>
          <Deck title={`${m.players[m.you].nickname}, ${count(own.length)}`} tiles={own} />
          <Deck title={`${m.opponent.nickname}, ${count(theirs.length)}`} tiles={theirs} />
          <Deck title={`Базар, ${count(boneyard.length)} по порядку`} tiles={boneyard} />
        </section>
      )}
      <section className="panel col">
        <h2>Данные для своей проверки</h2>
        <Value title="Секрет сервера">{hash(deal.secret)}</Value>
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
    </>
  )
}
