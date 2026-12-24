import type { Look, MatchFound } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { queries } from '../../lib/api.ts'
import { money } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { Tile } from '../../ui/domino.tsx'
import { Icon } from '../../ui/icons.tsx'
import { SetPicture } from '../../ui/nardy.tsx'
import { titleOf } from '../../ui/skins.ts'
import { BotAvatar, Coin, FramedAvatar, Level, Nick, Stage } from '../../ui/ui.tsx'
import { badged } from '../plus/plus.ts'
import { useLooks } from './looks.ts'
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
  const { game, opponent, stake, mode, you } = found
  const { mine, rival } = useLooks(found.looks, you)
  const set = (look: Look, other: boolean) =>
    game === 'nardy' ? (
      <SetPicture rival={other} checkers={look.checkers} dice={look.dice} />
    ) : (
      <Tile a={6} b={other ? 5 : 6} width={44} skin={look.tile} />
    )
  return (
    <Stage onClose={onClose}>
      <h1>{mode === 'bot' ? 'Партия с ботом' : 'Соперник найден'}</h1>
      <p className="mute">
        {GAME_FULL[game]}
        {stake > 0 && ` · ставка ${money(stake)}`}
      </p>
      <div className="vs">
        <div>
          <FramedAvatar id={me?.avatarId ?? 0} frame={mine.frame} size={112} />
          <h3>{me?.nickname && <Nick of={{ nickname: me.nickname, plus: badged(me) }} size={22} />}</h3>
          <Rank look={mine} />
          <span className="mute num">{money(found.yourRating)}</span>
          {set(mine, false)}
        </div>
        <b className="d" style={{ fontSize: 28, alignSelf: 'center' }}>
          против
        </b>
        <div>
          {mode === 'bot' ? (
            <BotAvatar size={112} />
          ) : (
            <FramedAvatar id={opponent.avatarId} frame={rival.frame} size={112} />
          )}
          <h3>
            <Nick of={opponent} size={22} />
          </h3>
          <Rank look={rival} />
          <span className="mute num">{opponent.rating === null ? 'Тренировка' : money(opponent.rating)}</span>
          {set(rival, true)}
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

/** Уровень и титул. У бота их нет. */
const Rank = ({ look: { level, title } }: { look: Look }) =>
  level && (
    <span className="row sm" style={{ gap: 6 }}>
      <Level n={level} size={26} />
      {titleOf(title) ?? `${level}-й уровень`}
    </span>
  )
