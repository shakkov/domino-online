import type { AdsInfo } from '@domino/contracts'
import { useEffect, useRef, useState } from 'react'

type Said = 'shown' | 'empty' | 'done'
type Props = {
  ads: AdsInfo
  format: 'full' | 'banner'
  personal: boolean
  /** Пора показывать. До этого кадр только готовится. */
  wanted: boolean
  onSay: (what: Said) => void
}

/** Рекламный кадр с другого адреса. Слышим только его окно и только с его адреса. */
export function AdFrame({ ads, format, personal, wanted, onSay }: Props) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'dead'>('loading')
  const url = new URL(ads.frame)
  const { origin } = url
  url.searchParams.set('format', format)
  url.searchParams.set('personal', personal ? '1' : '0')
  url.searchParams.set('game', location.origin)
  const say = useRef(onSay)
  say.current = onSay
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.origin !== origin || !ref.current || e.source !== ref.current.contentWindow) return
      const what = (e.data as { type?: unknown } | null)?.type
      if (what === 'ready') setState('ready')
      else if (what === 'empty') setState('dead')
      else if (what === 'shown' || what === 'done') say.current(what)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [origin])
  useEffect(() => {
    if (!wanted) return
    if (state === 'dead') say.current('empty')
    if (state === 'ready') ref.current?.contentWindow?.postMessage({ type: 'show' }, origin)
  }, [wanted, state, origin])
  return (
    <iframe
      ref={ref}
      className="adfr"
      title="Реклама"
      src={url.href}
      referrerPolicy="origin"
      // Объявление может открыть новую вкладку, но не увести страницу игры.
      // Без согласия cookies сети живут только до закрытия кадра. Safari чужие cookies и так не принимает.
      {...{ credentialless: !personal }}
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    />
  )
}
