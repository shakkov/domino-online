import type { AdsInfo } from '@domino/contracts'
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
      {ads && (prepared || ad) && !asking && <FullAd ads={ads} />}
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

function FullAd({ ads }: { ads: AdsInfo }) {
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
            ads={ads}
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

/** Небольшой блок внизу лобби. Место занимает сразу, а без объявления исчезает целиком. */
export function LobbyAd() {
  const ads = useQuery(queries.me).data?.ads
  const consent = useSettings((s) => s.adConsent)
  if (!ads || ads.free > 0 || !consent) return null
  return <Banner key={consent} ads={ads} personal={consent === 'personal'} />
}
function Banner({ ads, personal }: { ads: AdsInfo; personal: boolean }) {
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
          ads={ads}
          format="banner"
          personal={personal}
          wanted
          onSay={(what) => what !== 'done' && setState(what)}
        />
      </div>
    </aside>
  )
}
