import type { ReactNode } from 'react'
import { TileShape } from './domino.tsx'
import { BoardPicture, Checker, Die } from './nardy.tsx'

/** Знак и картинки бренда из design/reference.js. Числа менять нельзя: по ним сверяется макет. */

/** Знак «Пара». Цвета задней грани берутся из переменных .logo в ui.css: свои для светлого фона и для стола. */
export function Mark() {
  return (
    <svg width="40" height="40" viewBox="0 0 64 64" aria-hidden="true">
      <g transform="rotate(-9 20 21)">
        <rect x="3" y="4" width="34" height="34" rx="9" fill="var(--lb)" />
        <circle cx="12.5" cy="13.5" r="3.8" fill="var(--lp)" />
        <circle cx="23.5" cy="24.5" r="3.8" fill="var(--lp)" />
      </g>
      <g transform="rotate(8 45 45)">
        <rect x="25.5" y="25.5" width="38" height="38" rx="10.5" fill="var(--lo)" />
        <rect x="28" y="28" width="33" height="33" rx="8.5" fill="#CB2E16" />
        <circle cx="38" cy="38" r="3.8" fill="#fff" />
        <circle cx="51" cy="51" r="3.8" fill="#fff" />
      </g>
    </svg>
  )
}

/** Шашки на картинках: больше нуля белые, меньше нуля красные. Номера пунктов от 0 до 24. */
const DEMO = [0, 0, -1, -1, -1, 1, 0, -2, 1, -1, 2, -1, -4, 0, 1, 0, -1, 2, 0, 1, -1, 2, 0, -2, 5]

const at = (x: number, y: number, angle: number, scale?: number) =>
  `translate(${x} ${y}) rotate(${angle})${scale ? ` scale(${scale})` : ''}`

type Placed = [x: number, y: number, angle: number, a: number, b: number, vertical: boolean]
const TRAIL: Placed[] = [
  [66, 250, -6, 2, 5, true],
  [74, 404, -2, 5, 5, true],
  [96, 558, 4, 5, 3, true],
  [232, 622, 7, 3, 3, false],
  [384, 642, 7, 3, 6, false],
  [536, 661, 7, 6, 1, false],
]

/** Доска и цепочка домино: экраны входа. */
export const Scene = () => (
  <svg className="bd" viewBox="0 0 900 760" aria-hidden="true">
    <g transform={at(120, 70, 7, 0.86)}>
      <BoardPicture pos={DEMO} dice={[4, 4]} />
    </g>
    {TRAIL.map(([x, y, angle, a, b, vertical]) => (
      <g key={y} transform={at(x, y, angle)}>
        <TileShape x={vertical ? -37 : -74} y={vertical ? -74 : -37} u={74} a={a} b={b} vertical={vertical} />
      </g>
    ))}
  </svg>
)

const Door = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 640 420" aria-hidden="true">
    {children}
  </svg>
)

export const DoorDomino = () => (
  <Door>
    <g transform={at(186, 112, -6, 0.78)}>
      <TileShape x={-104} y={-52} u={104} a={4} b={6} vertical={false} />
      <TileShape x={110} y={-104} u={104} a={6} b={6} vertical />
      <TileShape x={220} y={-52} u={104} a={6} b={3} vertical={false} />
      <TileShape x={324} y={58} u={104} a={3} b={5} vertical />
      <TileShape x={214} y={272} u={104} a={1} b={5} vertical={false} />
      <TileShape x={-104} y={58} u={104} a={4} b={2} vertical />
    </g>
  </Door>
)

export const DoorNardy = () => (
  <Door>
    <g transform={at(62, 6, 3, 0.56)}>
      <BoardPicture pos={DEMO} dice={[6, 6]} />
    </g>
  </Door>
)

/** Красная грань с номером шага. */
export const StepFace = ({ n }: { n: number }) => (
  <svg width="60" height="66" viewBox="0 0 60 66" aria-hidden="true">
    <Die x={0} y={0} size={58} n={n} rival />
  </svg>
)

/** Кости, шашки и кубик вместе. */
export const BothGames = () => (
  <svg
    style={{ width: '100%', height: 'auto', background: 'var(--table)', borderRadius: 28 }}
    viewBox="-10 -6 400 212"
    aria-hidden="true"
  >
    <g transform={at(70, 100, -10)}>
      <TileShape x={-38} y={-76} u={76} a={6} b={6} vertical />
    </g>
    <g transform={at(168, 100, 6)}>
      <TileShape x={-38} y={-76} u={76} a={4} b={1} vertical />
    </g>
    <Checker x={262} y={62} r={38} rival={false} />
    <Checker x={334} y={96} r={38} rival />
    <g transform={at(262, 146, -12)}>
      <Die x={-30} y={-30} size={60} n={5} />
    </g>
  </svg>
)

/** Пустой список партий: дубль и шашка. */
export const NoMatchesArt = ({ tile, checker }: { tile: number; checker: number }) => (
  <div className="row" style={{ gap: 10 }} aria-hidden="true">
    <svg width={tile} height={tile * 2} viewBox="-1 -1 62 124" aria-hidden="true">
      <TileShape x={0} y={0} u={60} a={6} b={6} vertical />
    </svg>
    <svg width={checker} height={checker + 4} viewBox="0 0 64 68" aria-hidden="true">
      <Checker x={32} y={32} r={30} rival />
    </svg>
  </div>
)
