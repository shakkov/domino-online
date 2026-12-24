import type { DominoView, ErrorCode } from '@domino/contracts'
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useSettings } from '../../../lib/settings.ts'
import { type End, Pile, TableChain, Tile, tileName, tilePair, toChain } from '../../../ui/domino.tsx'
import { tileSkins, useLooks } from '../looks.ts'
import { send } from '../socket.ts'
import {
  hurry,
  notSent,
  outside,
  RivalBar,
  SideChat,
  type Status,
  StatusLine,
  type TableProps,
  TurnClock,
  waitingFor,
} from '../table.tsx'
import { useTableMotion } from './motion.ts'

/** Костей в ряду на телефоне: до восьми в один ряд, дальше поровну в два. */
const inRow = (count: number) => (count > 8 ? Math.max(7, Math.ceil(count / 2)) : Math.max(7, count))

/** Место для кости может быть мельче пальца: ловим нажатия в квадрате с такой стороной. */
const FINGER = 44

/** Ближайший к нажатию конец цепочки. Зоны двух концов поэтому не пересекаются. */
function endAt(table: Element, x: number, y: number): End | null {
  let near: { end: End; distance: number } | null = null
  for (const el of table.querySelectorAll<SVGGElement>('[data-end]')) {
    const box = el.getBoundingClientRect()
    if (!box.width) continue
    const dx = Math.abs(x - (box.left + box.width / 2))
    const dy = Math.abs(y - (box.top + box.height / 2))
    if (dx > Math.max(FINGER, box.width) / 2 || dy > Math.max(FINGER, box.height) / 2) continue
    const distance = Math.hypot(dx, dy)
    if (!near || distance < near.distance) near = { end: el.dataset.end as End, distance }
  }
  return near?.end ?? null
}

/** Размер места под цепочку: на низком столе она раскладывается иначе. */
function useArea() {
  const ref = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setArea({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, area }
}

export function DominoTable(props: TableProps<DominoView>) {
  const { found, view, now, over } = props
  const { matchId, opponent, you } = found
  const hints = useSettings((s) => s.hints)
  const [selected, setSelected] = useState<string | null>(null)
  const [aim, setAim] = useState<End | null>(null)
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState(false)
  const [failed, setFailed] = useState<{ version: number; code: ErrorCode } | null>(null)
  const root = useRef<HTMLElement>(null)
  const { ref: chainRef, area } = useArea()
  useTableMotion(root, view)

  const version = view?.version ?? 0
  // biome-ignore lint/correctness/useExhaustiveDependencies: выбор сбрасывается с каждым новым снимком
  useEffect(() => {
    setSelected(null)
    setAim(null)
    setPending(false)
    setRefused(false)
  }, [version])

  const myTurn = !over && view !== null && now >= found.startsAt && view.turn === you
  const legal = myTurn ? view.legal : []
  const endsFor = (tile: string) =>
    legal.flatMap((c) => (c.type === 'play' && c.tile === tile ? [c.end] : []))
  const canDraw = legal[0]?.type === 'draw' && !pending

  const command = async (run: Promise<ErrorCode | null>) => {
    setPending(true)
    setFailed(null)
    const code = await run
    setPending(false)
    if (code) setFailed({ version, code })
  }
  const play = (tile: string, end: End) => {
    if (!view || pending) return
    setSelected(null)
    void command(send('match:play', { matchId, version: view.version, tile, end }))
  }
  const pick = (tile: string) => {
    const [first, second] = endsFor(tile)
    setRefused(!first)
    setFailed(null)
    if (!first) return setSelected(null)
    if (!second) return play(tile, first)
    setAim(null)
    setSelected(selected === tile ? null : tile)
  }
  const onTable = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as Element
    if (!selected || target.closest('.baz')) return
    // Программа чтения с экрана нажимает без координат.
    const own = target.closest<SVGGElement>('[data-end]')?.dataset.end as End | undefined
    const end = e.detail === 0 && own ? own : endAt(e.currentTarget, e.clientX, e.clientY)
    if (end) play(selected, end)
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

  const looks = useLooks(found.looks, you)
  const chain = view && toChain(view.chain, view.opening)
  const lastPlayed = view?.log.findLast((e) => e.type === 'played')
  const drew = view?.turn === you ? undefined : view?.lastEvents.find((e) => e.type === 'drew')
  const rivalCount = view?.opponentCount ?? 7

  return (
    <main className="gm" ref={root}>
      <div className="bcol">
        <RivalBar
          table={props}
          note={drew && drew.seat !== you && !over ? `Берёт из базара: +${drew.count}` : null}
        >
          <div className="backs" role="img" aria-label={`Костей у соперника: ${rivalCount}`}>
            {Array.from({ length: rivalCount }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: рубашки одинаковые
              <i key={i} />
            ))}
          </div>
          <span className="d num" style={{ fontSize: 20 }} aria-hidden="true">
            {rivalCount}
          </span>
        </RivalBar>

        {/* biome-ignore lint/a11y/useKeyWithClickEvents: с клавиатуры место выбирают сами кнопки внутри */}
        <section className="tbl" aria-label="Стол" onClick={onTable}>
          <div className="ch" ref={chainRef}>
            {chain ? (
              <TableChain
                chain={chain}
                skinOf={tileSkins(view.log, you, looks)}
                area={area}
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
          <StatusLine
            {...describe(props, selected, refused, failed?.version === version ? failed.code : null)}
          />
          <TurnClock view={view} seat={you} now={now} startsAt={found.startsAt} over={over} instead={null} />
        </section>

        {/* biome-ignore lint/a11y/useSemanticElements: это набор кнопок, а не поля формы */}
        <div
          className={`hand ${(view?.hand.length ?? 0) > 8 ? 'many' : ''}`}
          role="group"
          aria-label="Ваши кости"
          onKeyDown={onHandKey}
          style={{ '--row': inRow(view?.hand.length ?? 0) } as CSSProperties}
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
                  <Tile a={a} b={b} skin={looks.mine.tile} />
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
        <SideChat
          found={found}
          over={over}
          tip="Светлые кости подходят к концам цепочки. Нажмите на кость, чтобы выложить её."
        />
      </aside>
    </main>
  )
}

function MoveLog({ view, opponent }: { view: DominoView | null; opponent: string }) {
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

function describe(
  table: TableProps<DominoView>,
  selected: string | null,
  refused: boolean,
  failed: ErrorCode | null,
): Status {
  const { view, found, now, presence } = table
  if (table.over && table.blocked) return { title: 'Рыба', note: 'Ходов больше нет' }
  const common = outside(table, { dealing: 'Раздаём кости' })
  if (common || !view) return common ?? { title: '' }
  const ends = view.ends
  if (view.turn !== view.you) {
    if (presence?.returnBy) return waitingFor(presence.returnBy, now)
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
  if (failed) return notSent(failed, 'сходите ещё раз')
  if (left > 0 && selected) {
    return {
      title: `Куда поставить ${tileName(selected)}?`,
      note: 'Нажмите на подсвеченное место на столе',
    }
  }
  const late = hurry(left)
  if (late) return late
  if (refused)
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
