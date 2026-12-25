import type { Shop as ShopData, ShopItem } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearch } from '@tanstack/react-router'
import { type ReactNode, useRef, useState } from 'react'
import { Cost, CostNote, useCost } from '../features/coins/Cost.tsx'
import { BuyDialog } from '../features/shop/BuyDialog.tsx'
import { Shelves } from '../features/shop/ItemCards.tsx'
import { sameItem, setFrame, setItems, useEquip, useGoal } from '../features/shop/purchase.ts'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { coins, coinsLack, lowerFirst, money, monthName, reducedMotion } from '../lib/format.ts'
import { SHOP } from '../lib/samples.ts'
import { useSettings } from '../lib/settings.ts'
import { type ChainData, TableChain, Tile } from '../ui/domino.tsx'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import {
  FeltThumb,
  feltOf,
  ItemPicture,
  isSet,
  KIND,
  SETS,
  SetArt,
  type SetId,
  SHELF,
  type ShopKind,
} from '../ui/items.tsx'
import { Board, MIDDLE } from '../ui/nardy.tsx'
import { Shell } from '../ui/Shell.tsx'
import { RARITY, seasonName, themeOf } from '../ui/season.tsx'
import { Bar, Button, Coin, FramedAvatar, Level, LoadError, PlusMark, Steps, SubTabs } from '../ui/ui.tsx'
import { NotFound } from './errors.tsx'

const TABS = [
  { to: SHELF.background, label: 'Фоны' },
  { to: SHELF.tile, label: 'Кости' },
  { to: SHELF.checkers, label: 'Шашки' },
  { to: SHELF.dice, label: 'Кубики' },
  { to: '/shop/sets', label: 'Комплекты' },
] as const

const CHAIN: ChainData = {
  first: [6, 6],
  left: [
    [6, 4],
    [4, 4],
    [4, 2],
  ],
  right: [
    [6, 3],
    [3, 3],
    [3, 5],
    [5, 1],
  ],
}
const HAND = [
  [2, 1],
  [1, 1],
  [6, 0],
  [5, 5],
  [4, 0],
] as const

/** Данные магазина или сообщение, почему их нет. */
function Loaded({ children }: { children: (shop: ShopData) => ReactNode }) {
  const shop = useQuery(queries.shop)
  // Баланс, сундуки и цены в деньгах приходят отдельно: без них карточки меняли бы высоту на глазах.
  const rest = [useQuery(queries.me), useQuery(queries.coins), useQuery(queries.chests)]
  if (shop.data && !rest.some((q) => q.isPending)) return children(shop.data)
  if (shop.isError) return <LoadError text={textOf(shop.error)} onRetry={() => shop.refetch()} />
  return <Ghost>{children(shop.data ?? SHOP)}</Ghost>
}

function Page({
  at,
  children,
}: {
  at: (typeof TABS)[number]['to']
  children: (shop: ShopData) => ReactNode
}) {
  return (
    <Shell section="shop">
      <main className="main">
        <div className="row sp wrap">
          <h1>Магазин</h1>
          <Link className="b sec" to="/shop/looks">
            <Icon name="felt" size={20} />
            Мои наборы
          </Link>
        </div>
        <SubTabs label="Разделы магазина" at={at} tabs={TABS} />
        <Loaded>{children}</Loaded>
      </main>
    </Shell>
  )
}

export function Shop({ kind }: { kind: ShopKind }) {
  const { item } = useSearch({ strict: false })
  return (
    <Page at={SHELF[kind]}>
      {(shop) => <Section key={`${kind}:${item}`} shop={shop} kind={kind} first={item} />}
    </Page>
  )
}

