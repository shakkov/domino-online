import { type Equipped, ITEM_KINDS, LOOK_SETS, type LookSet, type LookSets } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { worn } from '../features/shop/purchase.ts'
import { api, failureOf, queries, queryClient } from '../lib/api.ts'
import { textOf } from '../lib/errors.ts'
import { plural } from '../lib/format.ts'
import { plusSeen } from '../lib/session.ts'
import { toast } from '../lib/toast.ts'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon } from '../ui/icons.tsx'
import { feltOf, ItemPicture } from '../ui/items.tsx'
import { Shell } from '../ui/Shell.tsx'
import {
  Alert,
  BackLink,
  Button,
  Dialog,
  DialogHead,
  Field,
  focusInvalid,
  LoadError,
  PlusMark,
} from '../ui/ui.tsx'

const NAME_MAX = 24
const same = (a: Equipped, b: Equipped) => ITEM_KINDS.every((kind) => a[kind] === b[kind])
const store = (looks: LookSets) => {
  queryClient.setQueryData(queries.looks.queryKey, looks)
  void queryClient.invalidateQueries({ queryKey: queries.plus.queryKey })
}

export function Looks() {
  const { data, isError, error, refetch } = useQuery(queries.looks)
  const plus = useQuery(queries.me).data?.plus.active ?? plusSeen.get()
  return (
    <Shell section="shop">
      <main className="main">
        <BackLink to="/shop">Магазин</BackLink>
        <div className="col" style={{ gap: 6 }}>
          <h1>Мои наборы</h1>
          <p className="mute">
            Набор запоминает фон, кости, шашки, кубики, рамку и титул. Меняйте всё одним нажатием.
          </p>
        </div>
        {data ? (
          <List {...data} />
        ) : isError ? (
          <LoadError text={textOf(error)} onRetry={() => refetch()} />
        ) : (
          <Ghost>
            <List sets={[]} limit={plus ? LOOK_SETS.plus : LOOK_SETS.free} />
          </Ghost>
        )}
      </main>
    </Shell>
  )
}

type Asking = { what: 'save' } | { what: 'rename' | 'remove'; set: LookSet }

function List({ sets, limit }: LookSets) {
  const equipped = useQuery(queries.me).data?.equipped
  const [asking, setAsking] = useState<Asking | null>(null)
  const close = () => setAsking(null)
  const known = equipped && sets.some((s) => same(s.items, equipped))
  const free = Math.max(0, limit - sets.length)
  const more = LOOK_SETS.plus - Math.max(limit, sets.length)
  return (
    <>
      <ul className="lks">
        {sets.map((set, i) => (
          <Card
            key={set.id}
            set={set}
            on={equipped !== undefined && same(set.items, equipped)}
            locked={i >= limit}
            onAsk={(what) => setAsking({ what, set })}
          />
        ))}
        {free > 0 && (
          <li className="new">
            {known ? (
              <span className="mute">Поменяйте вид в магазине, и сюда можно будет сохранить новый набор</span>
            ) : (
              <button type="button" onClick={() => setAsking({ what: 'save' })}>
                <Icon name="plus" size={28} />
                <b>Сохранить нынешний вид</b>
              </button>
            )}
          </li>
        )}
        {Array.from({ length: Math.max(0, free - 1) }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: места одинаковые
          <li key={i} className="new">
            <span className="mute">Свободное место</span>
          </li>
        ))}
        {limit < LOOK_SETS.plus && more > 0 && (
          <li className="new">
            <div className="col" style={{ alignItems: 'center', gap: 10 }}>
              <PlusMark size={36} plain />
              <b>
                Ещё {more} {plural(more, 'набор', 'набора', 'наборов')}
              </b>
              <span className="mute sm">Входят в «Дубль+»</span>
              <Link className="b" to="/plus">
                О подписке
              </Link>
            </div>
          </li>
        )}
      </ul>
      {asking?.what === 'remove' ? (
        <RemoveDialog set={asking.set} onClose={close} />
      ) : (
        asking && (
          <NameDialog
            set={asking.what === 'rename' ? asking.set : null}
            usual={freeName(sets)}
            onClose={close}
          />
        )
      )}
    </>
  )
}

/** «Набор 2»: первое имя, которого ещё нет. */
function freeName(sets: LookSet[]) {
  const names = new Set(sets.map((s) => s.name))
  let n = 1
  while (names.has(`Набор ${n}`)) n++
  return `Набор ${n}`
}

