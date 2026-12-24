import { acrossPoint } from '@domino/engine'
import { type ReactNode, useId } from 'react'
import { PIPS } from './domino.tsx'
import { checkerSkin, dieSkin, drawn } from './skins.ts'

/**
 * Отрисовка из design/reference.js. Числа менять нельзя: по ним сверяется макет.
 * Пункты на экране: 24 справа сверху, 13 слева сверху, 12 слева снизу, 1 справа снизу, 0 — мой лоток.
 */

const r1 = (n: number) => +n.toFixed(1)
const RED = '#CB2E16'
const INK = '#0E1747'
const YELLOW = '#FFB81C'

/** Мой пункт пути на экране. После последнего пункта шашка уходит в лоток. */
export const mineOnScreen = (p: number) => Math.max(24 - p, 0)
/** Пункт соперника в моей нумерации. */
export const rivalOnScreen = (p: number) => (p > 23 ? 0 : 24 - acrossPoint(p))

/** Шашки по номерам на экране: больше нуля мои, меньше нуля соперника. */
export function positionOf(mine: number[], theirs: number[]): number[] {
  const pos = Array<number>(25).fill(0)
  mine.forEach((count, p) => {
    if (count) pos[mineOnScreen(p)] = count
  })
  theirs.forEach((count, p) => {
    if (count) pos[rivalOnScreen(p)] = -count
  })
  return pos
}

export function Die(props: {
  x: number
  y: number
  size: number
  n: number
  used?: boolean
  rival?: boolean
  rolling?: boolean
  skin?: string | undefined
  live?: boolean
}) {
  const { x, y, size: s, n, used, rival, rolling, skin, live } = props
  const { rim, lux, ...pips } = dieSkin(skin)
  const side = rival ? 'rival' : 'mine'
  const id = `d${useId().replace(/\W/g, '')}`
  const pip = drawn(pips[side], id, live)
  const rx = r1(s * 0.24)
  return (
    <g transform={`translate(${r1(x)} ${r1(y)})`} opacity={used ? 0.35 : undefined}>
      <g className={rolling ? 'roll' : undefined}>
        <rect y={r1(s * 0.08)} width={s} height={s} rx={rx} fill={INK} />
        <rect width={s} height={s} rx={rx} fill={rival ? RED : '#fff'} />
        {rim && (
          <rect
            x={r1(s * 0.05)}
            y={r1(s * 0.05)}
            width={r1(s * 0.9)}
            height={r1(s * 0.9)}
            rx={r1(s * 0.2)}
            fill="none"
            stroke={rim}
            strokeWidth={r1(s * 0.045)}
          />
        )}
        {lux && (
          <g
            transform={`scale(${+(s / 60).toFixed(4)})`}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из skins.json
            dangerouslySetInnerHTML={{ __html: drawn(lux[side], id, live) }}
          />
        )}
        {PIPS[n]?.map(([p, q]) => (
          <g
            key={`${p}:${q}`}
            transform={`translate(${r1(s / 2 + p * s * 0.26)} ${r1(s / 2 + q * s * 0.26)}) scale(${+(s * 0.095).toFixed(2)})`}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из skins.json
            dangerouslySetInnerHTML={{ __html: pip }}
          />
        ))}
      </g>
    </g>
  )
}

type CheckerProps = {
  x: number
  y: number
  r: number
  rival: boolean
  selected?: boolean
  skin?: string | undefined
  live?: boolean
}
export function Checker({ x, y, r, rival, selected, skin, live }: CheckerProps) {
  const id = `c${useId().replace(/\W/g, '')}`
  const ring = { cx: r1(x), cy: r1(y), fill: 'none' }
  return (
    <g>
      <circle cx={r1(x)} cy={r1(y + r * 0.13)} r={r1(r)} fill={INK} />
      <circle cx={r1(x)} cy={r1(y)} r={r1(r)} fill={rival ? RED : '#fff'} />
      <g
        transform={`translate(${r1(x)} ${r1(y)}) scale(${+(r / 100).toFixed(3)})`}
        // biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из skins.json
        dangerouslySetInnerHTML={{ __html: drawn(checkerSkin(skin)[rival ? 'rival' : 'mine'], id, live) }}
      />
      {selected && <circle {...ring} r={r1(r * 1.12)} stroke={YELLOW} strokeWidth={r1(r * 0.2)} />}
    </g>
  )
}

