import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { queries } from '../../lib/api.ts'
import { clock } from '../../lib/format.ts'
import { useNow } from '../../lib/hooks.ts'
import { useSettings } from '../../lib/settings.ts'
import { Icon } from '../../ui/icons.tsx'
import { Dialog } from '../../ui/ui.tsx'
import { leaveRematch } from '../match/socket.ts'
import { live, useLive } from '../match/store.ts'
import { AdFrame } from './AdFrame.tsx'
import { type Goal, LOAD_MS, signal, stopAds, useAds } from './ads.ts'
import { FullDialog } from './FullDialog.tsx'
import { containerId, loadForeign } from './foreign.ts'
import { PauseScreen } from './PauseScreen.tsx'

/** Раньше этого объявление не закрыть. */
const CLOSE_AFTER = 5

/** Реклама и пауза перед реваншем: поверх любой страницы. */
export function AdLayer() {
  const { ad, prepared } = useAds()
  const ads = useQuery({ ...queries.me, enabled: false }).data?.ads
  const paused = useLive((s) => s.pause !== null)
  const asking = ad?.step === 'consent'
  return (
    <>
      {ads?.frame && (prepared || ad) && !asking && <FullAd frame={ads.frame} />}
      {ads && asking && <ConsentDialog onDone={() => signal('chosen')} />}
      {paused && !ad && <PauseScreen />}
    </>
  )
}

const HEADING: Record<Goal, string> = {
  lobby: 'Возвращаемся в лобби',
  search: 'Начинаем поиск',
  bot: 'Готовим партию',
  rematch: 'Реванш согласован',
}

function FullAd({ frame }: { frame: string }) {
  const ad = useAds((s) => s.ad)
  const personal = useSettings((s) => s.adConsent === 'personal')
  const shown = ad?.step === 'shown'
  const rematch = ad?.goal === 'rematch'
  return (
    <FullDialog label="Реклама" open={ad !== null}>
      <div className={`stage adf ${shown ? '' : 'wait'}`}>
        <header className="adh">
          {rematch ? <RematchClock /> : <span className="sm">Реклама</span>}
          {shown && <CloseAd />}
        </header>
        <main className="adm">
          <AdFrame
            frame={frame}
            format="full"
            personal={personal}
            wanted={ad?.step === 'opening' || shown}
            onSay={(what) => signal(what === 'done' ? 'closed' : what)}
          />
        </main>
        <footer className="adfo">
          <span className="mute sm">
            {rematch ? 'Реклама. Ставка спишется, когда вернутся оба' : 'Реклама открывается после партии'}
          </span>
          <NoAds onLeave={leaveAd} />
        </footer>
        {ad && !shown && (
          <div className="ctr adw">
            <span className="spin" aria-hidden="true" />
            <div role="status">
              <h2>{HEADING[ad.goal]}</h2>
            </div>
            <p className="mute">
              Сейчас может открыться реклама.{' '}
              {rematch ? 'Ставка спишется, когда вернутся оба.' : 'Итог партии уже сохранён.'}
            </p>
          </div>
        )}
      </div>
    </FullDialog>
  )
}

const NoAds = ({ onLeave }: { onLeave?: () => void }) => (
  <Link
    to="/plus"
    className="row"
    style={{ gap: 6, minHeight: 44 }}
    onClick={(e) => {
      // С этими клавишами подписка открывается в новой вкладке, а реклама здесь остаётся.
      if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) onLeave?.()
    }}
  >
    Играть без рекламы
  </Link>
)
/** Игрок ушёл с рекламы по ссылке: прежний путь отменяется, а от реванша он отказался. */
function leaveAd() {
  stopAds()
  const { pause } = live.get()
  if (pause) leaveRematch(pause.matchId)
}

function RematchClock() {
  const until = useLive((s) => s.pause?.until ?? 0)
  const lost = useLive((s) => !s.pause || s.pause.lost !== null)
  const now = useNow() + useLive((s) => s.offset)
  return (
    <span className="sm">
      <b>{lost ? 'Реванш не начнётся' : 'Реванш согласован'}</b>
      <br />
      <span className="num">
        {lost ? 'Ставка не списана' : `Начнётся через ${clock(until - now)} или раньше`}
      </span>
    </span>
  )
}

/** Сначала отсчёт, потом на том же месте кнопка. */
function CloseAd() {
  const [from] = useState(Date.now)
  const left = Math.ceil(CLOSE_AFTER - (useNow() - from) / 1000)
  const button = useRef<HTMLButtonElement>(null)
  const ready = left <= 0
  useEffect(() => {
    // Фокус не отнимаем у того, кто уже в объявлении.
    if (ready && document.activeElement?.tagName !== 'IFRAME') button.current?.focus()
  }, [ready])
  return ready ? (
    <button ref={button} type="button" className="b lt" onClick={() => signal('closed')}>
      <Icon name="x" size={20} />
      Закрыть
    </button>
  ) : (
    <span className="adc num" role="timer">
      Закрыть можно через {left}
    </span>
  )
}

