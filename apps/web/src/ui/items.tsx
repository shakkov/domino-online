import type { ItemKind } from '@domino/contracts'
import { Tile, TileShape } from './domino.tsx'
import type { IconName } from './icons.tsx'
import { Checker, Die } from './nardy.tsx'
import { PATTERNS } from './patterns.ts'
import { boneSkin, checkerSkin, dieSkin, FELTS, frameOf, titleOf } from './skins.ts'
import { FramedAvatar } from './ui.tsx'

/** Фон, о котором эта версия страницы не знает, рисуем как «Сумерки». */
export const feltOf = (id: string | undefined) => (id && Object.hasOwn(FELTS, id) ? id : 'dusk')

/** Как называется каждый вид и какой иконкой он отмечен в кошельке. */
export const KIND: Record<ItemKind, { word: string; icon: IconName; name: (id: string) => string }> = {
  background: { word: 'Фон', icon: 'felt', name: (id) => FELTS[id] ?? 'Новый фон' },
  tile: { word: 'Кости', icon: 'tile', name: (id) => boneSkin(id).name },
  checkers: { word: 'Шашки', icon: 'play', name: (id) => checkerSkin(id).name },
  dice: { word: 'Кубики', icon: 'dice', name: (id) => dieSkin(id).name },
  frame: { word: 'Рамка', icon: 'user', name: (id) => frameOf(id)?.name ?? 'Без рамки' },
  title: { word: 'Титул', icon: 'user', name: (id) => titleOf(id) ?? 'Без титула' },
}
/** Адрес раздела магазина для каждого вида. */
export const SHELF = {
  background: '/shop',
  tile: '/shop/tile',
  checkers: '/shop/checkers',
  dice: '/shop/dice',
} as const satisfies Record<ShopKind, string>

/** Комплекты: фон, кости, шашки и кубики с одним id. Порядок показа, первые три с рамкой в подарок. */
export const SETS = {
  fire: 'Перья и искры на тёмно-красном. По костям и столу вспыхивают огоньки.',
  royal: 'Золотой металл с гравировкой. По костям и рамкам пробегает блик.',
  living: 'Ночное небо с северным сиянием. Звёзды мерцают.',
  amber: 'Тёплый тёмный камень с медовыми каплями внутри.',
  jade: 'Светлый зелёный камень с мягкими разводами.',
}
export type SetId = keyof typeof SETS
export const isSet = (id: string): id is SetId => Object.hasOwn(SETS, id)
export const SET_KINDS = ['background', 'dice', 'tile', 'checkers'] as const

/** Кости, шашка и кубик комплекта на его фоне. */
export const SetArt = ({ id, scale = 1 }: { id: SetId; scale?: number }) => (
  <div className="sart" data-felt={id} aria-hidden="true">
    <Tile a={6} b={6} width={46 * scale} skin={id} />
    <Tile a={5} b={3} width={46 * scale} skin={id} />
    <svg width={74 * scale} height={79 * scale} viewBox="0 0 64 68" aria-hidden="true">
      <Checker x={32} y={32} r={30} rival={false} skin={id} live />
    </svg>
    <svg width={66 * scale} height={72 * scale} viewBox="0 0 64 70" aria-hidden="true">
      <Die x={2} y={2} size={58} n={5} skin={id} live />
    </svg>
  </div>
)

/** «Фон «Орех»», «Кости «Мята»». */
export const fullName = ({ kind, id }: { kind: ItemKind; id: string }) => {
  const known = Object.hasOwn(KIND, kind) ? KIND[kind] : null
  return known ? `${known.word} «${known.name(id)}»` : 'Новый предмет'
}

/** Предмет сам по себе, без карточки: на шкале уровней, на дорожке сезона, в комплекте, в окне нового уровня. */
type Picture = { kind: ItemKind; id: string; avatarId?: number; scale?: number }
export function ItemPicture({ kind, id, avatarId = 0, scale = 1 }: Picture) {
  switch (kind) {
    case 'background':
      return <FeltThumb id={id} />
    case 'tile':
      return <Tile a={6} b={5} width={28 * scale} skin={id} />
    case 'checkers':
      return (
        <svg width={56 * scale} height={60 * scale} viewBox="0 0 64 68" aria-hidden="true">
          <Checker x={32} y={32} r={30} rival={false} skin={id} live />
        </svg>
      )
    case 'dice':
      return (
        <svg width={56 * scale} height={62 * scale} viewBox="0 0 64 70" aria-hidden="true">
          <Die x={2} y={2} size={58} n={5} skin={id} live />
        </svg>
      )
    case 'frame':
      return <FramedAvatar id={avatarId} frame={id} size={56 * scale} />
    case 'title':
      return <b className="tt">{KIND.title.name(id)}</b>
  }
}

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

const PICTURES = {
  tile: (id: string) => (
    <>
      <TileShape x={48} y={17} u={28} a={6} b={5} vertical skin={id} live />
      <TileShape x={84} y={17} u={28} a={4} b={3} vertical skin={id} live />
    </>
  ),
  checkers: (id: string) => (
    <>
      <Checker x={55} y={45} r={24} rival={false} skin={id} live />
      <Checker x={108} y={45} r={24} rival skin={id} live />
    </>
  ),
  dice: (id: string) => (
    <>
      <Die x={33} y={22} size={42} n={5} skin={id} live />
      <Die x={86} y={22} size={42} n={6} rival skin={id} live />
    </>
  ),
}
/** Виды, которые продаются в магазине. */
export type ShopKind = 'background' | keyof typeof PICTURES

/** Картинка предмета в карточке магазина. */
export const ItemThumb = ({ kind, id }: { kind: ShopKind; id: string }) =>
  kind === 'background' ? (
    <FeltThumb id={id} />
  ) : (
    <span className="ft" data-felt="dusk">
      <svg viewBox="0 0 160 92" aria-hidden="true">
        <rect x="10" y="10" width="140" height="72" rx="9" style={{ fill: 'var(--gf)' }} />
        {PICTURES[kind](id)}
      </svg>
    </span>
  )
