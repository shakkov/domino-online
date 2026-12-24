import type { PlacedTile } from '@domino/contracts'
import { type ReactNode, useId } from 'react'
import { boneSkin, drawn } from './skins.ts'
import { starPath } from './star.ts'

/** Отрисовка из design/reference.js. Числа менять нельзя: по ним сверяется макет. */

const PIP_COLORS = ['', '#CB2E16', '#0B7674', '#B86E00', '#1A2FB0', '#8A2C9B', '#0E1747']
export const PIPS: [number, number][][] = [
  [],
  [[0, 0]],
  [
    [-1, -1],
    [1, 1],
  ],
  [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  [
    [-1, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
  ],
  [
    [-1, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [0, 0],
  ],
  [
    [-1, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, 0],
    [1, 0],
  ],
]
const r1 = (n: number) => +n.toFixed(1)

export type Pair = [number, number]
export const tilePair = (tile: string): Pair => [Number(tile[0]), Number(tile[2])]
export const tileName = (tile: string) => `${tile[0]}–${tile[2]}`

type TileProps = {
  x: number
  y: number
  u: number
  a: number
  b: number
  vertical: boolean
  shadow?: string
  skin?: string | undefined
  /** Рисунок дорогого скина движется. На длинной цепочке оживает только последняя кость. */
  live?: boolean | undefined
}

/** Кость: (x, y) — левый верхний угол, u — половина кости. Стоя: a сверху. Лёжа: a слева. */
export function TileShape({ x, y, u, a, b, vertical, shadow = '#0E1747', skin, live }: TileProps) {
  const { face, edge, line, pips, texture, rim, lux } = boneSkin(skin)
  const id = `t${useId().replace(/\W/g, '')}`
  const colors = pips ?? PIP_COLORS
  const w = vertical ? u : 2 * u
  const h = vertical ? 2 * u : u
  const rx = r1(u * 0.2)
  const top = { x: r1(x), y: r1(y), width: w, height: r1(h - u * 0.06), rx }
  const half = (n: number, cx: number, cy: number) =>
    PIPS[n]?.map(([p, q]) => {
      const [dx, dy] = vertical ? [p, q] : [q, p]
      return (
        <circle
          key={`${cx}:${p}:${q}`}
          className={pips ? 'pip lit' : 'pip'}
          cx={r1(cx + dx * u * 0.27)}
          cy={r1(cy + dy * u * 0.27)}
          r={r1(u * 0.1)}
          fill={colors[n]}
        />
      )
    })
  return (
    <>
      <rect x={r1(x)} y={r1(y + u * 0.09)} width={w} height={h} rx={rx} fill={shadow} />
      <rect x={r1(x)} y={r1(y)} width={w} height={h} rx={rx} fill={edge} />
      <rect {...top} fill={face} />
      {texture && (
        <>
          <clipPath id={id}>
            <rect {...top} />
          </clipPath>
          <g clipPath={`url(#${id})`}>
            {[0, 1].map((i) => (
              <g
                key={i}
                transform={`translate(${r1(x + (vertical ? 0 : i * u))} ${r1(y + (vertical ? i * u : 0))}) scale(${+(u / texture.size).toFixed(3)})`}
                // biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из skins.json
                dangerouslySetInnerHTML={{ __html: texture.svg }}
              />
            ))}
          </g>
        </>
      )}
      {lux && (
        <g
          transform={`translate(${r1(x)} ${r1(vertical ? y : y + u)})${vertical ? '' : ' rotate(-90)'} scale(${+(u / 60).toFixed(4)})`}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из skins.json
          dangerouslySetInnerHTML={{ __html: drawn(lux, id, live) }}
        />
      )}
      {rim && (
        <rect
          x={r1(x + u * 0.05)}
          y={r1(y + u * 0.05)}
          width={r1(w - u * 0.1)}
          height={r1(h - u * 0.16)}
          rx={r1(u * 0.16)}
          fill="none"
          stroke={rim}
          strokeWidth={r1(u * 0.035)}
        />
      )}
      <path
        d={
          vertical
            ? `M${r1(x + u * 0.16)} ${r1(y + u)}H${r1(x + u * 0.84)}`
            : `M${r1(x + u)} ${r1(y + u * 0.16)}V${r1(y + u * 0.84)}`
        }
        stroke={line}
        strokeWidth={r1(u * 0.045)}
      />
      {half(a, x + u / 2, y + u / 2)}
      {half(b, vertical ? x + u / 2 : x + 1.5 * u, vertical ? y + 1.5 * u : y + u / 2)}
    </>
  )
}

/** Отдельная кость стоя: рука, итоги, украшения. */
type SoloProps = { a: number; b: number; width?: number; skin?: string | undefined; live?: boolean }
export function Tile({ a, b, width = 62, skin, live = true }: SoloProps) {
  return (
    <svg width={width} height={width * 2} viewBox="-1 -1 62 124" aria-hidden="true">
      <TileShape x={0} y={0} u={60} a={a} b={b} vertical skin={skin} live={live} />
    </svg>
  )
}

function Back({ x, y, u }: { x: number; y: number; u: number }) {
  return (
    <>
      <rect x={x} y={y + 3} width={u} height={2 * u} rx={u * 0.2} fill="#0E1747" />
      <rect x={x} y={y} width={u} height={2 * u} rx={u * 0.2} fill="#fff" />
      <rect
        x={x + u * 0.12}
        y={y + u * 0.12}
        width={u * 0.76}
        height={u * 1.76}
        rx={u * 0.12}
        fill="#CB2E16"
      />
      <path d={starPath(x + u / 2, y + u, u * 0.26)} fill="#fff" />
    </>
  )
}

export function Pile() {
  return (
    <svg width="76" height="74" viewBox="0 0 76 74" aria-hidden="true">
      <g transform="rotate(-14 20 40)">
        <Back x={8} y={8} u={28} />
      </g>
      <g transform="rotate(12 56 40)">
        <Back x={40} y={8} u={28} />
      </g>
      <Back x={24} y={8} u={28} />
    </svg>
  )
}

// ---- раскладка цепочки

export type End = 'left' | 'right'
export type ChainData = { first: Pair; left: Pair[]; right: Pair[] }
type Laid = { x: number; y: number; a: number; b: number; vertical: boolean; ghost: End | null; key: string }

const U = 40
const keyOf = ([a, b]: Pair) => `${Math.max(a, b)}-${Math.min(a, b)}`

/**
 * left и right: кости от первой наружу, первое число прикладывается к цепочке. cols: ширина ряда в половинках.
 * Правое плечо идёт вправо, на краю две кости вниз, дальше влево; левое зеркально вверх.
 * Дубль стоит поперёк, на повороте вдоль.
 */
export function place({ first, left, right }: ChainData, cols: number, ghosts: End[] = []): Laid[] {
  const out: Laid[] = []
  const max = (cols * U) / 2
  const double = first[0] === first[1]
  out.push({
    x: double ? -U / 2 : -U,
    y: double ? -U : -U / 2,
    a: first[0],
    b: first[1],
    vertical: double,
    ghost: null,
    key: keyOf(first),
  })
  const edge = double ? U / 2 : U
  const arm = (list: Pair[], sign: 1 | -1, end: End) => {
    let x = sign * edge
    let y = 0
    let dx: number = sign
    let turn = 0
    const all: (Pair | null)[] = ghosts.includes(end) ? [...list, null] : list
    for (const pair of all) {
      const ghost = pair ? null : end
      const [a, b] = pair ?? [0, 0]
      const key = pair ? keyOf(pair) : `ghost-${end}`
      if (!turn && Math.abs(x + dx * 2 * U) > max - U && x * dx > 0) turn = 2
      if (turn) {
        out.push({
          x: dx > 0 ? x : x - U,
          y: sign > 0 ? y - U / 2 : y - 1.5 * U,
          a: sign > 0 ? a : b,
          b: sign > 0 ? b : a,
          vertical: true,
          ghost,
          key,
        })
        turn--
        if (turn) y += sign * 2 * U
        else {
          y += sign * U
          dx = -dx
        }
        continue
      }
      if (pair && a === b) {
        out.push({ x: dx > 0 ? x : x - U, y: y - U, a, b, vertical: true, ghost, key })
        x += dx * U
      } else {
        out.push({
          x: dx > 0 ? x : x - 2 * U,
          y: y - U / 2,
          a: dx > 0 ? a : b,
          b: dx > 0 ? b : a,
          vertical: false,
          ghost,
          key,
        })
        x += dx * 2 * U
      }
    }
  }
  arm(right, 1, 'right')
  arm(left, -1, 'left')
  return out
}

/** Цепочка сервера: слева направо, первая кость партии названа отдельно. */
export function toChain(chain: PlacedTile[], opening: string | null): ChainData | null {
  const at = Math.max(
    0,
    chain.findIndex((p) => p.tile === opening),
  )
  const first = chain[at]
  if (!first) return null
  return {
    first: [first.left, first.right],
    right: chain.slice(at + 1).map((p): Pair => [p.left, p.right]),
    left: chain
      .slice(0, at)
      .reverse()
      .map((p): Pair => [p.right, p.left]),
  }
}

type ChainProps = {
  chain: ChainData
  className: string
  cols: number
  minWidth: number
  minHeight: number
  ghosts?: End[]
  last?: string | null
  aim?: End | null
  onGhost?: (end: End) => void
  decorative?: boolean
  /** Скин кости по её названию, например «6-4». */
  skinOf?: (tile: string) => string | undefined
  children?: ReactNode
}

const size = (t: Laid): Pair => (t.vertical ? [U, 2 * U] : [2 * U, U])
const bounds = (laid: Laid[]) =>
  [
    Math.min(...laid.map((t) => t.x)),
    Math.min(...laid.map((t) => t.y)),
    Math.max(...laid.map((t) => t.x + size(t)[0])),
    Math.max(...laid.map((t) => t.y + size(t)[1])),
  ] as const

export function Chain(props: ChainProps) {
  const { chain, className, cols, minWidth, minHeight, ghosts, last, aim, onGhost, decorative, skinOf } =
    props
  const laid = place(chain, cols, ghosts)
  const [x0, y0, x1, y1] = bounds(laid)
  const w = Math.max(x1 - x0 + 20, minWidth)
  const h = Math.max(y1 - y0 + 20, minHeight)
  const viewBox = `${r1((x0 + x1) / 2 - w / 2)} ${r1((y0 + y1) / 2 - h / 2)} ${r1(w)} ${r1(h)}`
  const count = laid.filter((t) => !t.ghost).length
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: подпись приходит в aria-label
    <svg
      className={className}
      viewBox={viewBox}
      {...(decorative
        ? { 'aria-hidden': true }
        : { role: ghosts?.length ? 'group' : 'img', 'aria-label': `Цепочка на столе, костей: ${count}` })}
    >
      {laid.map((t) => {
        const [tw, th] = size(t)
        if (t.ghost) {
          const end = t.ghost
          return (
            // biome-ignore lint/a11y/useSemanticElements: внутри SVG нет обычной кнопки
            <g
              key={t.key}
              className={`ghost${aim === end ? ' aim' : ''}`}
              data-end={end}
              role="button"
              tabIndex={0}
              aria-label={end === 'left' ? 'Поставить слева' : 'Поставить справа'}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                onGhost?.(end)
              }}
            >
              <rect
                x={t.x + 3}
                y={t.y + 3}
                width={tw - 6}
                height={th - 6}
                rx="8"
                fill="#fff"
                fillOpacity=".16"
                stroke="#FFB81C"
                strokeWidth="3"
                strokeDasharray="7 5"
              />
            </g>
          )
        }
        return (
          <g key={t.key} data-tile={t.key}>
            <TileShape
              x={t.x + 0.75}
              y={t.y + 0.75}
              u={U - 1.5}
              a={t.a}
              b={t.b}
              vertical={t.vertical}
              shadow="#13237F"
              skin={skinOf?.(t.key)}
              live={last === t.key}
            />
            {last === t.key && (
              <rect
                x={t.x - 2}
                y={t.y - 2}
                width={tw + 4}
                height={th + 4}
                rx="10"
                fill="none"
                stroke="#8BE3DB"
                strokeWidth="3.5"
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}

type Area = { width: number; height: number }
type TableChainProps = Omit<ChainProps, 'className' | 'cols' | 'minWidth' | 'minHeight'> & {
  area?: Area | null
}

/** Ниже этой высоты стола обычная раскладка мельчит. */
const LOW_TABLE = 260
/** Крупнее кости на низком столе не рисуем. */
const LOW_SCALE = 0.8

/** Ширина ряда, при которой цепочка на этом столе крупнее всего. */
function bestCols(chain: ChainData, ghosts: End[] | undefined, { width, height }: Area): number {
  let best = { cols: 9, scale: 0 }
  for (const cols of [9, 11, 13, 15, 17, 19, 23, 27]) {
    const [x0, y0, x1, y1] = bounds(place(chain, cols, ghosts))
    const scale = Math.min(width / (x1 - x0 + 20), height / (y1 - y0 + 20), LOW_SCALE)
    if (scale > best.scale) best = { cols, scale }
  }
  return best.cols
}

/**
 * Стол целиком: ряд в 19 половинок на компьютере и 9 на телефоне. Лишний вариант прячет CSS.
 * На низком столе ряд подбирается под его размер, чтобы кости оставались крупными.
 */
export function TableChain({ area, ...props }: TableChainProps) {
  if (area && area.width > 0 && area.height > 0 && area.height < LOW_TABLE) {
    return (
      <Chain
        {...props}
        className="s"
        cols={bestCols(props.chain, props.ghosts, area)}
        minWidth={area.width / LOW_SCALE}
        minHeight={area.height / LOW_SCALE}
      />
    )
  }
  return (
    <>
      <Chain {...props} className="h" cols={19} minWidth={760} minHeight={400} />
      <Chain {...props} className="v" cols={9} minWidth={330} minHeight={400} />
    </>
  )
}

export function Art({ chain, cols, w, h }: { chain: ChainData; cols: number; w: number; h: number }) {
  return <Chain chain={chain} className="bd" cols={cols} minWidth={w} minHeight={h} decorative />
}

export const ART_SMALL: ChainData = {
  first: [6, 6],
  left: [
    [6, 4],
    [4, 4],
    [4, 2],
    [2, 5],
  ],
  right: [
    [6, 3],
    [3, 3],
    [3, 5],
    [5, 1],
  ],
}
export const ART_RULES: ChainData = {
  first: [6, 6],
  left: [[6, 4]],
  right: [
    [6, 3],
    [3, 3],
    [3, 5],
  ],
}
