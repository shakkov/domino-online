import type { RematchCloseReason, RematchState, Seat } from '@domino/contracts'
import { AppError } from '../../errors.ts'
import type { Log } from '../../log.ts'
import type { Realtime } from '../../realtime/realtime.ts'
import type { Ads } from '../ads/ads.ts'
import type { Wallet } from '../wallet/wallet.ts'
import type { FinishedMatch, Matches } from './match.ts'
import type { Timing } from './timing.ts'

type Offer = {
  match: Omit<FinishedMatch, 'users'> & { users: [string, string] }
  status: 'open' | 'offered' | 'starting' | 'paused'
  by: Seat | null
  /** Кто уже вернулся за стол после рекламы. */
  ready: [boolean, boolean]
  expiresAt: number
  timer: ReturnType<typeof setTimeout>
}

/** Реванш: 20 секунд после партии с человеком. Живёт только в памяти. */
export class Rematches {
  private readonly matches: Matches
  private readonly wallet: Wallet
  private readonly ads: Ads
  private readonly rt: Realtime
  private readonly log: Log
  private readonly timing: Timing
  private readonly offers = new Map<string, Offer>()
  private readonly byUser = new Map<string, string>()

  constructor(matches: Matches, wallet: Wallet, ads: Ads, rt: Realtime, log: Log, timing: Timing) {
    this.ads = ads
    this.timing = timing
    this.matches = matches
    this.wallet = wallet
    this.rt = rt
    this.log = log
  }

  async open(match: FinishedMatch) {
    const [a, b] = match.users
    if (!a || !b) return
    const expiresAt = Date.now() + this.timing.rematch
    const offer: Offer = {
      match: { ...match, users: [a, b] },
      status: 'open',
      by: null,
      ready: [false, false],
      expiresAt,
      timer: setTimeout(() => this.close(match.id, 'expired'), this.timing.rematch),
    }
    this.offers.set(match.id, offer)
    this.byUser.set(a, match.id)
    this.byUser.set(b, match.id)
    if (!this.rt.isOnline(a) || !this.rt.isOnline(b)) return this.close(match.id, 'opponent_unavailable')
    this.publish(offer)
    await this.closeIfPoor(offer)
  }

  async offer(userId: string, matchId: string) {
    const { offer, seat } = this.find(userId, matchId)
    if (offer.status !== 'open' && offer.status !== 'offered') throw new AppError('REMATCH_UNAVAILABLE')
    if (offer.status === 'offered' && offer.by !== seat) return this.agree(offer)
    offer.status = 'offered'
    offer.by = seat
    this.publish(offer)
  }

  cancel(userId: string, matchId: string) {
    const { offer, seat } = this.find(userId, matchId)
    if (offer.status !== 'offered' || offer.by !== seat) throw new AppError('REMATCH_UNAVAILABLE')
    offer.status = 'open'
    offer.by = null
    this.publish(offer)
  }

  decline(userId: string, matchId: string) {
    const { offer, seat } = this.find(userId, matchId)
    if (offer.status === 'starting') throw new AppError('REMATCH_UNAVAILABLE')
    this.close(matchId, 'declined', seat)
  }

  /** Игрок досмотрел рекламу. Вернулись оба: играем. */
  async ready(userId: string, matchId: string) {
    const { offer, seat } = this.find(userId, matchId)
    if (offer.status !== 'paused') throw new AppError('REMATCH_UNAVAILABLE')
    offer.ready[seat] = true
    if (offer.ready[0] && offer.ready[1]) return this.start(offer)
    this.publish(offer)
  }

  /** Реклама могла увести игрока со страницы: в паузе ждём его возвращения до конца срока. */
  offline(userId: string) {
    const offer = this.offers.get(this.byUser.get(userId) ?? '')
    if (offer?.status === 'paused') offer.ready[offer.match.users[0] === userId ? 0 : 1] = false
    else this.leave(userId)
  }

  /** Игрок занялся другим поиском, комнатой или партией. */
  leave(userId: string) {
    const id = this.byUser.get(userId)
    const offer = id && this.offers.get(id)
    if (offer && offer.status !== 'starting') this.close(offer.match.id, 'opponent_unavailable')
  }

  resend(userId: string) {
    const id = this.byUser.get(userId)
    const offer = id && this.offers.get(id)
    if (offer) this.sendTo(offer, offer.match.users[0] === userId ? 0 : 1, true)
  }

  stop() {
    for (const o of this.offers.values()) clearTimeout(o.timer)
    this.offers.clear()
    this.byUser.clear()
  }

