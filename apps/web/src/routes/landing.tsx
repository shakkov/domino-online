import { APP_NAME } from '@domino/contracts'
import { Link } from '@tanstack/react-router'
import { ART_BIG, ART_SMALL, Art, Tile } from '../ui/domino.tsx'
import { Icon } from '../ui/icons.tsx'
import { NardyArt } from '../ui/nardy.tsx'
import { CoinIcon, Logo } from '../ui/ui.tsx'

const STEPS = [
  { tile: 1, title: 'Создайте аккаунт', text: 'Нужны только ник и пароль, почту не спрашиваем.' },
  {
    tile: 2,
    title: 'Выберите ставку',
    text: 'От 50 до 1 000 монет. Банк забирает победитель, комиссии нет.',
  },
  {
    tile: 3,
    title: 'Сядьте за стол',
    text: 'Подберём соперника вашего уровня или откройте комнату для друга.',
  },
]
const PROMISES = [
  'Раздачу костей и каждый бросок кубиков можно проверить после партии.',
  'Боты всегда подписаны и играют только без ставки.',
  'Если связь пропала, у вас есть минута, чтобы вернуться за стол.',
]
const GAMES = [
  {
    title: 'Домино',
    text: '28 костей, базар и рыба. Партия на несколько минут.',
    picture: <Art chain={ART_SMALL} cols={9} w={200} h={200} />,
  },
  {
    title: 'Длинные нарды',
    text: '15 шашек, один круг по доске. Партия подлиннее, где решает расчёт.',
    picture: <NardyArt />,
  },
]
const heading = { fontSize: 36 }

export function Landing() {
  return (
    <>
      <div className="hero">
        <header className="top dark">
          <Logo />
          <nav className="nav" />
          <Link className="b dk" to="/login">
            Войти
          </Link>
        </header>
        <div className="in2">
          <div className="col" style={{ gap: 28, paddingBottom: 56, justifyContent: 'center' }}>
            <h1>Домино и нарды, как во дворе. Только онлайн</h1>
            <p className="lead">
              Классическое домино и длинные нарды один на один с живым соперником. Играем на виртуальные
              монеты, без реальных денег.
            </p>
            <div className="row wrap">
              <Link className="b big" to="/signup">
                Играть бесплатно
              </Link>
            </div>
            <p className="row" style={{ color: '#fff' }}>
              <CoinIcon size={28} />
              <span>1 000 монет сразу после регистрации</span>
            </p>
          </div>
          <div style={{ alignSelf: 'center' }}>
            <Art chain={ART_BIG} cols={12} w={300} h={300} />
          </div>
        </div>
      </div>
      <section className="band">
        <div className="col" style={{ gap: 36 }}>
          <h2 style={heading}>От регистрации до первого хода три шага</h2>
          <div className="three">
            {STEPS.map(({ tile, title, text }) => (
              <div key={title} className="panel row" style={{ alignItems: 'flex-start', gap: 20 }}>
                <Tile a={tile} b={0} width={52} />
                <div className="col" style={{ gap: 8 }}>
                  <h3>{title}</h3>
                  <p className="mute">{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="band" style={{ paddingTop: 0 }}>
        <div className="col" style={{ gap: 28 }}>
          <h2 style={heading}>Две игры, один счёт</h2>
          <div className="duo">
            {GAMES.map(({ title, text, picture }) => (
              <div key={title} className="gcard">
                <div className="gpic" aria-hidden="true">
                  {picture}
                </div>
                <div className="col" style={{ gap: 6 }}>
                  <h3 style={{ fontSize: 22 }}>{title}</h3>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="band" style={{ background: 'var(--soft)' }}>
        <div className="two" style={{ alignItems: 'center' }}>
          <div className="col" style={{ gap: 24 }}>
            <h2 style={heading}>Честный стол</h2>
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
          <div className="row" style={{ justifyContent: 'center', gap: 10 }} aria-hidden="true">
            <Tile a={6} b={5} width={76} />
            <Tile a={5} b={5} width={76} />
            <Tile a={4} b={1} width={76} />
            <Tile a={3} b={2} width={76} />
          </div>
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
          <Link to="/rules">Правила игры</Link>
        </span>
      </footer>
    </>
  )
}
