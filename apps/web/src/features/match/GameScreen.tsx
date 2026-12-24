import type { FinishReason, Game, MatchFound } from '@domino/contracts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { queries } from '../../lib/api.ts'
import { clock, money } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { useSettings } from '../../lib/settings.ts'
import { Icon } from '../../ui/icons.tsx'
import { feltOf } from '../../ui/items.tsx'
import { Coin, CoinIcon, CopyButton, Dialog, DialogHead, Logo } from '../../ui/ui.tsx'
import { LevelUp } from '../progress/LevelUp.tsx'
import { FeltPanel } from '../shop/FeltPanel.tsx'
import { Chat } from './Chat.tsx'
import { DominoTable } from './domino/DominoTable.tsx'
import { NardyTable } from './nardy/NardyTable.tsx'
import { ResultDialog } from './ResultDialog.tsx'
import { send } from './socket.ts'
import { live, useLive } from './store.ts'

/** Сначала игрок видит последний ход на столе, потом окно итога. */
const RESULT_DELAY: Record<Game, Partial<Record<FinishReason, number>>> = {
  domino: { out: 900, blocked: 900 },
  nardy: { out: 1800, blocked: 1800 },
}
const WORDS = {
  domino: {
    bot: 'С ботом, без ставки',
    fair: 'Честная раздача',
    fixed: 'Раздача уже зафиксирована',
    after: 'После партии секрет откроется, и вы сможете проверить, что отпечаток тот же.',
  },
  nardy: {
    bot: 'С ботом, без ставки',
    fair: 'Честные броски',
    fixed: 'Броски уже зафиксированы',
    after: 'После партии секрет откроется, и вы сможете пересчитать все броски.',
  },
}
type Panel = null | 'resign' | 'chat' | 'fair' | 'felt'

