import { type RoomInfo, roomCodeSchema } from '@domino/contracts'
import { useMutation, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { live, useLive } from '../features/match/store.ts'
import { GAME_FULL } from '../features/match/texts.ts'
import { OwnStake, StakePicker } from '../features/stake/StakePicker.tsx'
import { useStake } from '../features/stake/stake.ts'
import { api, failureOf, patchMe, queries, queryClient } from '../lib/api.ts'
import { errorText, textOf } from '../lib/errors.ts'
import { clock, money } from '../lib/format.ts'
import { useNow } from '../lib/hooks.ts'
import { useSettings } from '../lib/settings.ts'
import { toast } from '../lib/toast.ts'
import { GameSwitch } from '../ui/GameSwitch.tsx'
import { Icon } from '../ui/icons.tsx'
import {
  Alert,
  Avatar,
  Button,
  Coin,
  CopyButton,
  Dialog,
  DialogHead,
  Field,
  focusInvalid,
  Stage,
} from '../ui/ui.tsx'
import { Lobby } from './lobby.tsx'

const useToLobby = () => {
  const navigate = useNavigate()
  return () => void navigate({ to: '/lobby' })
}

export function RoomNew() {
  const navigate = useNavigate()
  const close = useToLobby()
  const balance = useQuery(queries.me).data?.balance ?? 0
  const game = useSettings((s) => s.game)
  const choice = useStake(balance, { stake: 100, own: false })
  const { value: stake, own, low } = choice
  const create = useMutation({
    mutationFn: api.createRoom,
    onSuccess: (room) => {
      live.set({ room: null })
      patchMe({ openRoom: { code: room.code, game: room.game, stake: room.stake } })
      queryClient.setQueryData(queries.room(room.code).queryKey, room)
      return navigate({ to: '/room/$code', params: { code: room.code } })
    },
  })
  const dialog = (
    <Dialog label="Комната для друга" wide onClose={close}>
      <DialogHead title="Комната для друга" onClose={close} />
      <GameSwitch light />
      <p className="mute">Выберите игру и ставку. Ставка спишется, когда друг сядет за стол.</p>
      {(create.isError || low) && (
        <Alert>{create.isError ? textOf(create.error) : errorText('INSUFFICIENT_FUNDS')}</Alert>
      )}
      <div className="lt col" style={{ gap: 16 }} data-stake>
        <StakePicker choice={choice} />
        {own && <OwnStake choice={choice} />}
      </div>
      {!low ? (
        <Button
          className="big full"
          busy={create.isPending}
          busyLabel="Открываем"
          disabled={stake === null}
          onClick={() => {
            if (!stake) return
            if (own) useSettings.getState().set({ ownStake: stake })
            create.mutate({ game, stake })
          }}
        >
          Открыть комнату
        </Button>
      ) : (
        <Link className="b big full" to="/wallet/topup">
          Пополнить баланс
        </Link>
      )}
    </Dialog>
  )
  return <Lobby overlay={dialog} />
}

export function RoomJoin({ initial = '', problem }: { initial?: string; problem?: string }) {
  const navigate = useNavigate()
  const close = useToLobby()
  const [code, setCode] = useState(initial)
  const [error, setError] = useState(problem)
  const find = useMutation({
    mutationFn: (value: string) => queryClient.fetchQuery(queries.room(value)),
    onSuccess: (room) => navigate({ to: '/room/$code', params: { code: room.code } }),
    onError: (e) => setError(textOf(e)),
  })
  const dialog = (
    <Dialog label="Войти по коду" onClose={close}>
      <DialogHead title="Войти по коду" onClose={close} />
      <form
        noValidate
        className="col"
        style={{ gap: 20 }}
        onSubmit={(e) => {
          e.preventDefault()
          const parsed = roomCodeSchema.safeParse(code)
          if (parsed.success) return find.mutate(parsed.data)
          setError('В коде 6 букв и цифр')
          focusInvalid(e.currentTarget)
        }}
      >
        <Field
          label="Код комнаты"
          name="room"
          placeholder="6 символов"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={8}
          data-autofocus
          value={code}
          error={error}
          hint="Код есть у того, кто открыл комнату"
          onChange={(e) => {
            setCode(e.target.value.toUpperCase())
            setError(undefined)
          }}
        />
        <Button type="submit" className="big full" busy={find.isPending} busyLabel="Ищем стол">
          Найти стол
        </Button>
      </form>
    </Dialog>
  )
  return <Lobby overlay={dialog} />
}

const route = getRouteApi('/app/room/$code')

/** Одна ссылка на двоих: хозяин видит ожидание, гость подтверждает ставку. */
export function Room() {
  const { code } = route.useParams()
  const room = useQuery(queries.room(code))
  if (room.data) return room.data.mine ? <RoomWait room={room.data} /> : <RoomConfirm room={room.data} />
  if (room.isError) return <RoomJoin key={code} initial={code} problem={textOf(room.error)} />
  return <Lobby />
}

function RoomWait({ room }: { room: RoomInfo }) {
  const navigate = useNavigate()
  const { code, game, stake, expiresAt } = room
  const update = useLive((s) => (s.room?.code === code ? s.room : null))
  const online = useLive((s) => s.online)
  const offset = useLive((s) => s.offset)
  const left = Date.parse(expiresAt) - useNow() - offset
  const close = useMutation({
    mutationFn: () => api.closeRoom(code),
    onSuccess: () => navigate({ to: '/lobby' }),
  })
  const status = update?.status
  useEffect(() => {
    if (status !== 'expired' && status !== 'closed') return
    if (status === 'expired') toast('alert', 'Комната закрылась: прошло 15 минут')
    void navigate({ to: '/lobby' })
  }, [status, navigate])
  // Пока связи не было, комната могла закрыться.
  useEffect(() => {
    if (online) void queryClient.invalidateQueries({ queryKey: queries.room(code).queryKey })
  }, [online, code])

  return (
    <Stage onClose={() => close.mutate()}>
      <div className="row" style={{ gap: 6 }} role="img" aria-label={`Код комнаты ${code}`}>
        {[...code].map((letter, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: буквы кода не меняются местами
            key={i}
            className="d"
            style={{
              display: 'grid',
              placeItems: 'center',
              width: 52,
              height: 84,
              borderRadius: 12,
              background: '#fff',
              color: 'var(--ink)',
              fontSize: 32,
              boxShadow: '0 5px 0 var(--ink)',
            }}
          >
            {letter}
          </span>
        ))}
      </div>
      <div className="col" style={{ gap: 8, maxWidth: 460 }}>
        <h1>Ждём друга</h1>
        <p className="mute">
          Отправьте код или ссылку. {GAME_FULL[game]}, ставка {money(stake)}, комната открыта ещё{' '}
          <span className="num">{clock(left)}</span>.
        </p>
      </div>
      {close.isError && <Alert>{textOf(close.error)}</Alert>}
      <div className="col" style={{ gap: 10, width: '100%', maxWidth: 360 }}>
        <CopyButton className="b lt full" text={`${location.origin}/room/${code}`}>
          Скопировать ссылку
        </CopyButton>
        <Button className="dk full" busy={close.isPending} onClick={() => close.mutate()}>
          Закрыть комнату
        </Button>
      </div>
    </Stage>
  )
}

function RoomConfirm({ room }: { room: RoomInfo }) {
  const navigate = useNavigate()
  const close = useToLobby()
  const { code, game, stake, host } = room
  const join = useMutation({
    mutationFn: () => api.joinRoom(code),
    onSuccess: ({ matchId }) => navigate({ to: '/match/$id', params: { id: matchId } }),
  })
  const poor = join.isError && failureOf(join.error).code === 'INSUFFICIENT_FUNDS'
  const dialog = (
    <Dialog label="Подтвердить ставку" onClose={close}>
      <div className="mid col">
        <Avatar id={host.avatarId} size={88} />
        <h2>Стол {host.nickname}</h2>
        <p className="row" style={{ gap: 8, fontWeight: 600 }}>
          <Icon name={game === 'nardy' ? 'dice' : 'tile'} />
          {GAME_FULL[game]}
        </p>
        <p>
          Ставка <Coin>{money(stake)}</Coin>, банк <Coin>{money(stake * 2)}</Coin>
        </p>
      </div>
      {join.isError && <Alert>{textOf(join.error)}</Alert>}
      <div className="acts">
        <Link className="b out" to="/lobby">
          Отказаться
        </Link>
        {poor ? (
          <Link className="b" to="/wallet/topup">
            Пополнить
          </Link>
        ) : (
          <Button data-autofocus busy={join.isPending} busyLabel="Садимся" onClick={() => join.mutate()}>
            Сесть за стол
          </Button>
        )}
      </div>
    </Dialog>
  )
  return <Lobby overlay={dialog} />
}
