import { Link, useNavigate } from '@tanstack/react-router'
import { Tile } from '../ui/domino.tsx'
import { Stage } from '../ui/ui.tsx'

export function NotFound() {
  const navigate = useNavigate()
  return (
    <Stage onClose={() => void navigate({ to: '/lobby' })}>
      <div className="row" style={{ gap: 8 }} aria-hidden="true">
        <Tile a={4} b={0} width={96} />
        <Tile a={0} b={4} width={96} />
      </div>
      <div className="col" style={{ gap: 8 }}>
        <h1>Такой страницы нет</h1>
        <p className="mute">Возможно, ссылка устарела.</p>
      </div>
      <Link className="b lt big" to="/lobby">
        В лобби
      </Link>
    </Stage>
  )
}

export function ServerError() {
  const navigate = useNavigate()
  return (
    <Stage onClose={() => void navigate({ to: '/lobby' })}>
      <div aria-hidden="true">
        <Tile a={0} b={0} width={96} />
      </div>
      <div className="col" style={{ gap: 8, maxWidth: 480 }}>
        <h1>Стол временно закрыт</h1>
        <p className="mute">Сервер не отвечает. Монеты и рейтинг в безопасности, попробуйте чуть позже.</p>
      </div>
      <button type="button" className="b lt big" onClick={() => location.reload()}>
        Обновить
      </button>
    </Stage>
  )
}
