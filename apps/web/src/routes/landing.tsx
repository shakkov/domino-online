import { APP_NAME, type Game } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { GAME_NAME } from '../features/match/texts.ts'
import { useSettings } from '../lib/settings.ts'
import { BothGames, DoorDomino, DoorNardy, StepFace } from '../ui/brand.tsx'
import { Icon } from '../ui/icons.tsx'
import { CoinIcon, Logo } from '../ui/ui.tsx'

const DOORS: { game: Game; className: string; text: string; picture: () => ReactNode }[] = [
  { game: 'domino', className: 'd1', text: 'Классическое, с базаром и рыбой', picture: DoorDomino },
  { game: 'nardy', className: 'd2', text: 'Длинные, 15 шашек и расчёт', picture: DoorNardy },
]
const STEPS = [
  { title: 'Создайте аккаунт', text: 'Нужны только ник и пароль, почту не спрашиваем.' },
  {
    title: 'Выберите игру и ставку',
    text: 'От 50 до 1 000 монет. Банк забирает победитель, комиссии нет.',
  },
  {
    title: 'Сядьте за стол',
    text: 'Подберём соперника вашего уровня или откройте комнату для друга.',
  },
]
const PROMISES = [
  'Раздачу костей и каждый бросок кубиков можно проверить после партии.',
  'Монеты общие для обеих игр, а рейтинг у каждой свой.',
  'Боты всегда подписаны и играют только без ставки.',
  'Если связь пропала, у вас есть минута, чтобы вернуться за стол.',
]
const heading = { fontSize: 36 }

export function Landing() {
  const remember = useSettings((s) => s.set)
  return (
    <>
      <div className="hv">
        <header className="top dark">
          <Logo />
          <nav className="nav" />
          <Link className="b dk" to="/login">
            Войти
          </Link>
        </header>
        <div className="hbt">
          <h1>Во что сыграем?</h1>
          <p className="lead">Домино и нарды один на один. На виртуальные монеты, без реальных денег.</p>
        </div>
        <div className="hbd">
          {DOORS.map(({ game, className, text, picture: Picture }) => (
            <Link key={game} className={`door ${className}`} to="/signup" onClick={() => remember({ game })}>
              <span className="dp">
                <Picture />
              </span>
              <span className="dt">
                <b className="d">{GAME_NAME[game]}</b>
                <span>{text}</span>
              </span>
              <i>
                <Icon name="back" size={28} />
              </i>
            </Link>
          ))}
        </div>
        <p className="row bon">
          <CoinIcon size={28} />
          <span>1 000 монет сразу после регистрации</span>
        </p>
      </div>
      <section className="band">
        <div className="col" style={{ gap: 36 }}>
          <h2 style={heading}>От регистрации до первого хода три шага</h2>
          <div className="three">
            {STEPS.map(({ title, text }, i) => (
              <div key={title} className="panel row" style={{ alignItems: 'flex-start', gap: 20 }}>
                <StepFace n={i + 1} />
                <div className="col" style={{ gap: 8 }}>
                  <h3>{title}</h3>
                  <p className="mute">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="band" style={{ background: 'var(--soft)' }}>
        <div className="two" style={{ alignItems: 'center' }}>
          <div className="col" style={{ gap: 24 }}>
            <h2 style={heading}>Честная игра</h2>
            <ul className="col">
              {PROMISES.map((text) => (
                <li key={text} className="row" style={{ alignItems: 'flex-start' }}>
                  <span style={{ color: 'var(--turq)' }}>
                    <Icon name="check" size={24} />
                  </span>
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </div>
          <BothGames />
        </div>
      </section>
      <section className="band" style={{ background: 'var(--act)', color: '#fff' }}>
        <div className="row sp wrap" style={{ gap: 24 }}>
          <h2 style={heading}>Стол свободен, ваш ход</h2>
          <Link className="b lt big" to="/signup">
            Создать аккаунт
          </Link>
        </div>
      </section>
      <footer className="foot">
        <span>{APP_NAME}. Монеты виртуальные: их нельзя купить за деньги или вывести.</span>
        <span className="row" style={{ gap: 20 }}>
          <Link to="/rules">Правила домино</Link>
          <Link to="/rules" search={{ game: 'nardy' }}>
            Правила нард
          </Link>
        </span>
      </footer>
    </>
  )
}
