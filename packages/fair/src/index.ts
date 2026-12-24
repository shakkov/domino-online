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

// ---- нарды

type Dice = [number, number]
/** seat: чей ход. null у розыгрыша первого хода: там первый кубик места 0, второй места 1. */
export type NardyRoll = { n: number; seat: 0 | 1 | null; dice: Dice }
export type NardyProof = { hash: string; secret: string; seeds: [string, string]; rolls: NardyRoll[] }

export async function nardyHash(matchId: string, secret: string): Promise<string> {
  const data = utf8.encode(`nardy-secret-v1|${matchId}|${secret}`)
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
}

/** Бросок номер n. Байты от 252 пропускаются, иначе младшие числа выпадали бы чаще. */
export async function nardyRoll(
  matchId: string,
  secret: string,
  seeds: [string, string],
  n: number,
): Promise<Dice> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('raw', fromHex(secret), algorithm, false, ['sign'])
  const dice: number[] = []
  for (let block = 0; ; block++) {
    const message = `nardy-roll-v1|${matchId}|${seeds[0]}|${seeds[1]}|${n}|${block}`
    for (const byte of new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8.encode(message)))) {
      if (byte < 252) dice.push((byte % 6) + 1)
      const [first, second] = dice
      if (first && second) return [first, second]
    }
  }
}

export type NardyMove =
  | { type: 'opened' | 'rolled'; seat: 0 | 1; n: number; dice: Dice }
  | { type: 'moved'; seat: 0 | 1; moves: { from: number; die: number }[] }
  | { type: 'passed'; seat: 0 | 1 }

export async function verifyNardy(input: {
  matchId: string
  proof: NardyProof
  you: 0 | 1
  saved: SavedDeal | null
  moves: NardyMove[]
  final: { points: [number[], number[]]; off: [number, number] }
}): Promise<DealCheck> {
  const { matchId, proof, you, saved, moves, final } = input
  const computedHash = await nardyHash(matchId, proof.secret)
  const hashOk = computedHash === (saved?.hash ?? proof.hash) && proof.hash === computedHash
  const received = proof.seeds[you]
  const ownSeedOk = saved?.seed ? received === saved.seed || (!saved.accepted && received === '') : null
  const expected = await Promise.all(
    proof.rolls.map((_, n) => nardyRoll(matchId, proof.secret, proof.seeds, n)),
  )
  const orderOk =
    proof.rolls.length > 0 && proof.rolls.every((r, n) => r.n === n && r.dice.join() === expected[n]?.join())
  const movesOk = replayNardy(proof.rolls, moves, final)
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

/** Партия сыграна именно этими бросками: по одному на ход, по очереди, и доска в конце сходится. */
function replayNardy(
  rolls: NardyRoll[],
  moves: NardyMove[],
  final: { points: [number[], number[]]; off: [number, number] },
): boolean {
  const start = () => [15, ...Array<number>(23).fill(0)]
  const points = [start(), start()] as const
  const off = [0, 0]
  let turn: 0 | 1 | null = null
  /** Кубики текущего хода. null: ход сделан, нужен новый бросок. */
  let dice: number[] | null = null
  let n = 0
  for (const move of moves) {
    if (move.type === 'opened' || move.type === 'rolled') {
      const opening = move.type === 'opened'
      const roll = rolls[n]
      const same = roll?.n === move.n && move.n === n && roll.dice.join() === move.dice.join()
      if (!same || roll.seat !== (opening ? null : move.seat)) return false
      n++
      const [a, b] = move.dice
      if (opening) {
        if (turn !== null) return false
        if (a !== b) turn = a > b ? 0 : 1
      } else {
        if (dice || move.seat !== turn) return false
        dice = a === b ? [a, a, a, a] : [a, b]
      }
      continue
    }
    if (!dice || move.seat !== turn) return false
    const mine = points[move.seat]
    for (const { from, die } of move.type === 'moved' ? move.moves : []) {
      const at = dice.indexOf(die)
      if (at === -1 || !mine[from]) return false
      dice.splice(at, 1)
      mine[from]--
      if (from + die < 24) mine[from + die] = (mine[from + die] ?? 0) + 1
      else off[move.seat] = (off[move.seat] ?? 0) + 1
    }
    dice = null
    turn = turn === 0 ? 1 : 0
  }
  return n === rolls.length && points.join('|') === final.points.join('|') && off.join() === final.off.join()
}
