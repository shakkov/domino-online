import type { MatchFound, PlayerView } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { clock, money } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { useSettings } from '../../lib/settings.ts'
import { type End, Pile, TableChain, Tile, tileName, tilePair, toChain } from '../../ui/domino.tsx'
import { Icon } from '../../ui/icons.tsx'
import { Avatar, BotAvatar, Coin, CoinIcon, CopyButton, Dialog, DialogHead, Logo } from '../../ui/ui.tsx'
import { Chat } from './Chat.tsx'
import { useTableMotion } from './motion.ts'
import { ResultDialog } from './ResultDialog.tsx'
import { send } from './socket.ts'
import { live, useLive } from './store.ts'

const LOW_MS = 10_000
const RESULT_DELAY = 900
type Panel = null | 'resign' | 'chat' | 'fair'

export function GameScreen({ found }: { found: MatchFound }) {
  const { matchId, opponent, mode, stake, you } = found
  const bot = mode === 'bot'
  const view = useLive((s) => (s.view?.matchId === matchId ? s.view : null))
  const finished = useLive((s) => (s.finished?.matchId === matchId ? s.finished : null))
  const finishedAt = useLive((s) => s.finishedAt)
  const cancelled = useLive((s) => (s.cancelled?.matchId === matchId ? s.cancelled : null))
  const presence = useLive((s) =>
    s.presence?.matchId === matchId && s.presence.seat !== you ? s.presence : null,
  )
  const offlineSince = useLive((s) => s.offlineSince)
  const unread = useLive((s) => s.unread)
  const offset = useLive((s) => s.offset)
  const { sound, hints, chat: chatOn, set: setSettings } = useSettings()
  const over = finished !== null || cancelled !== null
  const local = useNow()
  const now = local + offset

  const [panel, setPanel] = useState<Panel>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [aim, setAim] = useState<End | null>(null)
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useTableMotion(root, view)

  const version = view?.version ?? 0
  // biome-ignore lint/correctness/useExhaustiveDependencies: выбор сбрасывается с каждым новым снимком
  useEffect(() => {
    setSelected(null)
    setAim(null)
    setPending(false)
    setRefused(false)
  }, [version])
  useEffect(() => {
    if (over) setPanel(null)
  }, [over])
  // Чат справа виден только на широком экране, там сообщения сразу прочитаны.
  useEffect(() => {
    if (unread && (panel === 'chat' || matchMedia('(min-width: 1081px)').matches)) live.set({ unread: 0 })
  }, [unread, panel])

  const started = now >= found.startsAt
  const myTurn = !over && view !== null && started && view.turn === you
  const legal = myTurn ? view.legal : []
  const endsFor = (tile: string) =>
    legal.flatMap((c) => (c.type === 'play' && c.tile === tile ? [c.end] : []))
  const canDraw = legal[0]?.type === 'draw' && !pending

  const command = async (run: Promise<unknown>) => {
    setPending(true)
    await run
    setPending(false)
  }
  const play = (tile: string, end: End) => {
    if (!view || pending) return
    setSelected(null)
    void command(send('match:play', { matchId, version: view.version, tile, end }))
  }
  const pick = (tile: string) => {
    const [first, second] = endsFor(tile)
    setRefused(!first)
    if (!first) return setSelected(null)
    if (!second) return play(tile, first)
    setAim(null)
    setSelected(selected === tile ? null : tile)
  }
  const onHandKey = (e: KeyboardEvent<HTMLElement>) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (selected && step) {
      e.preventDefault()
      return setAim(step < 0 ? 'left' : 'right')
    }
    if (selected && aim && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      return play(selected, aim)
    }
    if (e.key === 'Escape') return setSelected(null)
    if (!step) return
    const bones = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const at = bones.indexOf(document.activeElement as HTMLButtonElement)
    bones[(at + step + bones.length) % bones.length]?.focus()
    e.preventDefault()
  }

  const status = describe({
    view,
    found,
    now,
    over,
    blocked: finished?.reason === 'blocked',
    selected,
    refused,
    offlineBy: presence?.returnBy ?? null,
  })
  const chain = view && toChain(view.chain, view.opening)
  const lastPlayed = view?.log.findLast((e) => e.type === 'played')
  const drew = view?.turn === you ? undefined : view?.lastEvents.find((e) => e.type === 'drew')
  const showResult =
    finished &&
    local - finishedAt >= (finished.reason === 'out' || finished.reason === 'blocked' ? RESULT_DELAY : 0)
  const rivalCount = view?.opponentCount ?? 7
  const waiting = !over && presence?.returnBy && !presence.online ? presence.returnBy - now : null

  return (
    <div className="game" ref={root}>
      <header className="gt dark">
        <Logo to="/lobby" />
        <div className="bank">
          {bot ? (
            <span className="tag n">Партия с ботом, без ставки</span>
          ) : (
            <>
              <span className="mute" style={{ color: '#CFD6FF' }}>
                Банк
              </span>
              <Coin size={24}>{money(stake * 2)}</Coin>
            </>
          )}
        </div>
        <div className="row" style={{ gap: 0 }}>
          {!bot && chatOn && (
            <button
              type="button"
              className={`ib monly ${unread ? 'dot' : ''}`}
              aria-label={unread ? `Чат, новых сообщений: ${unread}` : 'Чат'}
              onClick={() => setPanel('chat')}
            >
              <Icon name="chat" />
            </button>
          )}
          <button type="button" className="ib" aria-label="Честная раздача" onClick={() => setPanel('fair')}>
            <Icon name="shield" />
          </button>
          <button
            type="button"
            className={`ib ${sound ? '' : 'off'}`}
            aria-label={sound ? 'Выключить звук' : 'Включить звук'}
            onClick={() => setSettings({ sound: !sound })}
          >
            <Icon name="sound" />
          </button>
          <Link
            className="ib desk"
            to="/rules"
            target="_blank"
            aria-label="Правила, откроются в новой вкладке"
          >
            <Icon name="book" />
          </Link>
          <button
            type="button"
            className="ib"
            aria-label="Сдаться"
            disabled={over}
            onClick={() => setPanel('resign')}
          >
            <Icon name="flag" />
          </button>
        </div>
      </header>

      <main className="gm">
        <div className="bcol">
          <section className="pl" aria-label="Соперник">
            {bot ? <BotAvatar /> : <Avatar id={opponent.avatarId} size={48} />}
            <div>
              <div className="nm">{opponent.nickname}</div>
              <div className="sm num">
                {waiting !== null
                  ? 'Нет связи'
                  : drew && drew.seat !== you && !over
                    ? `Берёт из базара: +${drew.count}`
                    : bot
                      ? 'Тренировка'
                      : money(opponent.rating ?? 0)}
              </div>
            </div>
            <div className="backs" role="img" aria-label={`Костей у соперника: ${rivalCount}`}>
              {Array.from({ length: rivalCount }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: рубашки одинаковые
                <i key={i} />
              ))}
            </div>
            <span className="d num" style={{ fontSize: 20 }} aria-hidden="true">
              {rivalCount}
            </span>
            <TurnClock
              view={view}
              seat={you === 0 ? 1 : 0}
              now={now}
              startsAt={found.startsAt}
              over={over}
              instead={waiting}
            />
          </section>

          <section className="tbl" aria-label="Стол">
            <div className="ch">
              {chain ? (
                <TableChain
                  chain={chain}
                  last={lastPlayed?.type === 'played' ? lastPlayed.tile : null}
                  ghosts={selected ? endsFor(selected) : []}
                  aim={aim}
                  onGhost={(end) => selected && play(selected, end)}
                />
              ) : (
                <svg viewBox="0 0 400 240" role="img" aria-label="Место для первой кости">
                  <rect
                    x="176"
                    y="72"
                    width="48"
                    height="96"
                    rx="9"
                    fill="#fff"
                    fillOpacity=".16"
                    stroke="#FFB81C"
                    strokeWidth="2.500"
                    strokeDasharray="7 5"
                  />
                </svg>
              )}
            </div>
            <button
              type="button"
              className={`baz ${canDraw ? 'on' : ''}`}
              disabled={!canDraw}
              aria-label={`${canDraw ? 'Взять из базара' : 'Базар'}, костей: ${view?.boneyardCount ?? 14}`}
              onClick={() => view && command(send('match:draw', { matchId, version: view.version }))}
            >
              {view?.boneyardCount === 0 ? null : <Pile />}
              <span>{canDraw ? 'Взять из базара' : 'Базар'}</span>
              <b>{view?.boneyardCount === 0 ? 'пусто' : (view?.boneyardCount ?? 14)}</b>
            </button>
          </section>

          <section className="pl" aria-label="Вы">
            <div className="ctl" role="status">
              <p>
                {status.title}
                {status.note && <span>{status.note}</span>}
              </p>
            </div>
            <TurnClock
              view={view}
              seat={you}
              now={now}
              startsAt={found.startsAt}
              over={over}
              instead={null}
            />
          </section>

          {/* biome-ignore lint/a11y/useSemanticElements: это набор кнопок, а не поля формы */}
          <div
            className={`hand ${(view?.hand.length ?? 0) > 8 ? 'many' : ''}`}
            role="group"
            aria-label="Ваши кости"
            onKeyDown={onHandKey}
          >
            {view?.hand.map((tile) => {
              const [a, b] = tilePair(tile)
              const fits = endsFor(tile).length > 0
              const look =
                !myTurn || (!hints && selected !== tile) ? (myTurn ? 'plain' : '') : fits ? 'can' : 'no'
              return (
                <button
                  key={tile}
                  type="button"
                  data-bone={tile}
                  className={`bone ${look} ${selected === tile ? 'sel' : ''}`}
                  disabled={!myTurn || pending || (hints && !fits)}
                  aria-label={`${tileName(tile)}${hints && fits ? ', подходит' : ''}`}
                  aria-pressed={selected === tile ? true : undefined}
                  onClick={() => pick(tile)}
                >
                  <span className="fly">
                    <Tile a={a} b={b} />
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <aside className="side">
          <section>
            <h3>Ход партии</h3>
            <MoveLog view={view} opponent={opponent.nickname} />
          </section>
          <section className="chat">
            {bot ? (
              <>
                <h3>Подсказка</h3>
                <p>Светлые кости подходят к концам цепочки. Нажмите на кость, чтобы выложить её.</p>
              </>
            ) : (
              <>
                <h3>Чат</h3>
                <Chat matchId={matchId} you={you} closed={over} />
              </>
            )}
          </section>
        </aside>
      </main>

      {panel === 'chat' && (
        <Dialog label="Чат" onClose={() => setPanel(null)}>
          <DialogHead title="Чат" onClose={() => setPanel(null)} />
          <Chat matchId={matchId} you={you} light closed={over} />
        </Dialog>
      )}
      {panel === 'fair' && (
        <Dialog label="Честная раздача" onClose={() => setPanel(null)}>
          <DialogHead title="Раздача уже зафиксирована" onClose={() => setPanel(null)} />
          <p>
            Кости перемешаны до первого хода из секрета сервера и{' '}
            {bot ? 'случайного числа вашего браузера' : 'случайных чисел обоих игроков'}. Поменять их по ходу
            партии нельзя.
          </p>
          <div className="f">
            <b className="sm">Отпечаток секрета</b>
            <code className="hash">{found.dealHash}</code>
          </div>
          <p className="mute sm">
            После партии секрет откроется, и вы сможете проверить, что отпечаток тот же.
          </p>
          <CopyButton className="b sec full" text={found.dealHash}>
            Скопировать отпечаток
          </CopyButton>
        </Dialog>
      )}
      {panel === 'resign' && (
        <Dialog label="Сдаться" onClose={() => setPanel(null)}>
          <div className="mid col">
            <h2>Сдаться?</h2>
            <p className="mute">
              {bot ? 'Партия закончится.' : `Банк ${money(stake * 2)} монет заберёт ${opponent.nickname}.`}{' '}
              Вернуться в партию будет нельзя.
            </p>
          </div>
          <div className="acts">
            <button
              type="button"
              className="b out"
              disabled={!started || !view}
              onClick={() => send('match:resign', { matchId })}
            >
              Сдаться
            </button>
            <button type="button" className="b" data-autofocus onClick={() => setPanel(null)}>
              Играть дальше
            </button>
          </div>
        </Dialog>
      )}
      {offlineSince !== null && !over && local - offlineSince > 700 && (
        <Dialog label="Связь пропала">
          <div className="mid col">
            <span style={{ color: 'var(--act)' }}>
              <Icon name="wifi" size={56} />
            </span>
            <h2>Связь пропала</h2>
            <p className="mute">
              {local - offlineSince < 60_000
                ? `Возвращаем вас за стол. Осталось ${clock(offlineSince + 60_000 - local)}, потом засчитаем поражение.`
                : 'Возвращаем вас за стол. Минута на возврат уже прошла, результат узнаем, когда появится связь.'}
            </p>
          </div>
          <button type="button" className="b sec big full" disabled>
            <span className="spin" />
            Подключаемся
          </button>
        </Dialog>
      )}
      {cancelled && <CancelledDialog refund={cancelled.refund} />}
      {finished && showResult && (
        <ResultDialog result={finished} opponent={opponent} ends={view?.ends ?? null} />
      )}
    </div>
  )
}

export function CancelledDialog({ refund }: { refund: number }) {
  return (
    <Dialog label="Партия отменена">
      <div className="mid col">
        <CoinIcon size={72} />
        <h2>Партию пришлось отменить</h2>
        <p className="mute">
          Сбой на нашей стороне.{' '}
          {refund > 0 && `Ставка ${money(refund)} вернулась на счёт, рейтинг не изменился.`}
        </p>
      </div>
      <Link className="b big full" to="/lobby">
        В лобби
      </Link>
    </Dialog>
  )
}

type ClockProps = {
  view: PlayerView | null
  seat: 0 | 1
  now: number
  startsAt: number
  over: boolean
  /** Отсчёт до возврата соперника вместо времени хода. */
  instead: number | null
}

function TurnClock({ view, seat, now, startsAt, over, instead }: ClockProps) {
  const reserve = view?.clock.reserveMs[seat] ?? 120_000
  const active = !over && view?.turn === seat && now >= startsAt
  const left = active ? view.clock.turnEndsAt - now : 30_000
  const spent = Math.max(0, -left)
  const low = (active && left <= LOW_MS) || instead !== null
  return (
    <div className={`tm ${low ? 'low' : active ? 'on' : ''} ${spent > 0 ? 'spend' : ''}`}>
      {clock(instead ?? Math.min(30_000, left))}
      <small>запас {clock(reserve - spent)}</small>
    </div>
  )
}

function MoveLog({ view, opponent }: { view: PlayerView | null; opponent: string }) {
  const items = (view?.log ?? []).map((e, i) => {
    const who = e.seat === view?.you ? 'Вы' : opponent
    const own = e.seat === view?.you
    const text =
      e.type === 'played'
        ? `${who}: ${tileName(e.tile)}`
        : e.type === 'passed'
          ? own
            ? 'Вам нечем ходить'
            : `${who}: нечем ходить`
          : `${who}: из базара +${e.count}`
    return { key: i, text }
  })
  const shown = items.length ? items.slice(-4) : [{ key: -1, text: 'Раздали по 7 костей' }]
  return (
    <ol className="col sm" style={{ gap: 8 }}>
      {shown.map((l) => (
        <li key={l.key}>{l.text}</li>
      ))}
    </ol>
  )
}

type Situation = {
  view: PlayerView | null
  found: MatchFound
  now: number
  over: boolean
  blocked: boolean
  selected: string | null
  refused: boolean
  offlineBy: number | null
}

/** Строка состояния под столом: что происходит и что сделать. */
function describe(s: Situation): { title: string; note?: string } {
  const { view, found, now } = s
  if (s.over) return s.blocked ? { title: 'Рыба', note: 'Ходов больше нет' } : { title: 'Партия окончена' }
  if (!view) return { title: 'Раздаём кости' }
  if (now < found.startsAt) return { title: `Начинаем через ${Math.ceil((found.startsAt - now) / 1000)}` }
  const ends = view.ends
  if (view.turn !== view.you) {
    if (s.offlineBy)
      return { title: `Ждём соперника ${clock(s.offlineBy - now)}`, note: 'Не вернётся, и банк ваш' }
    const title = `Ходит ${found.opponent.nickname}`
    const last = view.lastEvents.at(-1)
    if (!ends) return { title, note: 'Старшая кость у соперника' }
    if (last?.type === 'drew') return { title, note: 'У соперника нет подходящей кости' }
    if (last?.type === 'passed') return { title, note: 'Вам нечем было ходить, базар пуст' }
    return { title, note: `Ваши кости: ${view.hand.length}` }
  }
  const [move] = view.legal
  if (move?.type === 'pass') return { title: 'Ходить нечем, базар пуст', note: 'Ход переходит сопернику' }
  const left = view.clock.turnEndsAt - now
  if (left <= 0) return { title: 'Идёт запас времени', note: 'Когда он закончится, засчитаем поражение' }
  if (s.selected) {
    return {
      title: `Куда поставить ${tileName(s.selected)}?`,
      note: 'Нажмите на подсвеченное место на столе',
    }
  }
  if (left <= LOW_MS) return { title: 'Поторопитесь', note: 'Потом пойдёт запас времени' }
  if (s.refused)
    return { title: 'Эта кость не подходит', note: ends ? `Концы цепочки: ${ends.left} и ${ends.right}` : '' }
  if (!ends && move?.type === 'play') {
    const double = move.tile[0] === move.tile[2]
    return {
      title: 'Вы ходите первым',
      note: double
        ? `У вас старший дубль ${tileName(move.tile)}, начните с него`
        : `У вас старшая кость ${tileName(move.tile)}, начните с неё`,
    }
  }
  if (move?.type === 'draw' && ends) {
    const need = ends.left === ends.right ? ends.left : `${ends.left} или ${ends.right}`
    return {
      title: 'Подходящей кости нет',
      note: `Нажмите на базар: возьмём кости, пока не найдётся ${need}`,
    }
  }
  if (view.lastEvents.at(-1)?.type === 'drew' && move?.type === 'play') {
    return { title: 'Кость подошла', note: `Выложите ${tileName(move.tile)}` }
  }
  return { title: 'Ваш ход', note: ends ? `Концы цепочки: ${ends.left} и ${ends.right}` : '' }
}