function geometry(tall: boolean) {
  const [W, H, F, T, G, B, iy] = tall ? [374, 500, 8, 26, 6, 10, 20] : [1000, 632, 16, 62, 12, 26, 32]
  const ih = H - 2 * iy
  const cw = (W - 2 * F - T - G - B) / 12
  const hw = cw * 6
  const x2 = F + hw + B
  const r = Math.min(cw * 0.46, tall ? 14 : 30)
  const x = (p: number) => {
    const i = p > 12 ? p - 13 : 12 - p
    return F + cw * (i + 0.5) + (i > 5 ? B : 0)
  }
  /** Центр шашки i на пункте p, когда их там count. */
  const checker = (p: number, i: number, count: number) => {
    const gap = Math.min(r * 2.04, (ih * 0.43 - 2 * r) / Math.max(count - 1, 1))
    const depth = r + (tall ? 2 : 4) + i * gap
    return { x: x(p), y: p > 12 ? iy + depth : iy + ih - depth }
  }
  const trayHeight = ih * 0.44
  const tray = (rival: boolean) => ({
    x: x2 + hw + G,
    y: rival ? iy : iy + ih - trayHeight,
    width: T - F / 2,
    height: trayHeight,
  })
  return { W, H, F, iy, ih, cw, hw, x2, r, x, checker, tray }
}

/** Точка экрана в координатах видимого чертежа. */
export function toBoard(svg: SVGSVGElement, clientX: number, clientY: number) {
  const matrix = svg.getScreenCTM()
  if (!matrix) return null
  const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse())
  return { x, y }
}

export type Flight = { rival: boolean; from: number; to: number }
/** Скины сторон доски: мои и соперника. */
export type BoardSkins = Record<'mine' | 'rival', { checkers?: string; dice?: string }>
export type BoardProps = {
  pos: number[]
  /** Снято: мои и соперника. */
  off: [number, number]
  dice?: { values: number[]; used: number[]; rival: boolean; rolling?: boolean } | null
  /** Розыгрыш хода: мой кубик и кубик соперника. */
  first?: [number, number] | null
  selected?: number | null
  targets?: number[]
  movable?: number[]
  last?: number[]
  /** Шашка в воздухе: на прежнем месте её уже нет, на новом ещё нет. */
  flight?: Flight | null
  /** Место выбранной шашки, пока её тащат. */
  drag?: { x: number; y: number } | null
  skins?: BoardSkins | undefined
  label: string
  /** Подписи пунктов. Без них доска только картинка. */
  points?: (p: number) => { label: string; active: boolean }
}

const TOP = Array.from({ length: 12 }, (_, i) => i + 13)
const BOTTOM = Array.from({ length: 12 }, (_, i) => 12 - i)
const ORDER = [...TOP, ...BOTTOM]