type CardProps = { set: LookSet; on: boolean; locked: boolean; onAsk: (what: 'rename' | 'remove') => void }
function Card({ set, on, locked, onAsk }: CardProps) {
  const { id, name, items } = set
  const wear = useMutation({
    scope: { id: 'equip' },
    mutationFn: () => api.wearLook(id),
    onSuccess: ({ equipped }) => {
      worn(equipped)
      toast('check', `«${name}» на столе`)
    },
    onError: (e) => {
      if (failureOf(e).code !== 'NOT_FOUND') toast('alert', textOf(e))
      void queryClient.invalidateQueries({ queryKey: queries.looks.queryKey })
    },
  })
  return (
    <li className={on ? 'on' : ''}>
      <div className="lkp" data-felt={feltOf(items.background)}>
        <ItemPicture kind="tile" id={items.tile} scale={1.2} />
        <ItemPicture kind="checkers" id={items.checkers} />
        <ItemPicture kind="dice" id={items.dice} scale={0.9} />
      </div>
      <div className="row sp">
        <b>{name}</b>
        {on ? (
          <span className="tag w">
            <Icon name="check" size={16} />
            На столе
          </span>
        ) : (
          locked && (
            <span className="tag n">
              <PlusMark size={16} plain />С подпиской
            </span>
          )
        )}
      </div>
      <div className="acts">
        {on ? (
          <button
            type="button"
            className="b sec"
            aria-label={`Переименовать «${name}»`}
            onClick={() => onAsk('rename')}
          >
            Переименовать
          </button>
        ) : locked ? (
          <Link className="b sec" to="/plus">
            О подписке
          </Link>
        ) : (
          <Button aria-label={`Поставить «${name}»`} busy={wear.isPending} onClick={() => wear.mutate()}>
            Поставить
          </Button>
        )}
        <button
          type="button"
          className="b sec"
          aria-label={`Удалить «${name}»`}
          onClick={() => onAsk('remove')}
        >
          Удалить
        </button>
      </div>
    </li>
  )
}

type NameProps = { set: LookSet | null; usual: string; onClose: () => void }
function NameDialog({ set, usual, onClose }: NameProps) {
  const [name, setName] = useState(set?.name ?? usual)
  const title = set ? 'Переименовать набор' : 'Новый набор'
  const save = useMutation({
    mutationFn: () => (set ? api.renameLook(set.id, name.trim()) : api.saveLook(name.trim())),
    onSuccess: (looks) => {
      store(looks)
      onClose()
    },
    onError: () => queryClient.invalidateQueries({ queryKey: queries.looks.queryKey }),
  })
  return (
    <Dialog label={title} onClose={onClose}>
      <DialogHead title={title} onClose={onClose} />
      {save.isError && <Alert>{textOf(save.error)}</Alert>}
      <form
        noValidate
        className="col"
        style={{ gap: 20 }}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) save.mutate()
          else focusInvalid(e.currentTarget)
        }}
      >
        <Field
          label="Название"
          name="look"
          autoComplete="off"
          data-autofocus
          maxLength={NAME_MAX}
          value={name}
          error={name.trim() ? null : 'Введите название'}
          onChange={(e) => {
            setName(e.target.value)
            save.reset()
          }}
        />
        <Button type="submit" className="big full" busy={save.isPending} busyLabel="Сохраняем">
          Сохранить
        </Button>
      </form>
    </Dialog>
  )
}

function RemoveDialog({ set, onClose }: { set: LookSet; onClose: () => void }) {
  const remove = useMutation({
    mutationFn: () => api.removeLook(set.id),
    onSuccess: (looks) => {
      store(looks)
      onClose()
    },
  })
  return (
    <Dialog label="Удалить набор" onClose={onClose}>
      <div className="col" style={{ gap: 10 }}>
        <h2>Удалить набор «{set.name}»?</h2>
        <p>Сами фон и скины останутся у вас.</p>
      </div>
      {remove.isError && <Alert>{textOf(remove.error)}</Alert>}
      <div className="acts">
        <button type="button" className="b out" onClick={onClose}>
          Оставить
        </button>
        <Button busy={remove.isPending} busyLabel="Удаляем" onClick={() => remove.mutate()}>
          Удалить
        </Button>
      </div>
    </Dialog>
  )
}
