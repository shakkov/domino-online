/** Проверяемая раздача. Одни и те же функции работают на сервере и в браузере (Web Crypto). */

export type DealProof = { hash: string; secret: string; seeds: [string, string]; tiles: string[] }

const utf8 = new TextEncoder()

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (!/^([0-9a-f]{2})*$/.test(hex)) throw new Error('Ожидалась строка из hex-символов')
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

const randomHex = (size: number) => toHex(crypto.getRandomValues(new Uint8Array(size)))
export const createSecret = () => randomHex(32)
export const createSeed = () => randomHex(16)
export const isSeed = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)

export async function dealHash(matchId: string, secret: string): Promise<string> {
  const data = utf8.encode(`domino-secret-v1|${matchId}|${secret}`)
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
}

/** Порядок костей: Фишер–Йетс на потоке HMAC-SHA-256 без смещения по модулю. */
export async function shuffle(matchId: string, secret: string, seeds: [string, string]): Promise<string[]> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', fromHex(secret), algorithm, false, ['sign'])
  let block: DataView | null = null
  let blockIndex = 0
  let offset = 32
  const next = async () => {
    if (!block || offset === 32) {
      const message = `domino-deal-v1|${matchId}|${seeds[0]}|${seeds[1]}|${blockIndex++}`
      block = new DataView(await crypto.subtle.sign('HMAC', key, utf8.encode(message)))
      offset = 0
    }
    const value = block.getUint32(offset)
    offset += 4
    return value
  }

  const tiles: string[] = []
  for (let high = 0; high <= 6; high++) for (let low = 0; low <= high; low++) tiles.push(`${high}-${low}`)
  for (let i = 27; i >= 1; i--) {
    const range = i + 1
    const limit = Math.floor(2 ** 32 / range) * range
    let x = await next()
    while (x >= limit) x = await next()
    const j = x % range
    const swap = tiles[i] as string
    tiles[i] = tiles[j] as string
    tiles[j] = swap
  }
  return tiles
}

export type DealMove =
  | { type: 'played'; seat: 0 | 1; tile: string }
  | { type: 'drew'; seat: 0 | 1; tiles: string[] }
  | { type: 'passed'; seat: 0 | 1 }

export type DealCheck = {
  ok: boolean
  /** Отпечаток секрета, посчитанный здесь. */
  computedHash: string
  hashOk: boolean
  /** null: сверять не с чем, своего числа здесь нет. */
  ownSeedOk: boolean | null
  orderOk: boolean
  movesOk: boolean
  /** Был ли сохранён отпечаток до игры. */
  full: boolean
}

/** seed: null, если сервер отклонил число этой вкладки: оно опоздало или раньше пришло число из другой. */
export type SavedDeal = { hash: string; seed: string | null; accepted: boolean }

export async function verifyDeal(input: {
  matchId: string
  proof: DealProof
  you: 0 | 1
  saved: SavedDeal | null
  moves: DealMove[]
  finalHands: [string[], string[]]
}): Promise<DealCheck> {
  const { matchId, proof, you, saved, moves, finalHands } = input
  const computedHash = await dealHash(matchId, proof.secret)
  const order = await shuffle(matchId, proof.secret, proof.seeds)
  const hashOk = computedHash === (saved?.hash ?? proof.hash) && proof.hash === computedHash
  const received = proof.seeds[you]
  // Число, которое сервер подтвердил, обязано попасть в раздачу. Неподтверждённое могло не успеть.
  const ownSeedOk = saved?.seed ? received === saved.seed || (!saved.accepted && received === '') : null
  const orderOk = order.join() === proof.tiles.join()
  const movesOk = replay(order, moves, finalHands)
  return {
    ok: hashOk && ownSeedOk !== false && orderOk && movesOk,
    computedHash,
    hashOk,
    ownSeedOk,
    orderOk,
    movesOk,
    full: saved !== null,
  }
}

function replay(order: string[], moves: DealMove[], finalHands: [string[], string[]]): boolean {
  const hands = [new Set(order.slice(0, 7)), new Set(order.slice(7, 14))] as const
  const boneyard = order.slice(14)
  for (const move of moves) {
    const hand = hands[move.seat]
    if (move.type === 'played' && !hand.delete(move.tile)) return false
    if (move.type === 'drew') {
      for (const tile of move.tiles) {
        if (boneyard.shift() !== tile) return false
        hand.add(tile)
      }
    }
  }
  return finalHands.every((hand, seat) => {
    const expected = hands[seat as 0 | 1]
    return hand.length === expected.size && hand.every((tile) => expected.has(tile))
  })
}
