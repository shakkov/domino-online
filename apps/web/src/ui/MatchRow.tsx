import type { MatchSummary } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import { resultLabel } from '../features/match/texts.ts'
import { money, signed, when } from '../lib/format.ts'
import { Avatar } from './ui.tsx'

const BOT_AVATAR = 2

export function MatchRow({ match }: { match: MatchSummary }) {
  const { id, mode, opponent, outcome, reason, delta, stake, finishedAt } = match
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
          {opponent.nickname}
        </Link>
        <div className="mute sm">
          {when(finishedAt)} · {stake ? `ставка ${money(stake)}` : 'без ставки'}
        </div>
      </div>
      <span className={`tag ${tone} hide`}>{resultLabel(outcome, reason)}</span>
      <span className={`amt ${delta > 0 ? 'plus' : ''}`}>{signed(delta)}</span>
    </li>
  )
}