const FELT = {
  equipped: 'Этот фон вы видите в партиях. У соперника свой.',
  owned: 'Фон ваш, для домино и нард. Соперник его не увидит.',
  forever: 'Фон ваш навсегда, для домино и нард.',
  set: 'Поставить на стол',
  isSet: 'Уже на столе',
  tag: 'На столе',
}
const SKIN = {
  equipped: 'Вы играете с этим скином. Соперник тоже его видит.',
  owned: 'Скин ваш. Поставьте его, и соперник тоже его увидит.',
  forever: 'Скин ваш навсегда, его увидит и соперник.',
  set: 'Поставить',
  isSet: 'Уже стоит',
  tag: 'Стоит',
}
const wordsOf = (kind: ShopKind) => (kind === 'background' ? FELT : SKIN)

type Section = { shop: ShopData; kind: ShopKind; first?: string | undefined }
function Section({ shop, kind, first }: Section) {
  const me = useQuery(queries.me).data
  const [picked, setPicked] = useState<string | null>(first ?? null)
  const [buying, setBuying] = useState<{ id: string; price: number; balance: number } | null>(null)
  const preview = useRef<HTMLElement>(null)
  const balance = me?.balance ?? 0
  const level = me?.level ?? 1
  const items = shop.items.filter((i) => i.kind === kind)
  const equipped = shop.equipped[kind]
  const item = items.find((i) => i.id === picked) ?? items.find((i) => i.id === equipped)
  if (!item) return null
  const stateOf = (i: ShopItem): FactState => {
    if (i.id === equipped) return 'equipped'
    if (i.owned) return 'owned'
    if (i.rarity) return 'chest'
    if (i.plus || i.month) return 'plus'
    if (i.step) return 'season'
    if (i.price === null) return 'level'
    if (balance >= i.price) return me?.coinDebt ? 'debt' : 'buy'
    return sameItem(shop.goal, i) ? 'goal' : 'short'
  }
  // Все описания раздела лежат невидимыми под настоящим: карточка держит самую большую высоту и не прыгает.
  const sizes = items.flatMap((i): [ShopItem, FactState][] => {
    const state = stateOf(i)
    return state === 'short'
      ? [
          [i, state],
          [i, 'goal'],
        ]
      : [[i, state]]
  })
  const buy = () => setBuying({ id: item.id, price: item.price ?? 0, balance })
  return (
    <div className="fsh">
      <section
        className="fpv"
        data-felt={feltOf(kind === 'background' ? item.id : shop.equipped.background)}
        aria-label={`Предпросмотр: ${KIND[kind].name(item.id)}`}
        ref={preview}
      >
        <Preview shop={shop} kind={kind} id={item.id} />
      </section>
      <div className="col" style={{ gap: 20 }}>
        <section className="fac" aria-live="polite">
          {sizes.map(([i, state]) => (
            <div key={`${i.id}:${state}`} className="fact size" aria-hidden="true" inert>
              <Fact item={i} state={state} balance={balance} level={level} />
            </div>
          ))}
          <div className="fact">
            <Fact item={item} state={stateOf(item)} balance={balance} level={level} onBuy={buy} />
          </div>
        </section>
        <Shelves
          shop={shop}
          kind={kind}
          shown={item.id}
          avatarId={me?.avatarId ?? 0}
          onPick={(next) => {
            setPicked(next)
            preview.current?.scrollIntoView({
              block: 'nearest',
              behavior: reducedMotion() ? 'auto' : 'smooth',
            })
          }}
        />
      </div>
      {buying && <BuyDialog kind={kind} {...buying} onClose={() => setBuying(null)} />}
    </div>
  )
}

type FactState =
  'equipped' | 'owned' | 'buy' | 'debt' | 'short' | 'goal' | 'level' | 'season' | 'chest' | 'plus'
type FactProps = { item: ShopItem; state: FactState; balance: number; level: number; onBuy?: () => void }

