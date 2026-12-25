import { APP_NAME } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { GAME_NAME } from '../features/match/texts.ts'
import { monthly } from '../features/plus/PlusStrip.tsx'
import { DOORS } from '../features/stake/Doors.tsx'
import { queries } from '../lib/api.ts'
import { useSettings } from '../lib/settings.ts'
import { BothGames, StepFace } from '../ui/brand.tsx'
import { Ghost } from '../ui/Ghost.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { CoinIcon, Logo, PlusMark } from '../ui/ui.tsx'

const STEPS = [
  { title: 'Создайте аккаунт', text: 'Нужны только ник и пароль, почту не спрашиваем.' },
  {
    title: 'Выберите игру и ставку',
    text: 'От 50 до 20 000 монет. Банк забирает победитель, комиссии нет.',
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
          <Link className="hpl" to="/plus">
            <PlusMark size={26} plain />
            <span>Дубль+</span>
          </Link>
          <Link className="b dk" to="/login">
            Войти
          </Link>
        </header>
        <div className="hbt">
          <h1>Во что сыграем?</h1>
          <p className="lead">Домино и нарды один на один. Играйте бесплатно на виртуальные монеты.</p>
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
      <PlusBand />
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
        <span>{APP_NAME}. Монеты виртуальные: вывести их или обменять на деньги нельзя.</span>
        <span className="row wrap" style={{ gap: '8px 20px' }}>
          <Link to="/rules">Правила домино</Link>
          <Link to="/rules" search={{ game: 'nardy' }}>
            Правила нард
          </Link>
          <Link to="/privacy">Ваши данные</Link>
        </span>
      </footer>
    </>
  )
}

const PLUS: [IconName, string, string][] = [
  ['x', 'Без рекламы', 'Ни после партий, ни в лобби'],
  ['chart', 'Разбор партий', 'До 20 в день, с лучшими ходами'],
  ['up', 'Подробная статистика', 'По периодам и соперникам'],
  ['gift', 'Скин каждый месяц', 'И ещё 6 за сезон'],
]

function PlusBand() {
  const { data, isPending } = useQuery(queries.plans)
  const cost = monthly(data?.plans)
  return (
    <section className="band pmn">
      <div>
        <div className="col" style={{ gap: 20 }}>
          <p className="row" style={{ gap: 12 }}>
            <PlusMark size={44} plain />
            <Ghost when={isPending}>
              <span className="tag pls num">
                {isPending ? 'от 2,08 $ в месяц' : cost ? `от ${cost} в месяц` : 'Скоро'}
              </span>
            </Ghost>
          </p>
          <h2 style={heading}>Дубль+: играйте без рекламы</h2>
          <p style={{ fontSize: 18 }}>
            Играть в домино и нарды можно бесплатно. Подписка добавляет удобства, на раздачу, кубики и рейтинг
            она не влияет.
          </p>
          <div className="row wrap" style={{ gap: 12 }}>
            <Link className="b lt big" to="/plus">
              Что входит
            </Link>
          </div>
        </div>
        <ul>
          {PLUS.map(([icon, title, text]) => (
            <li key={icon}>
              <Icon name={icon} size={26} />
              <span>
                <b>{title}</b>
                <span>{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