export function GameScreen({ found }: { found: MatchFound }) {
  const { matchId, game, opponent, mode, stake, you } = found
  const bot = mode === 'bot'
  const words = WORDS[game]
  const view = useLive((s) => (s.view?.matchId === matchId ? s.view : null))
  const finished = useLive((s) => (s.finished?.matchId === matchId ? s.finished : null))
  const finishedAt = useLive((s) => s.finishedAt)
  const cancelled = useLive((s) => (s.cancelled?.matchId === matchId ? s.cancelled : null))
  const presence = useLive((s) =>
    s.presence?.matchId === matchId && s.presence.seat !== you ? s.presence : null,
  )
  const offlineSince = useLive((s) => s.offlineSince)
  const unread = useLive((s) => s.unread)
  const offset = useLive((s) => s.offset)
  const { sound, chat: chatOn, set: setSettings } = useSettings()
  const over = finished !== null || cancelled !== null
  const local = useNow()
  const now = local + offset

  const [panel, setPanel] = useState<Panel>(null)
  useEffect(() => {
    // Панель фонов остаётся: в ней могла начаться покупка.
    if (over) setPanel((open) => (open === 'felt' ? open : null))
  }, [over])
  // Чат справа виден только на широком экране, там сообщения сразу прочитаны.
  useEffect(() => {
    if (unread && (panel === 'chat' || matchMedia('(min-width: 1081px)').matches)) live.set({ unread: 0 })
  }, [unread, panel])

  const mine = useQuery(queries.me).data?.equipped.background
  const [trying, setTrying] = useState<string | null>(null)
  const felt = feltOf(trying ?? mine)
  // Купленный фон уже свой: примерка закончилась.
  useEffect(() => {
    if (trying === mine) setTrying(null)
  }, [trying, mine])
  const root = useRef<HTMLDivElement>(null)
  const palette = useRef<HTMLButtonElement>(null)
  const closeFelts = () => {
    setTrying(null)
    setPanel(null)
    palette.current?.focus({ preventScroll: true })
  }
  // Полоса браузера над страницей того же цвета, что стол.
  // biome-ignore lint/correctness/useExhaustiveDependencies: цвет меняется вместе с фоном
  useLayoutEffect(() => {
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!bar || !root.current) return
    const before = bar.content
    bar.content = getComputedStyle(root.current).getPropertyValue('--table').trim()
    return () => {
      bar.content = before
    }
  }, [felt])

  const started = now >= found.startsAt
  const showResult = finished && local - finishedAt >= (RESULT_DELAY[finished.game][finished.reason] ?? 0)
  const table = { found, now, over, blocked: finished?.reason === 'blocked', presence }

  return (
    <div className="game" data-felt={felt} ref={root}>
      <header className="gt dark">
        <Logo to="/lobby" />
        <div className="bank">
          {bot ? (
            <span className="tag n">{words.bot}</span>
          ) : (
            <>
              <span className="mute" style={{ color: 'var(--gs)' }}>
                Банк
              </span>
              <Coin size={24}>{money(stake * 2)}</Coin>
            </>
          )}
        </div>
        <div className="row" style={{ gap: 0 }}>
          {!bot && chatOn && (
            <button
              type="button"
              className={`ib monly ${unread ? 'dot' : ''}`}
              aria-label={unread ? `Чат, новых сообщений: ${unread}` : 'Чат'}
              onClick={() => setPanel('chat')}
            >
              <Icon name="chat" />
            </button>
          )}
          <button type="button" className="ib" aria-label={words.fair} onClick={() => setPanel('fair')}>
            <Icon name="shield" />
          </button>
          <button
            type="button"
            className={`ib ${sound ? '' : 'off'}`}
            aria-label={sound ? 'Выключить звук' : 'Включить звук'}
            onClick={() => setSettings({ sound: !sound })}
          >
            <Icon name="sound" />
          </button>
          <button
            ref={palette}
            type="button"
            className="ib"
            aria-label="Фон стола"
            aria-expanded={panel === 'felt'}
            onClick={() => (panel === 'felt' ? closeFelts() : setPanel('felt'))}
          >
            <Icon name="felt" />
          </button>
          <Link
            className="ib desk"
            to="/rules"
            search={game === 'nardy' ? { game } : {}}
            target="_blank"
            aria-label="Правила, откроются в новой вкладке"
          >
            <Icon name="book" />
          </Link>
          <button
            type="button"
            className="ib"
            aria-label="Сдаться"
            disabled={over}
            onClick={() => setPanel('resign')}
          >
            <Icon name="flag" />
          </button>
        </div>
      </header>

      {found.game === 'nardy' ? (
        <NardyTable {...table} view={view?.game === 'nardy' ? view : null} />
      ) : (
        <DominoTable {...table} view={view?.game === 'domino' ? view : null} />
      )}

      {panel === 'felt' && <FeltPanel trying={trying} onTry={setTrying} onClose={closeFelts} />}
      {panel === 'chat' && (
        <Dialog label="Чат" onClose={() => setPanel(null)}>
          <DialogHead title="Чат" onClose={() => setPanel(null)} />
          <Chat matchId={matchId} game={game} you={you} light closed={over} />
        </Dialog>
      )}
      {panel === 'fair' && (
        <Dialog label={words.fair} onClose={() => setPanel(null)}>
          <DialogHead title={words.fixed} onClose={() => setPanel(null)} />
          <p>
            {game === 'nardy'
              ? `Каждый бросок считается из секрета сервера, ${bot ? 'случайного числа вашего браузера' : 'случайных чисел обоих игроков'} и номера броска. Подобрать кубики по ходу партии нельзя.`
              : `Кости перемешаны до первого хода из секрета сервера и ${bot ? 'случайного числа вашего браузера' : 'случайных чисел обоих игроков'}. Поменять их по ходу партии нельзя.`}
          </p>
          <div className="f">
            <b className="sm">Отпечаток секрета</b>
            <code className="hash">{found.dealHash}</code>
          </div>
          <p className="mute sm">{words.after}</p>
          <CopyButton className="b sec full" text={found.dealHash}>
            Скопировать отпечаток
          </CopyButton>
        </Dialog>
      )}
      {panel === 'resign' && (
        <Dialog label="Сдаться" onClose={() => setPanel(null)}>
          <div className="mid col">
            <h2>Сдаться?</h2>
            <p className="mute">
              {bot ? 'Партия закончится.' : `Банк ${money(stake * 2)} монет заберёт ${opponent.nickname}.`}{' '}
              Вернуться в партию будет нельзя.
            </p>
          </div>
          <div className="acts">
            <button
              type="button"
              className="b out"
              disabled={!started || !view}
              onClick={() => send('match:resign', { matchId })}
            >
              Сдаться
            </button>
            <button type="button" className="b" data-autofocus onClick={() => setPanel(null)}>
              Играть дальше
            </button>
          </div>
        </Dialog>
      )}
      {offlineSince !== null && !over && local - offlineSince > 700 && (
        <Dialog label="Связь пропала">
          <div className="mid col">
            <span style={{ color: 'var(--act)' }}>
              <Icon name="wifi" size={56} />
            </span>
            <h2>Связь пропала</h2>
            <p className="mute">
              {local - offlineSince < 60_000
                ? `Возвращаем вас за стол. Осталось ${clock(offlineSince + 60_000 - local)}, потом засчитаем поражение.`
                : 'Возвращаем вас за стол. Минута на возврат уже прошла, результат узнаем, когда появится связь.'}
            </p>
          </div>
          <button type="button" className="b sec big full" disabled>
            <span className="spin" />
            Подключаемся
          </button>
        </Dialog>
      )}
      {cancelled && <CancelledDialog refund={cancelled.refund} />}
      {finished && showResult && (
        <>
          <ResultDialog
            result={finished}
            opponent={opponent}
            ends={view?.game === 'domino' ? view.ends : null}
            waited={local - finishedAt}
          />
          {/* После итога, а не внутри него: окно, которое открыли последним, лежит сверху. */}
          <LevelUp />
        </>
      )}
    </div>
  )
}

export function CancelledDialog({ refund }: { refund: number }) {
  return (
    <Dialog label="Партия отменена">
      <div className="mid col">
        <CoinIcon size={72} />
        <h2>Партию пришлось отменить</h2>
        <p className="mute">
          Сбой на нашей стороне.{' '}
          {refund > 0 && `Ставка ${money(refund)} вернулась на счёт, рейтинг не изменился.`}
        </p>
      </div>
      <Link className="b big full" to="/lobby">
        В лобби
      </Link>
    </Dialog>
  )
}