/** Что можно сделать с предметом: поставить, купить, копить или дорасти до него. */
function Fact({ item, state, balance, level, onBuy }: FactProps) {
  const equip = useEquip()
  const goal = useGoal()
  const chest = useQuery(queries.chests).data?.next
  const kind = item.kind as ShopKind
  const words = wordsOf(kind)
  const cost = useCost()
  const price = item.price ?? 0
  const left = price - balance
  return (
    <>
      <div className="row sp wrap">
        <h2>{KIND[kind].name(item.id)}</h2>
        {state === 'equipped' ? (
          <span className="tag w">
            <Icon name="check" size={16} />
            {words.tag}
          </span>
        ) : (
          <Price item={item} />
        )}
      </div>
      {state === 'equipped' && <p className="mute">{words.equipped}</p>}
      {state === 'owned' && <p className="mute">{words.owned}</p>}
      {(state === 'buy' || state === 'debt') && (
        <p className="mute">
          Останется {coins(-left)}. {words.forever}
        </p>
      )}
      {state === 'short' && (
        <p>
          Не хватает {coinsLack(left)}, на счёте {money(balance)}.
        </p>
      )}
      {state === 'goal' && (
        <div className="goal">
          <div className="row sp">
            <b>
              <Icon name="flag" size={20} />
              Ваша цель
            </b>
            <span className="num sm">
              {money(balance)} из {money(price)}
            </span>
          </div>
          <Bar value={balance} max={price} label="Накоплено" />
          <p>
            Осталось <b className="num">{money(left)}</b>
          </p>
        </div>
      )}
      {state === 'level' && (
        <>
          <p>Не продаётся. Дают за {item.level}-й уровень.</p>
          <div className="row" style={{ gap: 12 }}>
            <Level n={level} size={40} />
            <span style={{ flex: 1 }}>
              <Bar value={level} max={item.level ?? 1} label="Уровень" />
              <span className="sm mute">Сейчас {level}-й уровень</span>
            </span>
          </div>
        </>
      )}
      {state === 'season' && <SeasonGift item={item} />}
      {state === 'plus' && <p>{plusText(item)}</p>}
      {state === 'chest' && item.rarity && (
        <p>
          Этот скин не продаётся. Это {lowerFirst(RARITY[item.rarity])} скин из бесплатного сундука, сундук
          дают за каждый уровень.
        </p>
      )}
      <div className="do">
        {state === 'equipped' && (
          <button type="button" className="b big full" disabled>
            {words.isSet}
          </button>
        )}
        {state === 'owned' && (
          <Button className="big full" onClick={() => equip.mutate({ kind, id: item.id })}>
            {words.set}
          </Button>
        )}
        {state === 'buy' && (
          <Button className="big full" onClick={onBuy}>
            Купить за {money(price)}
          </Button>
        )}
        {state === 'debt' && (
          <Link className="b big full" to="/wallet">
            Сначала погасите долг
          </Link>
        )}
        {state === 'short' && (
          <>
            <Button
              className="big full"
              busy={goal.isPending}
              busyLabel="Копить на это"
              onClick={() => goal.mutate(item)}
            >
              Копить на это
            </Button>
            <Link className="b out full" to="/wallet">
              {cost ? 'Купить монеты' : 'Где взять монеты'}
            </Link>
          </>
        )}
        {state === 'goal' && (
          <>
            <Link className="b big full" to="/quests">
              К заданиям
            </Link>
            <Button className="out full" busy={goal.isPending} onClick={() => goal.mutate(null)}>
              Больше не копить
            </Button>
          </>
        )}
        {state === 'level' && (
          <Link className="b sec white big full" to="/profile/levels">
            Как получить уровень
          </Link>
        )}
        {state === 'season' && (
          <Link className="b sec white big full" to="/season">
            К сезону
          </Link>
        )}
        {state === 'plus' && (
          <Link className="b sec white big full" to="/plus">
            О подписке
          </Link>
        )}
        {state === 'chest' &&
          (chest ? (
            <Link className="b big full" to="/chest">
              Открыть сундук
            </Link>
          ) : (
            <Link className="b sec white big full" to="/profile/levels">
              Как получить уровень
            </Link>
          ))}
        {!item.owned && item.price ? <CostNote /> : null}
        {isSet(item.id) && (
          <Link className="row stl2" to="/shop/sets/$id" params={{ id: item.id }}>
            Часть комплекта «{KIND[kind].name(item.id)}»
            <Icon name="back" size={18} />
          </Link>
        )}
      </div>
    </>
  )
}

