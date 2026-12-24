import type { DominoView } from '@domino/contracts'
import { animate } from 'motion'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { reducedMotion } from '../../../lib/format.ts'
import { knock } from '../sound.ts'

type Rect = { x: number; y: number }
const centre = (el: Element): Rect => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}
const shown = (root: Element, selector: string) =>
  [...root.querySelectorAll(selector)].find((el) => el.getClientRects().length > 0)

/**
 * Полёт костей: с руки на стол, из базара в руку, раздача и плавная перестройка стола.
 * Разметку рисует React, здесь она только приезжает на своё место.
 */
export function useTableMotion(root: RefObject<HTMLElement | null>, view: DominoView | null) {
  const before = useRef<{ version: number; hand: Map<string, Rect>; boxes: Map<string, string> } | null>(null)

  useLayoutEffect(() => {
    const el = root.current
    if (!el || !view) return
    const last = before.current
    const hand = new Map<string, Rect>()
    for (const bone of el.querySelectorAll<HTMLElement>('[data-bone]'))
      hand.set(bone.dataset.bone ?? '', centre(bone))
    const boxes = new Map<string, string>()
    for (const svg of el.querySelectorAll('.ch svg')) {
      boxes.set(svg.getAttribute('class') ?? '', svg.getAttribute('viewBox') ?? '')
    }
    before.current = { version: view.version, hand, boxes }
    const isNext = last ? view.version === last.version + 1 : view.version === 1
    if (!isNext) return
    const played = view.lastEvents.findLast((e) => e.type === 'played')
    if (reducedMotion()) {
      if (played && last) knock()
      return
    }

    if (!last) {
      ;[...el.querySelectorAll('[data-bone] .fly')].forEach((bone, i) => {
        animate(bone, { opacity: [0, 1], y: [40, 0] }, { duration: 0.18, delay: i * 0.06, ease: 'easeOut' })
      })
      return
    }

    for (const svg of el.querySelectorAll('.ch svg')) {
      const from = last.boxes
        .get(svg.getAttribute('class') ?? '')
        ?.split(' ')
        .map(Number)
      const target = svg.getAttribute('viewBox') ?? ''
      const to = target.split(' ').map(Number)
      if (from?.length !== 4 || from.join(' ') === target) continue
      animate(0, 1, {
        duration: 0.24,
        ease: 'easeInOut',
        onUpdate: (t) =>
          svg.setAttribute('viewBox', from.map((v, i) => v + ((to[i] ?? v) - v) * t).join(' ')),
        onComplete: () => svg.setAttribute('viewBox', target),
      })
    }

    if (played) {
      const tile = shown(el, `.ch [data-tile="${played.tile}"]`)
      const source = played.seat === view.you ? last.hand.get(played.tile) : undefined
      const rival = el.querySelector('.backs')
      const start = source ?? (rival ? centre(rival) : undefined)
      const matrix = tile instanceof SVGGElement ? tile.getScreenCTM() : null
      if (tile && start && matrix) {
        const end = centre(tile)
        animate(
          tile,
          { x: [(start.x - end.x) / matrix.a, 0], y: [(start.y - end.y) / matrix.d, 0] },
          { duration: 0.26, ease: [0.2, 0.8, 0.2, 1] },
        ).then(() => {
          knock()
          animate(tile, { scale: [1.06, 1] }, { duration: 0.1, ease: 'easeOut' })
        })
      } else knock()
      return
    }

    const drew = view.lastEvents.find((e) => e.type === 'drew')
    const pile = el.querySelector('.baz')
    if (drew?.tiles && pile) {
      const from = centre(pile)
      drew.tiles.forEach((name, i) => {
        const bone = el.querySelector(`[data-bone="${name}"] .fly`)
        if (!bone) return
        const to = centre(bone)
        animate(
          bone,
          { opacity: [0, 1], x: [from.x - to.x, 0], y: [from.y - to.y, 0] },
          { duration: 0.22, delay: i * 0.14, ease: 'easeOut' },
        )
      })
    }
  }, [root, view])
}