function BoardShape(props: BoardProps & { className: string; tall: boolean; decorative?: boolean }) {
  const { pos, off, dice, first, selected, targets = [], movable = [], last = [], flight, drag } = props
  const { className, tall, label, points, decorative, skins } = props
  const skinOf = (rival: boolean) => skins?.[rival ? 'rival' : 'mine']
  const g = geometry(tall)
  const { W, H, F, iy, ih, cw, hw, x2, r, x } = g
  const round = tall ? 18 : 28
  const line = tall ? 2.5 : 4
  const size = tall ? ((dice?.values.length ?? 0) > 2 ? 33 : 42) : 68

  const point = (p: number) => {
    const top = p > 12
    const d = top ? 1 : -1
    const y0 = top ? iy : iy + ih
    const w = cw * 0.42
    const y1 = y0 + d * ih * 0.42
    const cx = x(p)
    const tip = r1(y1 - d * w * 0.3)
    const curve = `${r1(cx)} ${r1(y1 + d * w * 0.2)} ${r1(cx + w * 0.18)} ${tip}`
    return (
      <g key={p}>
        <path
          d={`M${r1(cx - w)} ${y0}L${r1(cx - w * 0.18)} ${tip}Q${curve}L${r1(cx + w)} ${y0}Z`}
          style={{ fill: targets.includes(p) ? YELLOW : p % 2 ? 'var(--gl, #A9B6F5)' : 'var(--gd, #14248C)' }}
        />
        <text
          x={r1(cx)}
          y={r1(top ? iy - (tall ? 6 : 10) : iy + ih + (tall ? 13 : 20))}
          fontSize={tall ? 10 : 14}
          fontWeight="600"
          fontFamily="Golos Text,sans-serif"
          textAnchor="middle"
          style={{ fill: 'var(--gs, #DCE1FF)' }}
        >
          {p}
        </text>
      </g>
    )
  }

  const stack = (p: number) => {
    const n = pos[p] ?? 0
    const count = Math.abs(n)
    const top = g.checker(p, count - 1, count)
    const target = g.checker(p, count, count)
    const ring = (color: string) => (
      <circle
        cx={r1(top.x)}
        cy={r1(top.y)}
        r={r1(r * 1.1)}
        fill="none"
        stroke={color}
        strokeWidth={line}
        pointerEvents="none"
      />
    )
    const shown = drag && selected === p ? count - 1 : count
    return (
      <g key={p}>
        {Array.from({ length: shown }, (_, i) => {
          const at = g.checker(p, i, count)
          return (
            <Checker
              // biome-ignore lint/suspicious/noArrayIndexKey: шашки одинаковые
              key={i}
              x={at.x}
              y={at.y}
              r={r}
              rival={n < 0}
              selected={selected === p && i === count - 1}
              skin={skinOf(n < 0)?.checkers}
            />
          )
        })}
        {shown > 5 && (
          <>
            {/* Чистый круг под числом: на рисунке дорогих шашек его не прочитать */}
            <circle cx={r1(top.x)} cy={r1(top.y)} r={r1(r * 0.74)} fill={n < 0 ? RED : '#fff'} />
            <text
              x={r1(top.x)}
              y={r1(top.y + (tall ? 4.5 : 8))}
              textAnchor="middle"
              fontSize={tall ? 13 : 22}
              fontWeight="700"
              fontFamily="Geologica,sans-serif"
              fill={n < 0 ? '#fff' : INK}
            >
              {shown}
            </text>
          </>
        )}
        {count > 0 && last.includes(p) && ring('#8BE3DB')}
        {count > 0 && movable.includes(p) && selected !== p && ring(YELLOW)}
        {targets.includes(p) && (
          <circle
            cx={r1(target.x)}
            cy={r1(target.y)}
            r={r1(r * 0.9)}
            fill="#fff"
            fillOpacity=".4"
            stroke={INK}
            strokeWidth={tall ? 1.5 : 2.5}
            strokeDasharray={tall ? '4 3' : '7 5'}
          />
        )}
      </g>
    )
  }

  const tray = (rival: boolean) => {
    const box = g.tray(rival)
    const hot = !rival && targets.includes(0)
    const h = (box.height - 8) / 15
    return (
      <g key={String(rival)}>
        <rect
          x={r1(box.x)}
          y={r1(box.y)}
          width={box.width}
          height={r1(box.height)}
          rx={tall ? 6 : 10}
          style={{ fill: hot ? YELLOW : 'var(--ge, #0E1747)' }}
          fillOpacity={hot ? undefined : 0.45}
        />
        {Array.from({ length: off[rival ? 1 : 0] }, (_, i) => (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: шашки одинаковые
            key={i}
            x={r1(box.x + 4)}
            y={r1(rival ? box.y + 4 + i * h : box.y + box.height - 4 - (i + 1) * h)}
            width={box.width - 8}
            height={r1(h - (tall ? 1.5 : 2.5))}
            rx="2"
            fill={rival ? RED : '#fff'}
            stroke={hot ? INK : undefined}
          />
        ))}
      </g>
    )
  }

  const flying = () => {
    if (!flight) return null
    const { rival, from, to } = flight
    const was = Math.abs(pos[from] ?? 0)
    const now = Math.abs(pos[to] ?? 0)
    const start = g.checker(from, was, was + 1)
    const box = g.tray(rival)
    const end = to
      ? g.checker(to, now, now + 1)
      : { x: box.x + box.width / 2, y: rival ? box.y + r : box.y + box.height - r }
    return (
      <g data-fly="" data-dx={r1(start.x - end.x)} data-dy={r1(start.y - end.y)}>
        <Checker
          x={end.x}
          y={end.y}
          r={to ? r : Math.min(r, box.width / 2)}
          rival={rival}
          skin={skinOf(rival)?.checkers}
        />
      </g>
    )
  }

  const rolled = () => {
    const y = H / 2 - size / 2
    const [left, right] = [F + hw / 2, x2 + hw / 2]
    if (first) {
      return (
        <g key={first.join()}>
          <Die x={left - size / 2} y={y} size={size} n={first[1]} rival rolling skin={skinOf(true)?.dice} />
          <Die x={right - size / 2} y={y} size={size} n={first[0]} rolling skin={skinOf(false)?.dice} />
        </g>
      )
    }
    if (!dice) return null
    const count = dice.values.length
    const step = size * (count > 2 ? 1.14 : 1.22)
    const start = (dice.rival ? left : right) - ((count - 1) * step + size) / 2
    return dice.values.map((n, i) => (
      <Die
        // biome-ignore lint/suspicious/noArrayIndexKey: кубики не меняются местами
        key={i}
        x={start + i * step}
        y={y}
        size={size}
        n={n}
        used={dice.used.includes(i)}
        rival={dice.rival}
        rolling={dice.rolling ?? false}
        skin={skinOf(dice.rival)?.dice}
      />
    ))
  }

  const button = (p: number) => {
    const { label: name, active } = points?.(p) ?? { label: '', active: false }
    const box = p
      ? { x: x(p) - cw / 2, y: p > 12 ? iy : iy + ih / 2, width: cw, height: ih / 2 }
      : g.tray(false)
    return (
      // biome-ignore lint/a11y/useSemanticElements: внутри SVG нет обычной кнопки
      <g
        key={p}
        className="pt"
        data-p={p}
        data-kind={targets.includes(p) ? 'target' : active ? 'checker' : undefined}
        role="button"
        tabIndex={active ? 0 : -1}
        aria-disabled={!active}
        aria-pressed={selected === p ? true : undefined}
        aria-label={name}
      >
        <rect {...box} rx={tall ? 4 : 8} fill="transparent" />
      </g>
    )
  }

  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: подпись приходит в aria-label
    <svg
      className={className}
      {...(!className && { width: W, height: H })}
      viewBox={`0 0 ${W} ${H}`}
      {...(decorative ? { 'aria-hidden': true } : { role: points ? 'group' : 'img', 'aria-label': label })}
    >
      <rect width={W} height={H} rx={round} style={{ fill: 'var(--ge, #0E1747)' }} />
      <rect width={W} height={H - (tall ? 3 : 6)} rx={round} style={{ fill: 'var(--gr, #14248C)' }} />
      {[F, x2].map((left) => (
        <g key={left}>
          {['var(--gf, #2440CE)', 'var(--gp, none)'].map((fill) => (
            <rect
              key={fill}
              x={r1(left)}
              y={iy}
              width={r1(hw)}
              height={ih}
              rx={tall ? 6 : 12}
              style={{ fill }}
            />
          ))}
          {[1, 2, 3, 4, 5].map((k) => (
            <path
              key={k}
              d={`M${r1(left)} ${r1(iy + (ih * k) / 6)}h${r1(hw)}`}
              stroke={INK}
              strokeOpacity=".2"
              strokeWidth={tall ? 1 : 2}
            />
          ))}
        </g>
      ))}
      {ORDER.map(point)}
      {ORDER.map(stack)}
      {tray(false)}
      {tray(true)}
      {rolled()}
      {points && ORDER.map(button)}
      {points && button(0)}
      {flying()}
      {drag && (
        <g pointerEvents="none">
          <Checker x={drag.x} y={drag.y} r={r * 1.1} rival={false} selected skin={skinOf(false)?.checkers} />
        </g>
      )}
    </svg>
  )
}