function plusText({ step, month }: ShopItem) {
  const keep = 'После окончания подписки остаётся у вас.'
  if (!month) return `Награда второй дорожки сезона, шаг ${step}. Она открыта с подпиской. ${keep}`
  const name = lowerFirst(monthName(month))
  return `Скин месяца, ${name}. Его получают все, у кого в этом месяце есть подписка. ${keep}`
}

/** Скин за шаг сезона: сколько осталось пройти, а после конца сезона только где его давали. */
function SeasonGift({ item }: { item: ShopItem }) {
  const season = useQuery(queries.season).data
  const need = item.step ?? 1
  const now = season?.id === item.season ? season : null
  const name = now ? seasonName(now) : themeOf(item.season)
  return (
    <>
      <p>
        Не продаётся. {now || !season ? 'Дают' : 'Давали'} за {need}-й шаг сезона{name && ` «${name}»`}.
      </p>
      {now && (
        <div>
          <Bar value={now.step} max={need} label="Шаги сезона" />
          <span className="sm mute">
            Пройдено шагов: {now.step} из {now.steps.length}
          </span>
        </div>
      )}
    </>
  )
}

function Price({ item }: { item: ShopItem }) {
  if (item.price === 0) return <span className="tag n">Бесплатно</span>
  if (item.owned) return <span className="tag n">{item.price === null ? 'Получен' : 'Куплен'}</span>
  if (item.price)
    return (
      <span className="prm">
        <span className="num" style={{ fontSize: 22 }}>
          <Coin size={26}>{money(item.price)}</Coin>
        </span>
        <Cost coins={item.price} />
      </span>
    )
  if (item.plus || item.month)
    return (
      <span className="tag s">
        <PlusMark size={16} plain />С подпиской
      </span>
    )
  return (
    <span className="tag s">
      <Icon name="lock" size={16} />
      {item.rarity ? 'Из сундука' : item.step ? 'За сезон' : 'За уровень'}
    </span>
  )
}

/** Предмет на настоящем столе, рядом со всем, что игрок уже выбрал. */
function Preview({ shop, kind, id }: { shop: ShopData; kind: ShopKind; id: string }) {
  const game = useSettings((s) => s.game)
  const look = { ...shop.equipped, [kind]: id }
  const nardy = kind === 'background' ? game === 'nardy' : kind !== 'tile'
  const side = { checkers: look.checkers, dice: look.dice }
  return (
    <>
      {kind === 'background' && <GameSwitch />}
      {nardy ? (
        <div className="nb">
          <div className="ch">
            <Board
              pos={MIDDLE}
              off={[0, 0]}
              {...(kind === 'dice'
                ? { first: [6, 4] as [number, number] }
                : { dice: { values: [6, 4], used: [], rival: false } })}
              skins={{ mine: side, rival: side }}
              label="Доска для нард"
            />
          </div>
        </div>
      ) : (
        <>
          <div className="tbl">
            <div className="ch">
              <TableChain chain={CHAIN} last="5-1" skinOf={() => look.tile} />
            </div>
          </div>
          <div className="fh" aria-hidden="true">
            {HAND.map(([a, b]) => (
              <Tile key={`${a}${b}`} a={a} b={b} skin={look.tile} />
            ))}
          </div>
        </>
      )}
    </>
  )
}

// ---- комплекты

