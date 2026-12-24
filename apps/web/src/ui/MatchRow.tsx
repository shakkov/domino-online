import type { MatchSummary } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import { GAME_NAME, resultLabel } from '../features/match/texts.ts'
import { money, signed, when } from '../lib/format.ts'
import { Avatar, Nick } from './ui.tsx'

const BOT_AVATAR = 2

export function MatchRow({ match }: { match: MatchSummary }) {
  const { id, game, mode, opponent, outcome, delta, stake, finishedAt } = match
  const tone = outcome === 'draw' || mode === 'bot' ? 'n' : outcome === 'win' ? 'w' : ''
  return (
    <li className="li">
      <Avatar id={opponent.kind === 'bot' ? BOT_AVATAR : opponent.avatarId} size={44} />
      <div>
        <Link
          to="/profile/history/$id"
          params={{ id }}
          style={{ color: 'inherit', textDecoration: 'none', fontWeight: 700, padding: '10px 0' }}
        >
          <Nick of={opponent} size={16} />
        </Link>
        <div className="mute sm">
          <b style={{ fontWeight: 600, color: 'var(--ink)' }}>{GAME_NAME[game]}</b> · {when(finishedAt)} ·{' '}
          {stake ? `ставка ${money(stake)}` : 'без ставки'}
        </div>
      </div>
      <span className={`tag ${tone} hide`}>{resultLabel(match)}</span>
      <span className={`amt ${delta > 0 ? 'plus' : ''}`}>{signed(delta)}</span>
    </li>
  )
}