  /** Согласны оба. Если кому-то положена реклама, сначала пауза: ставки спишем, когда вернутся оба. */
  private async agree(offer: Offer) {
    const { id, users } = offer.match
    offer.status = 'starting'
    clearTimeout(offer.timer)
    const due = await Promise.all(users.map((u) => this.ads.due(u, id))).catch((err) => {
      this.log.error({ err, matchId: id }, 'ads check failed')
      return [false, false]
    })
    if (this.offers.get(id) !== offer) return
    if (!due.includes(true)) return this.start(offer)
    offer.status = 'paused'
    offer.ready = [!due[0], !due[1]]
    offer.expiresAt = Date.now() + this.timing.rematchPause
    offer.timer = setTimeout(() => this.late(offer), this.timing.rematchPause)
    this.publish(offer)
  }

  /** Срок паузы вышел. Кто вернулся, узнаёт, что не дождался, а кто опоздал, что время вышло. */
  private late(offer: Offer) {
    if (offer.status !== 'paused') return
    const personal = offer.ready.map((ready): RematchCloseReason => (ready ? 'opponent_late' : 'own_late'))
    this.close(offer.match.id, 'expired', null, personal)
  }

  private async start(offer: Offer) {
    const { id, game, mode, stake, users } = offer.match
    offer.status = 'starting'
    clearTimeout(offer.timer)
    try {
      await this.matches.create({ game, mode, stake, users, rematchOf: id })
      this.close(id, 'started')
    } catch (e) {
      if (!(e instanceof AppError)) this.log.error({ err: e, matchId: id }, 'rematch failed')
      const poor = e instanceof AppError && e.code === 'INSUFFICIENT_FUNDS' ? e.userId : undefined
      if (poor) this.closeForFunds(offer, [poor])
      else this.close(id, 'opponent_unavailable')
      throw new AppError('MATCH_NOT_FOUND')
    }
  }

  private async closeIfPoor(offer: Offer) {
    const { users, stake } = offer.match
    const balances = await Promise.all(users.map((u) => this.wallet.balance(u)))
    const poor = users.filter((_, i) => (balances[i] ?? 0) < stake)
    if (poor.length && offer.status !== 'starting') this.closeForFunds(offer, poor)
  }

  private closeForFunds(offer: Offer, poor: string[]) {
    const { id, users } = offer.match
    this.close(
      id,
      'opponent_unavailable',
      null,
      users.map((u) => (poor.includes(u) ? 'own_funds' : null)),
    )
  }

  private close(
    matchId: string,
    reason: RematchCloseReason,
    by: Seat | null = null,
    personal: (RematchCloseReason | null)[] = [],
  ) {
    const offer = this.offers.get(matchId)
    if (!offer) return
    clearTimeout(offer.timer)
    this.offers.delete(matchId)
    for (const seat of [0, 1] as const) {
      const userId = offer.match.users[seat]
      if (this.byUser.get(userId) === matchId) this.byUser.delete(userId)
      this.rt.send(userId, 'rematch:state', {
        matchId,
        status: 'closed',
        by,
        reason: personal[seat] ?? reason,
        expiresAt: offer.expiresAt,
        serverNow: Date.now(),
      })
    }
  }

  private publish(offer: Offer) {
    this.sendTo(offer, 0)
    this.sendTo(offer, 1)
  }

  private sendTo(offer: Offer, seat: Seat, again = false) {
    if (offer.status === 'paused') {
      return this.rt.send(offer.match.users[seat], 'rematch:pause', {
        matchId: offer.match.id,
        stake: offer.match.stake,
        until: offer.expiresAt,
        serverNow: Date.now(),
        ready: offer.ready[seat],
        again,
      })
    }
    const state: RematchState = {
      matchId: offer.match.id,
      status: offer.status === 'open' ? 'open' : 'offered',
      by: offer.by,
      reason: null,
      expiresAt: offer.expiresAt,
      serverNow: Date.now(),
    }
    this.rt.send(offer.match.users[seat], 'rematch:state', state)
  }

  private find(userId: string, matchId: string): { offer: Offer; seat: Seat } {
    const offer = this.offers.get(matchId)
    if (!offer) throw new AppError('REMATCH_UNAVAILABLE')
    if (offer.match.users[0] === userId) return { offer, seat: 0 }
    if (offer.match.users[1] === userId) return { offer, seat: 1 }
    throw new AppError('MATCH_NOT_FOUND')
  }
}
