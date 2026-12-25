import { type ChestOdds, type ChestOpened, type Chests, MAX_LEVEL, type Rarity } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useHoldToasts } from '../features/progress/rewards.ts'
import { openChest } from '../features/shop/chest.ts'
import { useEquip } from '../features/shop/purchase.ts'
import { queries } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { money } from '../lib/format.ts'
import { CHESTS } from '../lib/samples.ts'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { fullName, ItemPicture } from '../ui/items.tsx'
import { ChestArt, RARITY } from '../ui/season.tsx'
import { Alert, Button, CoinIcon, LoadError, Stage } from '../ui/ui.tsx'

/** Сундук за уровень: шансы, крышка, приз. */
export function Chest() {
  const navigate = useNavigate()
  const chests = useQuery(queries.chests)
  const [won, setWon] = useState<ChestOpened['result'] | null>(null)
  const open = useMutation({ mutationFn: openChest, onSuccess: setWon })
  // Уведомления о наградах закрыли бы приз: они подождут до ухода со страницы.
  useHoldToasts(true)
  return (
    <Stage className="cht beside" onClose={() => navigate({ to: '/lobby' })}>
      {won ? (
        <Won result={won} left={chests.data?.count ?? 0} onNext={() => setWon(null)} />
      ) : chests.data?.next ? (
        <Closed
          {...chests.data.next}
          busy={open.isPending}
          failed={open.isError}
          onOpen={() => open.mutate(chests.data.next?.id ?? '')}
        />
      ) : chests.data?.count === 0 ? (
        <Empty />
      ) : chests.isError ? (
        <LoadError text={textOf(chests.error)} onRetry={() => chests.refetch()} />
      ) : (
        CHESTS.next && (
          <Ghost>
            <Closed {...CHESTS.next} busy={false} failed={false} onOpen={() => {}} />
          </Ghost>
        )
      )}
    </Stage>
  )
}

type Closed = NonNullable<Chests['next']> & { busy: boolean; failed: boolean; onOpen: () => void }
function Closed({ level, odds, busy, failed, onOpen }: Closed) {
  const sure = odds.every((o) => o.kind === 'skin')
  return (
    <>
      <ChestArt size={200} className={busy ? 'shake' : ''} />
      <h1>
        Сундук за <span style={{ whiteSpace: 'nowrap' }}>{level}-й</span> уровень
      </h1>
      <p className="mute">
        {sure
          ? 'Каждый пятый уровень внутри точно скин.'
          : 'Бесплатно. Внутри один приз, повторов не бывает.'}
      </p>
      {failed && <Alert>Не удалось открыть. Сундук на месте, попробуйте позже</Alert>}
      <Button className="big" busy={busy} busyLabel="Открываем" onClick={onOpen}>
        Открыть
      </Button>
      <section className="odp">
        <h2>Ваши шансы</h2>
        <ul className="odds">
          {odds.map((one) => (
            <Odd key={one.kind === 'coins' ? one.amount : one.rarity} one={one} />
          ))}
        </ul>
      </section>
    </>
  )
}

/** Примеры скинов рядом с шансом. */
const SAMPLES = {
  common: [
    { kind: 'tile', id: 'peach' },
    { kind: 'checkers', id: 'dots' },
  ],
  rare: [
    { kind: 'tile', id: 'forest' },
    { kind: 'dice', id: 'moon' },
  ],
  special: [
    { kind: 'tile', id: 'malachite' },
    { kind: 'checkers', id: 'cup' },
  ],
} as const satisfies Record<Rarity, object>

const Odd = ({ one }: { one: ChestOdds }) => (
  <li>
    <span className="op" aria-hidden="true">
      {one.kind === 'coins' ? (
        <CoinIcon size={34} />
      ) : (
        SAMPLES[one.rarity].map((s) => <ItemPicture key={s.kind} {...s} scale={0.65} />)
      )}
    </span>
    <span>
      {one.kind === 'coins' ? (
        <b>{money(one.amount)} монет</b>
      ) : (
        <>
          <b>{RARITY[one.rarity]} скин</b>
          <span className="sm">
            Осталось {one.left} из {one.total}
          </span>
        </>
      )}
    </span>
    <b className="num">{one.percent}%</b>
  </li>
)

function Won({ result, left, onNext }: { result: ChestOpened['result']; left: number; onNext: () => void }) {
  const me = useQuery(queries.me).data
  const equip = useEquip()
  const skin = result.kind === 'skin' ? result.item : null
  const worn = skin !== null && me?.equipped[skin.kind] === skin.id
  const next = left > 0 && (
    <button type="button" className={skin && !worn ? 'b out lt2' : 'b big'} onClick={onNext}>
      Открыть следующий, ещё {left}
    </button>
  )
  return (
    <>
      <div className="won">
        <span className="wi">
          {skin ? (
            <ItemPicture {...skin} scale={skin.kind === 'tile' ? 3.6 : 2.3} />
          ) : (
            <CoinIcon size={110} />
          )}
        </span>
        <ChestArt size={180} open />
      </div>
      {result.kind === 'skin' && <p className="tag s">{RARITY[result.rarity]} скин</p>}
      <div role="status">
        <h1>{result.kind === 'skin' ? fullName(result.item) : `+${money(result.amount)} монет`}</h1>
      </div>
      <p className="mute">
        {skin ? 'Теперь они ваши навсегда.' : `Теперь на счёте ${money(me?.balance ?? 0)}.`}
      </p>
      <div className="row wrap">
        {skin &&
          (worn ? (
            <span className="tag w">
              <Icon name="check" size={16} />
              Уже стоят
            </span>
          ) : (
            <button type="button" className="b big" onClick={() => equip.mutate(skin)}>
              Поставить
            </button>
          ))}
        {next}
        <Link className={!skin && !next ? 'b big' : 'b out lt2'} to="/lobby">
          В лобби
        </Link>
      </div>
    </>
  )
}

function Empty() {
  const level = useQuery(queries.me).data?.level ?? 1
  return (
    <>
      <ChestArt size={200} />
      <h1>Сундуков пока нет</h1>
      <p className="mute">
        {level < MAX_LEVEL
          ? `Следующий будет за ${level + 1}-й уровень. Он бесплатный.`
          : 'Вы открыли их все, до последнего уровня.'}
      </p>
      <Link className="b big" to="/profile/levels">
        К уровням
      </Link>
    </>
  )
}
