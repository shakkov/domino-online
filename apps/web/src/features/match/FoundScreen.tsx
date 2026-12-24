import type { MatchFound } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { queries } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { Tile } from '../../ui/domino.tsx'
import { Icon } from '../../ui/icons.tsx'
import { DicePair } from '../../ui/nardy.tsx'
import { Avatar, BotAvatar, Coin, Stage } from '../../ui/ui.tsx'
import { useLive } from './store.ts'
import { GAME_FULL } from './texts.ts'

export function FoundScreen({
  found,
  onSit,
  onClose,
}: {
  found: MatchFound
  onSit: () => void
  onClose: () => void
}) {
  const me = useQuery(queries.me).data
  const offset = useLive((s) => s.offset)
  const left = found.startsAt - useNow(true, 100) - offset
  const { game, opponent, stake, mode } = found
  return (
    <Stage onClose={onClose}>
      <h1>{mode === 'bot' ? 'Партия с ботом' : 'Соперник найден'}</h1>
      <p className="mute">
        {GAME_FULL[game]}
        {stake > 0 && ` · ставка ${money(stake)}`}
      </p>
      <div className="vs">
        <div>
          <Avatar id={me?.avatarId ?? 0} size={112} />
          <h3>{me?.nickname}</h3>
          <span className="mute num">{money(found.yourRating)}</span>
        </div>
        {game === 'nardy' ? <DicePair values={[5, 2]} /> : <Tile a={6} b={6} width={72} />}
        <div>
          {mode === 'bot' ? <BotAvatar size={112} /> : <Avatar id={opponent.avatarId} size={112} />}
          <h3>{opponent.nickname}</h3>
          <span className="mute num">{opponent.rating === null ? 'Тренировка' : money(opponent.rating)}</span>
        </div>
      </div>
      {stake > 0 && (
        <p className="row" style={{ justifyContent: 'center' }}>
          Банк
          <span style={{ color: 'var(--saf)', fontSize: 24 }}>
            <Coin size={28}>{money(stake * 2)}</Coin>
          </span>
        </p>
      )}
      <p className="mute" role="status">
        Садимся за стол через {Math.max(1, Math.ceil(left / 1000))}
      </p>
      <p className="row sm" style={{ justifyContent: 'center', gap: 8 }}>
        <Icon name="shield" size={20} />
        {game === 'nardy' ? 'Броски уже зафиксированы' : 'Раздача уже зафиксирована'}
      </p>
      <button type="button" className="b lt" onClick={onSit}>
        К столу
      </button>
    </Stage>
  )
}
