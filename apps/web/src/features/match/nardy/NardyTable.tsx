import type { NardyStep, NardyView } from '@domino/contracts'
import { CHECKERS, diceToPlay, HOME, nextSteps, previewMoves, refusalOf } from '@domino/engine'
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useSettings } from '../../../lib/settings.ts'
import { Icon } from '../../../ui/icons.tsx'
import { Board, mineOnScreen, positionOf, toBoard } from '../../../ui/nardy.tsx'
import { boardSkins, useLooks } from '../looks.ts'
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
import { movesText, nardyLines, onScreen } from './lines.ts'
import { rewind, useFlights } from './useFlights.ts'

const TURN = 30_000
/** Кубики выпадают сами, если игрок их не бросил. */
const AUTO_ROLL = 5000
const TIE = 1000
const OPENING = 1500
const HINT = 3000
const FAILURE = 6000
/** Промах мимо подсвеченного пункта, который ещё засчитываем. */
const MISS = 12
const DRAG_FROM = 6
const ONE = ['', 'единица', 'двойка', 'тройка', 'четвёрка', 'пятёрка', 'шестёрка']
const WITH = ['', 'единицей', 'двойкой', 'тройкой', 'четвёркой', 'пятёркой', 'шестёркой']
const LEFT = ['', 'остался один ход', 'осталось два хода', 'осталось три хода', 'осталось четыре хода']
const RULE: Record<'head' | 'fence', Status> = {
  head: { title: 'С головы снимают одну шашку за ход', note: 'Сходите другой шашкой' },
  fence: {
    title: 'Так получится глухой забор',
    note: 'Шесть пунктов подряд закрыть нельзя, пока соперник их не прошёл',
  },
}
const NOTHING: NardyStep[] = []
const pathOf = (screen: number) => 24 - screen
const left = (points: number[]) => points.reduce((sum, count, p) => sum + count * (24 - p), 0)

/** Набранная часть хода. Живёт только в браузере, сервер получает ход целиком. */
type Draft = { version: number; moves: NardyStep[]; selected: number | null }

/** Куда может дойти одна шашка этим ходом и какими перемещениями. Ключ — номер на экране, 0 — лоток. */
function reach(view: NardyView, moves: NardyStep[], start: number): Map<number, NardyStep[]> {
  const found = new Map<number, NardyStep[]>()
  let edge: { at: number; path: NardyStep[] }[] = [{ at: start, path: [] }]
  while (edge.length) {
    const further: typeof edge = []
    for (const { at, path } of edge) {
      const steps = nextSteps(view, [...moves, ...path]).filter((s) => s.from === at)
      // Меньший кубик первым: если снять шашку можно любым, больший останется на потом.
      for (const step of steps.toSorted((a, b) => a.die - b.die)) {
        const to = mineOnScreen(at + step.die)
        if (found.has(to)) continue
        found.set(to, [...path, step])
        if (to) further.push({ at: at + step.die, path: [...path, step] })
      }
    }
    edge = further
  }
  return found
}

/** Номера сыгранных кубиков: у дубля гаснут слева направо. */
function usedDice(values: number[], rest: number[]): number[] {
  const free = [...rest]
  return values
    .map((n, i) => ({ n, i }))
    .toReversed()
    .filter(({ n }) => {
      const at = free.indexOf(n)
      if (at !== -1) free.splice(at, 1)
      return at === -1
    })
    .map(({ i }) => i)
}

