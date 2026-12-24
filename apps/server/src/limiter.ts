/** Счётчик событий на ключ в скользящем окне. Хранится в памяти одного сервера. */
export class Limiter {
  private readonly max: number
  private readonly windowMs: number
  private readonly hits = new Map<string, number[]>()

  constructor(max: number, windowMs: number) {
    this.max = max
    this.windowMs = windowMs
  }

  private recent(key: string): number[] {
    const from = Date.now() - this.windowMs
    return (this.hits.get(key) ?? []).filter((t) => t > from)
  }

  isFull(key: string): boolean {
    return this.recent(key).length >= this.max
  }

  add(key: string) {
    // Старые ключи убираем по пути, чтобы память не росла от случайных адресов.
    if (this.hits.size > 10_000) {
      for (const old of this.hits.keys()) if (!this.recent(old).length) this.hits.delete(old)
    }
    this.hits.set(key, [...this.recent(key), Date.now()])
  }

  /** Учитывает событие. false, если предел уже достигнут. */
  take(key: string): boolean {
    if (this.isFull(key)) return false
    this.add(key)
    return true
  }

  /** Возвращает одно место: событие не состоялось или не считается. */
  release(key: string) {
    this.hits.set(key, this.recent(key).slice(0, -1))
  }

  forget(key: string) {
    this.hits.delete(key)
  }
}
