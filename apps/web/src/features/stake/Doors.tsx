import type { Game } from '@domino/contracts'
import { type ReactNode, useId } from 'react'
import { useSettings } from '../../lib/settings.ts'
import { DoorDomino, DoorNardy } from '../../ui/brand.tsx'
import { Icon } from '../../ui/icons.tsx'
import { GAME_NAME } from '../match/texts.ts'

/** Две игры на главной и в лобби. */
export const DOORS: { game: Game; className: string; text: string; picture: () => ReactNode }[] = [
  { game: 'domino', className: 'd1', text: 'Классическое, с базаром и рыбой', picture: DoorDomino },
  { game: 'nardy', className: 'd2', text: 'Длинные, 15 шашек и расчёт', picture: DoorNardy },
]

/** Выбор игры в лобби. Нажатие только выбирает, поиск запускает кнопка ниже. */
export function Doors() {
  const chosen = useSettings((s) => s.game)
  const remember = useSettings((s) => s.set)
  const name = useId()
  return (
    <div className="ld" role="radiogroup" aria-label="Игра">
      {DOORS.map(({ game, className, text, picture: Picture }) => (
        <label key={game} className={`door ${className} ${game === chosen ? 'on' : ''}`}>
          <input
            type="radio"
            name={name}
            aria-label={GAME_NAME[game]}
            checked={game === chosen}
            onChange={() => remember({ game })}
          />
          <span className="dp">
            <Picture />
          </span>
          <span className="dt">
            <b className="d">{GAME_NAME[game]}</b>
            <span>{text}</span>
          </span>
          <i>
            <Icon name="check" size={24} />
          </i>
        </label>
      ))}
    </div>
  )
}
