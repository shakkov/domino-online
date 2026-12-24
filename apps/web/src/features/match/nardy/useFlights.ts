import type { NardyView } from '@domino/contracts'
import { animate } from 'motion'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reducedMotion } from '../../../lib/format.ts'
import type { Flight } from '../../../ui/nardy.tsx'
import { knock } from '../sound.ts'
import { onScreen } from './lines.ts'

const FLY = 240
const TO_TRAY = 280
const PAUSE = 120
const lengthOf = (f: Flight) => (f.to ? FLY : TO_TRAY)

/** Очередь перемещений, которые ещё не показаны. Первое сейчас в воздухе, остальные на прежних местах. */
export function useFlights(root: RefObject<HTMLElement | null>, view: NardyView | null) {
  const [queue, setQueue] = useState<Flight[]>([])
  const seen = useRef<number | null>(null)

  const fly = (flights: Flight[]) => {
    if (!flights.length) return
    if (reducedMotion()) return knock()
    setQueue((q) => [...q, ...flights])
  }

  // До отрисовки: иначе доска на миг показала бы шашки соперника уже на новых местах.
  useLayoutEffect(() => {
    if (!view) return
    const next = seen.current !== null && view.version === seen.current + 1
    const same = view.version === seen.current
    seen.current = view.version
    if (same) return
    const moved = view.lastEvents.find((e) => e.type === 'moved')
    const rival = moved && moved.seat !== view.you ? moved : null
    if (!next || (rival && reducedMotion())) {
      if (next) knock()
      return setQueue([])
    }
    if (rival) setQueue(onScreen(rival.moves, false).map((step) => ({ ...step, rival: true })))
  }, [view])

  const current = queue[0]
  useLayoutEffect(() => {
    if (!current) return
    for (const el of root.current?.querySelectorAll<SVGGElement>('[data-fly]') ?? []) {
      animate(
        el,
        { x: [Number(el.dataset.dx), 0], y: [Number(el.dataset.dy), 0] },
        { duration: lengthOf(current) / 1000, ease: current.to ? [0.2, 0.8, 0.2, 1] : 'easeIn' },
      )
    }
  }, [root, current])
  useEffect(() => {
    if (!current) return
    const land = setTimeout(knock, lengthOf(current))
    const next = setTimeout(
      () => setQueue((q) => (q[0] === current ? q.slice(1) : q)),
      lengthOf(current) + (current.rival ? PAUSE : 0),
    )
    return () => {
      clearTimeout(land)
      clearTimeout(next)
    }
  }, [current])

  return { queue, fly, land: () => setQueue([]) }
}

/** Доска без перемещений, которые ещё не показаны. */
export function rewind(pos: number[], off: [number, number], queue: readonly Flight[]) {
  const before = [...pos]
  const taken: [number, number] = [...off]
  for (const { rival, from, to } of queue.toReversed()) {
    const sign = rival ? -1 : 1
    if (to) before[to] = (before[to] ?? 0) - sign
    else taken[rival ? 1 : 0]--
    before[from] = (before[from] ?? 0) + sign
  }
  const [current] = queue
  if (current) before[current.from] = (before[current.from] ?? 0) - (current.rival ? -1 : 1)
  return { pos: before, off: taken, flight: current ?? null }
}
