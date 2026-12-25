import { useEffect, useState } from 'react'

/** Текущее время, которое обновляется, пока active. */
export function useNow(active = true, every = 250) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [active, every])
  return now
}

export function useDebounced<T>(value: T, ms: number) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return settled
}

const TEXT_FIELD = 'textarea, input:not([type="radio"], [type="checkbox"])'
/** Сколько Safari закрывает клавиатуру. */
const KEYBOARD_MS = 450

/** Игрок печатает: от входа в текстовое поле до закрытия клавиатуры. */
export function useTyping() {
  const [typing, setTyping] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const start = (e: FocusEvent) => {
      if (!(e.target as Element).matches(TEXT_FIELD)) return
      clearTimeout(timer)
      setTyping(true)
    }
    const stop = (e: FocusEvent) => {
      if (!(e.target as Element).matches(TEXT_FIELD)) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (matchMedia('(pointer: coarse)').matches) {
          // Safari помнит низ экрана над клавиатурой, пока страницу не прокрутят: сдвигаем на точку и обратно.
          const y = window.scrollY
          window.scrollTo({ top: y > 0 ? y - 1 : 1, behavior: 'instant' })
          requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }))
        }
        setTyping(false)
      }, KEYBOARD_MS)
    }
    document.addEventListener('focusin', start)
    document.addEventListener('focusout', stop)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('focusin', start)
      document.removeEventListener('focusout', stop)
    }
  }, [])
  return typing
}
