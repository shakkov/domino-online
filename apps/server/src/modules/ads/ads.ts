import { AD_FREE_MATCHES, type AdsInfo } from '@domino/contracts'
import { and, desc, eq } from 'drizzle-orm'
import type { Config } from '../../config.ts'
import type { Db } from '../../db/index.ts'
import { adViews, matches, matchPlayers } from '../../db/schema.ts'
import { hasPlus } from '../plus/access.ts'

/** Кому и когда положена реклама. Саму её показывает браузер в кадре с другого адреса. */
export class Ads {
  private readonly db: Db
  /** Адрес кадра. null: реклама выключена. */
  private readonly frame: string | null

  constructor(db: Db, config: Config) {
    this.db = db
    this.frame = frameUrl(config)
  }

  async infoFor(userId: string): Promise<AdsInfo | null> {
    if (!this.frame || (await hasPlus(this.db, userId))) return null
    const played = await this.recent(userId)
    return { frame: this.frame, free: Math.max(0, AD_FREE_MATCHES - played.length) }
  }

  /** Положена ли реклама после этой партии: она последняя, не из первых трёх, и показа за неё не было. */
  async due(userId: string, matchId: string): Promise<boolean> {
    if (!this.frame || (await hasPlus(this.db, userId))) return false
    const played = await this.recent(userId)
    if (played.length <= AD_FREE_MATCHES || played[0] !== matchId) return false
    const shown = await this.db
      .select({ id: adViews.matchId })
      .from(adViews)
      .where(and(eq(adViews.userId, userId), eq(adViews.matchId, matchId)))
    return shown.length === 0
  }

  /** Засчитывает показ сразу. Вторая вкладка с тем же вопросом получит отказ. */
  async take(userId: string, matchId: string): Promise<boolean> {
    if (!(await this.due(userId, matchId))) return false
    const taken = await this.db
      .insert(adViews)
      .values({ userId, matchId })
      .onConflictDoNothing()
      .returning({ id: adViews.matchId })
    return taken.length > 0
  }

  /** Последние законченные партии, новые первыми. Больше четырёх для ответа не нужно. */
  private async recent(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: matches.id })
      .from(matchPlayers)
      .innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .where(and(eq(matchPlayers.userId, userId), eq(matches.status, 'finished')))
      .orderBy(desc(matches.id))
      .limit(AD_FREE_MATCHES + 1)
    return rows.map((r) => r.id)
  }
}

function frameUrl({ ADS_PROVIDER, ADS_ORIGIN, ADS_GOOGLE_CLIENT }: Config): string | null {
  if (ADS_PROVIDER === 'none' || !ADS_ORIGIN) return null
  const url = new URL('/frame.html', ADS_ORIGIN)
  url.searchParams.set('net', ADS_PROVIDER)
  if (ADS_PROVIDER === 'google-test') url.searchParams.set('client', ADS_GOOGLE_CLIENT)
  return url.href
}
