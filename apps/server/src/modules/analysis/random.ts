export type Random = () => number

/** Случайные числа от 0 до 1 с заданным началом: повторный разбор той же партии даёт тот же ответ. */
export function randomFrom(text: string): Random {
  let state = 2166136261
  for (const c of text) state = Math.imul(state ^ (c.codePointAt(0) ?? 0), 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle(list: number[], random: Random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const kept = list[i] as number
    list[i] = list[j] as number
    list[j] = kept
  }
}