/** Доска целиком: лёжа на компьютере и стоя на телефоне. Лишний вариант прячет CSS. */
export function Board(props: BoardProps) {
  return (
    <>
      <BoardShape {...props} className="h" tall={false} />
      <BoardShape {...props} className="v" tall />
    </>
  )
}

/** Доска внутри другой картинки, в своих размерах 1000 на 632. */
export const BoardPicture = ({ pos, dice }: { pos: number[]; dice: [number, number] }) => (
  <BoardShape
    pos={pos}
    off={[0, 0]}
    dice={{ values: dice, used: [], rival: false }}
    label=""
    className=""
    tall={false}
    decorative
  />
)

/** Картинка доски в лежачем виде: лобби и правила. */
export const BoardArt = ({ label, ...props }: Omit<BoardProps, 'label'> & { label?: string }) => (
  <BoardShape {...props} label={label ?? ''} className="bd" tall={false} decorative={!label} />
)

const position = (checkers: Record<number, number>) =>
  Array.from({ length: 25 }, (_, p): number => checkers[p] ?? 0)
// Законная позиция из макета.
export const MIDDLE = position({
  ...{ 24: 5, 21: 2, 19: 1, 17: 2, 14: 1, 10: 2, 8: 1, 5: 1 },
  ...{ 12: -4, 11: -1, 9: -1, 7: -2, 4: -1, 3: -1, 2: -1, 23: -2, 20: -1, 16: -1 },
})
export const START = position({ 24: 15, 12: -15 })
export const NardyArt = () => (
  <BoardArt pos={MIDDLE} off={[0, 0]} dice={{ values: [6, 4], used: [], rival: false }} />
)