export function NardyTable(props: TableProps<NardyView>) {
  const { found, view, now, over, presence } = props
  const { matchId, opponent, you, mode } = found
  const hints = useSettings((s) => s.hints)
  const board = useRef<HTMLDivElement>(null)
  const { queue, fly, land } = useFlights(board, view)
  const [draft, setDraft] = useState<Draft>({ version: 0, moves: [], selected: null })
  const [rolled, setRolled] = useState(0)
  const [pending, setPending] = useState(false)
  const [hint, setHint] = useState<{ version: number; status: Status; until: number } | null>(null)
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const press = useRef<{ p: number; x: number; y: number } | null>(null)
  const dragged = useRef(false)

  const version = view?.version ?? 0
  // Прошлый набор к новому снимку не относится.
  const live = draft.version === version
  const moves = live ? draft.moves : NOTHING
  const selected = live ? draft.selected : null
  // biome-ignore lint/correctness/useExhaustiveDependencies: всё набранное относится к одному снимку
  useEffect(() => {
    setPending(false)
    setHint(null)
    setDrag(null)
    press.current = null
  }, [version])

  // ---- розыгрыш первого хода и бросок
  const [firstSeen, setFirstSeen] = useState(0)
  const isFirst = version === 1
  useEffect(() => {
    if (isFirst) setFirstSeen(Date.now())
  }, [isFirst])
  const opened = useMemo(
    () =>
      (view?.log ?? []).flatMap((e) =>
        e.type === 'opened' ? [[e.dice[you], e.dice[you === 0 ? 1 : 0]] as [number, number]] : [],
      ),
    [view, you],
  )
  const openedAt = firstSeen ? Date.now() - firstSeen : 0
  const openingAt = Math.min(Math.floor(openedAt / TIE), opened.length - 1)
  const drawn = openingAt === opened.length - 1

  const started = now >= found.startsAt
  const skins = boardSkins(useLooks(found.looks, you))
  const myTurn = !over && view !== null && started && view.turn === you
  const turnStart = (view?.clock.turnEndsAt ?? 0) - TURN
  const autoRoll = turnStart + (isFirst ? (opened.length - 1) * TIE : 0) + AUTO_ROLL
  const revealed =
    view !== null &&
    (view.turn === you
      ? !view.canMove || rolled === view.rollNo || (started && now >= autoRoll)
      : !isFirst || (started && drawn && openedAt >= (opened.length - 1) * TIE + OPENING))
  const showOpening = isFirst && !revealed && !over

  // ---- набор хода
  const turn = useMemo(() => {
    if (!view || view.turn !== you) return null
    const steps = nextSteps(view, moves)
    return { steps, after: previewMoves(view, moves) }
  }, [view, you, moves])
  const canAct = myTurn && revealed && !pending && view.canMove
  const steps = canAct && turn ? turn.steps : NOTHING
  const movable = [...new Set(steps.map((s) => mineOnScreen(s.from)))]
  const complete = moves.length > 0 && turn?.steps.length === 0
  const done = canAct && complete
  const targets = useMemo(
    () =>
      view && canAct && selected !== null
        ? reach(view, moves, pathOf(selected))
        : new Map<number, NardyStep[]>(),
    [view, canAct, moves, selected],
  )

  const update = (next: Partial<Draft>) => {
    setDraft({ version, moves, selected, ...next })
    setHint(null)
  }
  const sayRule = (rule: 'head' | 'fence') => {
    const rest = new Set(turn?.after.dice)
    const [die = 0] = rest
    const exact = rule === 'head' && rest.size === 1
    say(exact ? { ...RULE.head, note: `Сходите ${WITH[die]} другой шашкой` } : RULE[rule])
  }
  const say = (status: Status, time = HINT) => setHint({ version, status, until: Date.now() + time })
  const roll = () => {
    if (!view) return
    land()
    setRolled(view.rollNo)
  }
  const move = (path: NardyStep[], animated: boolean) => {
    update({ moves: [...moves, ...path], selected: null })
    if (animated) fly(onScreen(path, true).map((step) => ({ ...step, rival: false })))
  }
  const undo = () => {
    land()
    update({ moves: moves.slice(0, -1), selected: null })
  }
  const finish = async () => {
    if (!view || !done) return
    setPending(true)
    const code = await send('match:move', { matchId, version: view.version, moves })
    setPending(false)
    if (code) say(notSent(code, 'нажмите «Готово» ещё раз'), FAILURE)
    // Сервер ход не принял: доску берём из его снимка. Без связи набранное оставляем.
    if (code && code !== 'INTERNAL' && code !== 'RATE_LIMITED')
      setDraft((d) => (d.version === view.version ? { ...d, moves: [], selected: null } : d))
  }

  /** Почему сюда или отсюда нельзя. Занятый пункт виден и так. */
  const explain = (p: number) => {
    if (!view || !turn) return
    const from = selected === null ? pathOf(p) : pathOf(selected)
    const to = selected === null ? null : pathOf(p)
    for (const die of new Set(turn.after.dice)) {
      if (to !== null && from + die !== to) continue
      const rule = refusalOf(view, moves, { from, die })
      if (rule) return sayRule(rule)
    }
  }
  const tap = (p: number) => {
    if (!canAct || done) return
    const path = targets.get(p)
    if (path) return move(path, true)
    if (p === selected) return update({ selected: null })
    if (movable.includes(p)) return update({ selected: p })
    const own = p > 0 && turn?.after.points[pathOf(p)]
    if (own && selected !== null) update({ selected: null })
    if (own && pathOf(p) === 0 && view && turn) {
      const [die = 0] = turn.after.dice
      const rule = refusalOf(view, moves, { from: 0, die })
      if (rule === 'head') return sayRule(rule)
    }
    explain(p)
  }

  // ---- мышь, палец и клавиатура
  /** Пункт под указателем. Подсвеченные ловят и небольшой промах. */
  const pointAt = (x: number, y: number, kinds: string): number | null => {
    let exact: number | null = null
    let near: { p: number; distance: number } | null = null
    for (const el of board.current?.querySelectorAll<SVGGElement>('[data-p]') ?? []) {
      const box = el.getBoundingClientRect()
      if (!box.width) continue
      const dx = Math.max(box.left - x, 0, x - box.right)
      const dy = Math.max(box.top - y, 0, y - box.bottom)
      const distance = Math.hypot(dx, dy)
      const p = Number(el.dataset.p)
      if (distance === 0) exact = p
      if (kinds.includes(el.dataset.kind ?? '-') && distance <= MISS && distance < (near?.distance ?? 99))
        near = { p, distance }
    }
    return near?.p ?? exact
  }
  const svgUnder = () =>
    [...(board.current?.querySelectorAll('svg') ?? [])].find((svg) => svg.getClientRects().length > 0)

  const onPointerDown = (e: PointerEvent) => {
    dragged.current = false
    if (!e.isPrimary || e.button !== 0) return
    const p = pointAt(e.clientX, e.clientY, 'checker')
    press.current = p !== null && movable.includes(p) ? { p, x: e.clientX, y: e.clientY } : null
  }
  const onPointerMove = (e: PointerEvent) => {
    const start = press.current
    if (!start || !e.isPrimary) return
    if (!dragged.current) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_FROM) return
      dragged.current = true
      board.current?.setPointerCapture(e.pointerId)
      update({ selected: start.p })
    }
    const svg = svgUnder()
    setDrag(svg ? toBoard(svg, e.clientX, e.clientY) : null)
  }
  const onPointerUp = (e: PointerEvent) => {
    const moving = press.current !== null && dragged.current
    press.current = null
    setDrag(null)
    if (!moving) return
    const p = pointAt(e.clientX, e.clientY, 'target')
    const path = p === null ? undefined : targets.get(p)
    // Шашку принесли рукой, лететь ей уже неоткуда.
    if (path) move(path, false)
    else if (p !== null && p !== selected) explain(p)
  }
  const onPointerCancel = () => {
    press.current = null
    dragged.current = false
    setDrag(null)
  }
  const onClick = (e: MouseEvent) => {
    if (dragged.current) {
      dragged.current = false
      return
    }
    // Программа чтения с экрана нажимает без координат.
    const own = (e.target as Element).closest<SVGGElement>('[data-p]')?.dataset.p
    const p =
      e.detail === 0 && own
        ? Number(own)
        : pointAt(e.clientX, e.clientY, selected === null ? 'checker' : 'target')
    if (p !== null) tap(p)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const at = (e.target as Element).closest<SVGGElement>('[data-p]')
    const step =
      { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key as 'ArrowRight' | 'ArrowLeft'] ?? 0
    if (step) {
      const active = [...(svgUnder()?.querySelectorAll<SVGGElement>('[data-p][aria-disabled="false"]') ?? [])]
      const from = at ? active.indexOf(at) : -1
      active[(from + step + active.length) % active.length]?.focus()
    } else if ((e.key === 'Enter' || e.key === ' ') && at) tap(Number(at.dataset.p))
    else if (e.key === 'Backspace' && moves.length && !pending) undo()
    else if (e.key === 'Escape' && selected !== null) update({ selected: null })
    else return
    e.preventDefault()
  }

  // ---- что видно на доске
  const rival = you === 0 ? 1 : 0
  const mine = turn && moves.length ? turn.after : null
  const flat = positionOf(mine?.points ?? view?.points[you] ?? [15], view?.points[rival] ?? [15])
  const shown = rewind(flat, [mine?.off ?? view?.off[you] ?? 0, view?.off[rival] ?? 0], queue)
  const lastMove = view?.log.findLast((e) => e.type === 'moved' || e.type === 'passed')
  const rivalMove = lastMove?.type === 'moved' && lastMove.seat !== you ? lastMove : null
  const waitingRoll = myTurn && !revealed && !showOpening
  const replay = queue[0]?.rival ? rivalMove : null
  const dice = (() => {
    if (!view || showOpening) return null
    if (replay && !(view.turn === you && revealed)) {
      const roll = view.log.findLast((e) => e.type === 'rolled' && e.seat !== you)
      if (roll?.type !== 'rolled') return null
      const played = replay.moves.slice(0, replay.moves.length - queue.length + 1)
      const values = diceToPlay(roll.dice)
      const rest = [...values]
      for (const { die } of played) rest.splice(rest.indexOf(die), 1)
      return { values, used: usedDice(values, rest), rival: true }
    }
    if (!revealed || over) return null
    const values = diceToPlay(view.dice)
    if (view.turn !== you) return { values, used: [], rival: true, rolling: true }
    const rest = turn && view.canMove && turn.steps.length ? turn.after.dice : []
    return { values, used: usedDice(values, rest), rival: false, rolling: true }
  })()

  const status = describe()
  function describe(): Status {
    if (over && props.blocked) return { title: 'Ходов больше нет' }
    if (!view || over) return outside(props, { dealing: 'Ставим шашки' }) ?? { title: '' }
    const name = opponent.nickname
    if (showOpening) {
      const [own, theirs] = opened[openingAt] ?? [0, 0]
      if (!drawn || own === theirs) return { title: `Поровну: ${own} и ${theirs}`, note: 'Бросаем ещё раз' }
      const score = `У вас ${own}, у соперника ${theirs}`
      const wait = outside(props, { dealing: '' })
      if (view.turn !== you) return { title: `Первым ходит ${name}`, note: score }
      return { title: 'Вы ходите первым', note: `${score}. ${wait?.title ?? 'Теперь бросьте оба кубика'}` }
    }
    const wait = outside(props, { dealing: '' })
    if (wait) return wait
    if (view.turn !== you) {
      if (presence?.returnBy) return waitingFor(presence.returnBy, now)
      return { title: `Ходит ${name}`, note: `Выпало ${view.dice[0]} и ${view.dice[1]}` }
    }
    if (!view.canMove) {
      return {
        title: `Ходить некуда, выпало ${view.dice[0]} и ${view.dice[1]}`,
        note: 'Нужные пункты заняты, ход переходит сопернику',
      }
    }
    if (hint && hint.version === version && hint.until > Date.now()) return hint.status
    const late = hurry(view.clock.turnEndsAt - now)
    if (late) return late
    if (!revealed) {
      const note = rivalMove
        ? `Последний ход соперника: ${movesText(rivalMove.moves, false)}`
        : lastMove?.type === 'passed' && lastMove.seat !== you
          ? 'Сопернику нечем было ходить'
          : 'Бросьте кости'
      return { title: 'Ваш ход', note }
    }
    const rest = turn?.after.dice ?? []
    if (complete) {
      const burnt = rest.length > 0 && turn?.after.off !== CHECKERS
      const note = burnt ? 'Других ходов нет, нажмите «Готово»' : 'Проверьте и нажмите «Готово»'
      return { title: 'Ход собран', note }
    }
    const home = turn?.after.points.every((count, p) => !count || p >= HOME)
    if (selected !== null) {
      if (targets.has(0))
        return { title: 'Снимайте шашки', note: 'Лоток справа подсвечен: шашку можно снять' }
      return { title: 'Куда поставить шашку?', note: 'Жёлтые пункты свободны. Можно сразу перетащить' }
    }
    const [a, b] = view.dice
    if (moves.length) {
      const head = moves.some((m) => m.from === 0) && turn?.after.points[0] && !movable.includes(24)
      if (a === b) {
        const note = head
          ? 'С головы уже снята шашка, ходите остальными'
          : 'Сходите ещё раз или отмените последний шаг'
        return { title: `Дубль ${a}–${b}, ${LEFT[rest.length]}`, note }
      }
      return {
        title: `Осталась ${ONE[rest[0] ?? 0]}`,
        note: 'Сходите ещё раз или отмените первый шаг',
      }
    }
    const note = hints ? 'Нажмите на шашку, обведённую жёлтым' : 'Нажмите на шашку, которой пойдёте'
    if (home) return { title: 'Снимайте шашки', note: `Выпало ${a} и ${b}. ${note}` }
    return { title: a === b ? `Дубль ${a}–${b}, ${LEFT[4]}` : `Выпало ${a} и ${b}`, note }
  }

  const label = (p: number) => {
    const n = flat[p] ?? 0
    const able = targets.has(p)
    const active = canAct && (able || movable.includes(p))
    if (p === 0) {
      const count = mine?.off ?? view?.off[you] ?? 0
      return { label: `Ваш лоток, снято ${count} из 15${able ? ', сюда можно снять' : ''}`, active }
    }
    const who = n > 0 ? `ваши шашки: ${n}` : n < 0 ? `шашки соперника: ${-n}` : 'пусто'
    const what =
      p === selected ? ', выбрана' : able ? ', сюда можно поставить' : active && hints ? ', можно ходить' : ''
    return { label: `Пункт ${p}, ${who}${what}`, active }
  }
  // Только пункты, где шашки остались: промежуточные остановки не обводим.
  const lastPoints = (() => {
    if (!waitingRoll || !rivalMove || replay) return []
    const path = onScreen(rivalMove.moves, false)
    const stops = path.map((s) => s.to)
    for (const { from } of path) {
      const at = stops.indexOf(from)
      if (at !== -1) stops.splice(at, 1)
    }
    return stops.filter(Boolean)
  })()
  const log = view ? nardyLines(view.log, you, opponent.nickname) : []
  const spoken = view?.log.findLast((e) => e.type === 'rolled' && e.seat !== you)
  const away = [left(mine?.points ?? view?.points[you] ?? [15]), left(view?.points[rival] ?? [15])]

  return (
    <main className="gm">
      <div className="bcol">
        <RivalBar table={props} />

        <section className="nb" aria-label="Доска">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: сами кнопки внутри, здесь только мышь и общие клавиши */}
          <div
            className={`ch ${canAct ? 'act' : ''}`}
            ref={board}
            onClick={onClick}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          >
            <Board
              key={matchId}
              pos={shown.pos}
              off={shown.off}
              flight={shown.flight}
              dice={dice}
              first={showOpening ? (opened[openingAt] ?? null) : null}
              selected={selected}
              targets={[...targets.keys()]}
              movable={hints ? movable : []}
              last={lastPoints}
              drag={drag}
              skins={skins}
              label="Доска, ваши шашки белые, шашки соперника красные"
              points={label}
            />
          </div>
        </section>

        <section className="pl mine" aria-label="Вы">
          <StatusLine {...status} />
          <div className="na">
            {myTurn && !revealed ? (
              drawn && (
                <button type="button" className="b" onClick={roll}>
                  <Icon name="dice" />
                  Бросить кости
                </button>
              )
            ) : myTurn && view.canMove ? (
              <>
                <button type="button" className="b dk" disabled={!moves.length || pending} onClick={undo}>
                  <Icon name="undo" size={20} />
                  Отменить
                </button>
                <button type="button" className="b" disabled={!done} onClick={finish}>
                  Готово
                </button>
              </>
            ) : null}
          </div>
          <TurnClock view={view} seat={you} now={now} startsAt={found.startsAt} over={over} instead={null} />
        </section>
        <p className="sr" role="status">
          {spoken?.type === 'rolled' &&
            rivalMove &&
            `${opponent.nickname}: ${spoken.dice.join(' и ')}, ${onScreen(rivalMove.moves, false)
              .map(({ from, to }) => (to ? `${from} на ${to}` : `${from} снята`))
              .join(', ')}`}
        </p>
      </div>

      <aside className="side">
        <section>
          <h3>Осталось пройти</h3>
          <div className="pips num">
            <span>Вы</span>
            <b>{away[0]}</b>
            <span>{opponent.nickname}</span>
            <b>{away[1]}</b>
          </div>
        </section>
        <section>
          <h3>Ход партии</h3>
          <ol className="col sm num" style={{ gap: 8 }}>
            {(log.length ? log : ['Ставим шашки'])
              .map((text, i) => ({ text, i }))
              .slice(-3)
              .map(({ text, i }) => (
                <li key={i}>{text}</li>
              ))}
          </ol>
        </section>
        <SideChat
          found={found}
          over={over}
          tip={
            mode === 'bot'
              ? 'Жёлтым обведены шашки, которыми можно пойти. Нажмите на шашку, и доска покажет, куда она встанет.'
              : ''
          }
        />
      </aside>
    </main>
  )
}
