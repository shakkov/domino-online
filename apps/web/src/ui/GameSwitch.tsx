import type { Game } from '@domino/contracts'
import { useId } from 'react'
import { GAME_NAME } from '../features/match/texts.ts'
import { useSettings } from '../lib/settings.ts'
import { Icon } from './icons.tsx'

const OPTIONS: [Game, 'tile' | 'dice'][] = [
  ['domino', 'tile'],
  ['nardy', 'dice'],
]

/** Переключатель игры. Выбор один на всё приложение и помнится в браузере. */
export function GameSwitch({ light }: { light?: boolean }) {
  const chosen = useSettings((s) => s.game)
  const remember = useSettings((s) => s.set)
  const name = useId()
  return (
    <div className={`seg ${light ? 'li2' : ''}`} role="radiogroup" aria-label="Игра">
      {OPTIONS.map(([game, icon]) => (
        <label key={game} className={game === chosen ? 'on' : ''}>
          <input type="radio" name={name} checked={game === chosen} onChange={() => remember({ game })} />
          <Icon name={icon} />
          {GAME_NAME[game]}
        </label>
      ))}
    </div>
  )
}
