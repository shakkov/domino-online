import { TileShape } from './domino.tsx'
import { Checker } from './nardy.tsx'
import { PATTERNS } from './patterns.ts'

/** Названия фонов. Цвета лежат в ui.css под [data-felt], цены знает сервер. */
const NAMES: Record<string, string> = {
  dusk: 'Сумерки',
  cobalt: 'Кобальт',
  felt: 'Сукно',
  asphalt: 'Асфальт',
  walnut: 'Орех',
  plum: 'Слива',
  sea: 'Море',
  carpet: 'Ковёр',
}
/** Фон, о котором эта версия страницы не знает, рисуем как «Сумерки». */
export const feltOf = (id: string | undefined) => (id && Object.hasOwn(NAMES, id) ? id : 'dusk')
export const feltName = (id: string) => NAMES[id] ?? 'Новый фон'

/** Один раз на страницу. display: none нельзя: браузер перестанет рисовать узоры. */
export const FeltPatterns = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
    {/* biome-ignore lint/security/noDangerouslySetInnerHtml: постоянная строка из макета */}
    <defs dangerouslySetInnerHTML={{ __html: PATTERNS }} />
  </svg>
)

export const FeltThumb = ({ id }: { id: string }) => (
  <span className="ft" data-felt={feltOf(id)}>
    <svg viewBox="0 0 160 92" aria-hidden="true">
      <rect x="10" y="10" width="140" height="72" rx="9" style={{ fill: 'var(--gr)' }} />
      <rect x="15" y="15" width="130" height="62" rx="6" style={{ fill: 'var(--gf)' }} />
      <rect x="15" y="15" width="130" height="62" rx="6" style={{ fill: 'var(--gp)' }} />
      <TileShape x={24} y={33} u={28} a={5} b={3} vertical={false} />
      <Checker x={103} y={46} r={14} rival={false} />
      <Checker x={128} y={46} r={14} rival />
    </svg>
  </span>
)