/** Шашка и кубик игрока: экран «Соперник найден». */
export const SetPicture = ({ rival, checkers, dice }: { rival: boolean; checkers: string; dice: string }) => (
  <svg width="104" height="52" viewBox="0 0 132 66" aria-hidden="true">
    <Checker x={30} y={30} r={28} rival={rival} skin={checkers} />
    <Die x={70} y={2} size={56} n={rival ? 2 : 5} rival={rival} skin={dice} />
  </svg>
)

/** Кубики на синей плашке в окне итога. */
export const DicePlate = ({ values: [a, b] }: { values: [number, number] }) => (
  <svg width="156" height="92" viewBox="-16 -16 156 92" aria-hidden="true">
    <rect x="-16" y="-16" width="156" height="92" rx="22" fill="#1A2FB0" />
    <Die x={0} y={0} size={56} n={a} />
    <Die x={68} y={0} size={56} n={b} rival />
  </svg>
)

/** Один бросок в проверке: номер и кубики. */
export function RollItem(props: {
  n: number
  dice: [number, number]
  rival: [boolean, boolean]
  label: string
}): ReactNode {
  const { n, dice, rival, label } = props
  return (
    <li className="rl">
      <span className="mute num sm">{n}</span>
      <svg width="68" height="36" viewBox="0 0 68 36" role="img" aria-label={label}>
        <Die x={0} y={0} size={31} n={dice[0]} rival={rival[0]} />
        <Die x={36} y={0} size={31} n={dice[1]} rival={rival[1]} />
      </svg>
    </li>
  )
}

/** Сколько шашек снял игрок. */
export function BorneOff({ name, off, rival }: { name: ReactNode; off: number; rival?: boolean }) {
  const color = rival ? RED : '#1A2FB0'
  return (
    <div className="row sp" style={{ padding: '12px 0', borderTop: '1px solid var(--line)' }}>
      <div>
        <b>{name}</b>
        <svg
          style={{ marginTop: 8 }}
          width="238"
          height="16"
          viewBox="0 0 238 16"
          role="img"
          aria-label={`Снято ${off} из 15`}
        >
          {Array.from({ length: 15 }, (_, i) => (
            <circle
              // biome-ignore lint/suspicious/noArrayIndexKey: кружки одинаковые
              key={i}
              cx={r1(8 + i * 15.8)}
              cy="8"
              r="6"
              fill={i < off ? color : 'none'}
              stroke={i < off ? color : '#7F89B8'}
              strokeWidth="1.500"
            />
          ))}
        </svg>
      </div>
      <span className="num" style={{ textAlign: 'right' }}>
        <span className="d" style={{ fontSize: 22 }}>
          {off}
        </span>
        <span className="mute sm"> из 15</span>
      </span>
    </div>
  )
}