/** Вопрос о cookies до первого показа. Кнопки одинаковые: выбор ничего не навязывает. */
export function ConsentDialog({ onDone }: { onDone?: () => void }) {
  const set = useSettings((s) => s.set)
  const choose = (adConsent: 'personal' | 'basic') => {
    set({ adConsent })
    onDone?.()
  }
  return (
    <Dialog label="Реклама и cookies">
      <div className="col" style={{ gap: 10 }}>
        {/* Фокус на заголовке: рамка на одной из кнопок подсказывала бы ответ. */}
        <h2 tabIndex={-1} data-autofocus style={{ outline: 0 }}>
          Реклама и cookies
        </h2>
        <p>
          Игра бесплатная, поэтому после партий мы показываем рекламу. Рекламная сеть может сохранить на
          устройстве cookies, чтобы подбирать объявления.
        </p>
        <p className="mute">
          Ник, монеты и история партий сети не передаются. Без согласия реклама останется, но не под вас.
        </p>
      </div>
      <div className="acts">
        <button type="button" className="b sec" onClick={() => choose('basic')}>
          Не разрешать
        </button>
        <button type="button" className="b sec" onClick={() => choose('personal')}>
          Разрешить
        </button>
      </div>
      <Link
        to="/profile/settings/ads"
        style={{ textAlign: 'center', minHeight: 44, lineHeight: '44px' }}
        onClick={() => useAds.setState({ ad: null })}
      >
        Подробнее и настройки
      </Link>
    </Dialog>
  )
}

/**
 * Рекламная ссылка внизу итога партии. Чужого кода на странице нет: сайт рекламодателя открывается отдельно,
 * только по нажатию, и не узнаёт, откуда пришёл игрок. Монеты за нажатие рекламные сети давать запрещают.
 */
export function AdLink() {
  const me = useQuery(queries.me).data
  const link = me?.ads?.link
  // Реклама ещё выключена: место и кнопка остаются, но никуда не ведут.
  const soon = !!me && !me.ads && !me.plus.active
  if (!link && !soon) return null
  return (
    <aside className="adb" aria-label="Реклама">
      <div className="row sp">
        <span className="sm mute">Реклама</span>
        <NoAds />
      </div>
      {link ? (
        <>
          <a className="b out full" href={link} target="_blank" rel="noopener noreferrer sponsored nofollow">
            Открыть сайт рекламодателя
          </a>
          <span className="sm mute">Откроется в новой вкладке. Какой это сайт, выбирает рекламная сеть.</span>
        </>
      ) : (
        <>
          <button type="button" className="b out full" disabled aria-describedby="ads-soon">
            Открыть сайт рекламодателя
          </button>
          <span id="ads-soon" className="sm mute">
            Скоро. Сейчас реклама выключена.
          </span>
        </>
      )}
    </aside>
  )
}

/** Код рекламной сети в лобби: загружается, когда на экране нет ничего важнее. */
export function LobbyCode({ calm }: { calm: boolean }) {
  const codes = useQuery(queries.me).data?.ads?.codes
  const agreed = useSettings((s) => s.adCode)
  const box = useRef<HTMLDivElement>(null)
  // Сеть может ответить пустым кодом: пока баннера нет, не показываем и подпись к нему.
  const [filled, setFilled] = useState(false)
  const wanted = calm && !!codes && agreed === true
  useEffect(() => {
    if (!wanted) return
    const watch = new MutationObserver(() => setFilled(!!box.current?.childElementCount))
    if (box.current) watch.observe(box.current, { childList: true })
    loadForeign()
    return () => watch.disconnect()
  }, [wanted])
  if (!codes?.native || !agreed) return null
  return (
    <aside className="adb" aria-label="Реклама" hidden={!filled}>
      <div className="row sp">
        <span className="sm mute">Реклама</span>
        <NoAds />
      </div>
      <div ref={box} id={containerId(codes.native)} />
    </aside>
  )
}

/** Вопрос перед первой загрузкой кода рекламной сети. */
export function CodeDialog() {
  const set = useSettings((s) => s.set)
  return (
    <Dialog label="Реклама и cookies">
      <div className="col" style={{ gap: 10 }}>
        <h2 tabIndex={-1} data-autofocus style={{ outline: 0 }}>
          Реклама и cookies
        </h2>
        <p>
          Игра бесплатная, поэтому в лобби мы показываем рекламу. Код рекламной сети может сохранять cookies,
          открывать рекламу в новой вкладке, когда вы нажимаете, видит то, что есть на экране, и может
          действовать на странице за вас.
        </p>
        <p className="mute">
          В партии, кошельке и настройках его нет. Без согласия останется только кнопка «Реклама» после
          партии.
        </p>
        <Link to="/privacy">Что узнаёт сеть</Link>
      </div>
      <div className="acts">
        <button type="button" className="b sec" onClick={() => set({ adCode: false })}>
          Не разрешать
        </button>
        <button type="button" className="b sec" onClick={() => set({ adCode: true })}>
          Разрешить
        </button>
      </div>
    </Dialog>
  )
}

/** Небольшой блок внизу лобби. Место занимает сразу, а без объявления исчезает целиком. */
export function LobbyAd() {
  const ads = useQuery(queries.me).data?.ads
  const consent = useSettings((s) => s.adConsent)
  if (!ads?.frame || ads.free > 0 || !consent) return null
  return <Banner key={consent} frame={ads.frame} personal={consent === 'personal'} />
}
function Banner({ frame, personal }: { frame: string; personal: boolean }) {
  const [state, setState] = useState<'wait' | 'shown' | 'empty'>('wait')
  useEffect(() => {
    const timer = setTimeout(() => setState((s) => (s === 'wait' ? 'empty' : s)), LOAD_MS)
    return () => clearTimeout(timer)
  }, [])
  if (state === 'empty') return null
  return (
    <aside className="adb" aria-label="Реклама">
      <div className="row sp">
        <span className="sm mute">Реклама</span>
        <NoAds />
      </div>
      <div className="adbn">
        <AdFrame
          frame={frame}
          format="banner"
          personal={personal}
          wanted
          onSay={(what) => what !== 'done' && setState(what)}
        />
      </div>
    </aside>
  )
}