export function Sets() {
  const me = useQuery(queries.me).data
  return (
    <Page at="/shop/sets">
      {({ items }) => (
        <>
          <div className="col" style={{ gap: 6 }}>
            <h2>Комплекты</h2>
            <p className="mute">
              Фон, кости, шашки и кубики в одном стиле. Предметы покупают по одному, в любом порядке.
            </p>
            <CostNote />
          </div>
          <ul className="sets">
            {(Object.keys(SETS) as SetId[]).map((id) => {
              const parts = setItems(items, id)
              const frame = setFrame(items, id)
              const owned = parts.filter((i) => i.owned).length
              if (!parts.length) return null
              return (
                <li key={id} className={frame ? 'big' : ''}>
                  <Link to="/shop/sets/$id" params={{ id }}>
                    <SetArt id={id} scale={frame ? 1.15 : 1} />
                    <div className="stx">
                      <div className="row sp">
                        <h3>{KIND.background.name(id)}</h3>
                        {frame && <FramedAvatar id={me?.avatarId ?? 0} frame={id} size={48} />}
                      </div>
                      <p className="num row" style={{ gap: 6 }}>
                        {parts.length} предмета по <Coin size={20}>{money(parts[0]?.price ?? 0)}</Coin>
                        <Cost coins={parts[0]?.price ?? 0} />
                      </p>
                      <div className="row sp">
                        <span className="sm num">
                          Собрано {owned} из {parts.length}
                        </span>
                        <Steps value={owned} max={parts.length} label="Собрано" />
                      </div>
                      {frame && <p className="sm mute">За полный комплект рамка «{KIND.frame.name(id)}»</p>}
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Page>
  )
}

export function SetPage() {
  const { id = '' } = useParams({ strict: false })
  if (!isSet(id)) return <NotFound />
  return (
    <Shell section="shop">
      <main className="main">
        <Link to="/shop/sets" className="row" style={{ gap: 6, minHeight: 44 }}>
          <Icon name="back" size={20} />
          Все комплекты
        </Link>
        <section className="sone" data-felt={id}>
          <div className="col" style={{ gap: 10 }}>
            <h1>{KIND.background.name(id)}</h1>
            <p>{SETS[id]}</p>
          </div>
          <SetArt id={id} scale={1.5} />
        </section>
        <Loaded>{(shop) => <SetParts id={id} shop={shop} />}</Loaded>
      </main>
    </Shell>
  )
}

function SetParts({ id, shop }: { id: SetId; shop: ShopData }) {
  const me = useQuery(queries.me).data
  const equip = useEquip()
  const parts = setItems(shop.items, id)
  const frame = setFrame(shop.items, id)
  const owned = parts.filter((i) => i.owned).length
  const name = KIND.background.name(id)
  const worn = shop.equipped.frame === id
  return (
    <div className="two">
      <section className="col">
        <h2>Предметы</h2>
        <ul className="sit4">
          {parts.map((item) => {
            const kind = item.kind as ShopKind
            const { word } = KIND[kind]
            return (
              <li key={item.kind}>
                {item.kind === 'background' ? <FeltThumb id={id} /> : <ItemPicture {...item} />}
                <b>{word}</b>
                {item.owned ? (
                  <span className="tag w">
                    <Icon name="check" size={16} />
                    Куплен
                  </span>
                ) : (
                  <>
                    <span className="prm">
                      <Coin size={20}>{money(item.price ?? 0)}</Coin>
                      <Cost coins={item.price} />
                    </span>
                    <Link
                      className="b sec"
                      to={SHELF[kind]}
                      search={{ item: id }}
                      aria-label={`Смотреть: ${word}`}
                    >
                      Смотреть
                    </Link>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      </section>
      {frame && (
        <section className="panel sfr">
          <FramedAvatar id={me?.avatarId ?? 0} frame={id} size={132} />
          <h2>Рамка «{name}»</h2>
          <p className="mute">
            {frame.owned
              ? 'Комплект собран, рамка ваша. Её видят соперники.'
              : 'Не продаётся. Её получает тот, кто собрал все четыре предмета.'}
          </p>
          <div className="row" style={{ gap: 12 }}>
            <b className="num">
              Собрано {owned} из {parts.length}
            </b>
            <Steps value={owned} max={parts.length} label="Собрано" />
          </div>
          {owned < parts.length && <CostNote />}
          {frame.owned && (
            <Button className="full" disabled={worn} onClick={() => equip.mutate({ kind: 'frame', id })}>
              {worn ? 'Рамка уже стоит' : 'Поставить рамку'}
            </Button>
          )}
        </section>
      )}
    </div>
  )
}
