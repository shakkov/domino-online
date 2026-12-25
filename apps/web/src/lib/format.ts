export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** 1000 → «1 000» с неразрывным пробелом. */
export const money = (n: number) =>
  String(Math.abs(n))
    .replace(/\B(?=(\d{3})+$)/g, '\u00a0')
    .replace(/^/, n < 0 ? '−' : '')
export const signed = (n: number) => (n > 0 ? `+${money(n)}` : money(n))

export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function plural(n: number, one: string, few: string, many: string) {
  const d = Math.abs(n) % 100
  const last = d % 10
  if (d > 10 && d < 20) return many
  return last === 1 ? one : last > 1 && last < 5 ? few : many
}

/** «1 день», «2 дня», «5 дней». */
export const days = (n: number) => `${money(n)}\u00a0${plural(n, 'день', 'дня', 'дней')}`
/** «1 монета», «2 монеты», «5 монет»: столько есть. */
export const coins = (n: number) => `${money(n)} ${plural(n, 'монета', 'монеты', 'монет')}`
/** «1 монеты», «2 монет»: столько не хватает. */
export const coinsLack = (n: number) => `${money(n)} ${plural(n, 'монеты', 'монет', 'монет')}`

export const NOT_WHOLE = 'Введите целое число монет, без точек и букв.'
export const isWhole = (text: string) => /^\d+$/.test(text)
/**
 * Набранная сумма без пробелов между разрядами. Точку и буквы не выбрасываем:
 * из «99.5» получилось бы 995, и ошибку никто бы не заметил.
 */
export const typedSum = (value: string, digits: number) => {
  const text = value.replace(/\s/g, '')
  return /^\d*$/.test(text) ? text.replace(/^0+/, '').slice(0, digits) : text.slice(0, 12)
}
/** Та же сумма для поля: целое число с разрядами, остальное как набрано. */
export const shownSum = (text: string) => (isWhole(text) ? money(Number(text)) : text)

const time = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' })
const fullDay = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' })

export const longDate = (iso: string) => fullDay.format(new Date(iso)).replace(/\s*г\.$/, '')

/** «1 января». */
export const shortDay = (iso: string) => day.format(new Date(iso))

const monthOnly = new Intl.DateTimeFormat('ru', { month: 'long', timeZone: 'UTC' })
/** «2027-01» → «Январь». */
export const monthName = (month: string) => {
  const name = monthOnly.format(new Date(`${month.slice(0, 7)}-01T00:00:00Z`))
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** «Сегодня, 14:20», «Вчера, 21:07», «23 декабря, 20:31». */
export function when(iso: string, now = new Date()) {
  const date = new Date(iso)
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.floor((midnight.getTime() - date.getTime()) / 86_400_000) + 1
  const name =
    date >= midnight
      ? 'Сегодня'
      : days <= 1
        ? 'Вчера'
        : date.getFullYear() === now.getFullYear()
          ? day.format(date)
          : longDate(iso)
  return `${name}, ${time.format(date)}`
}
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
