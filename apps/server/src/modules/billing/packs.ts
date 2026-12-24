import type { CoinPack } from '@domino/contracts'

/** Наборы монет. Цены предварительные. Прежние покупки помнят свою цену сами. */
export const PACKS: CoinPack[] = [
  { id: 'coins_8k', coins: 8_000, amount: 1_99, currency: 'USD' },
  { id: 'coins_22k', coins: 22_000, amount: 4_99, currency: 'USD' },
  { id: 'coins_48k', coins: 48_000, amount: 9_99, currency: 'USD' },
  { id: 'coins_105k', coins: 105_000, amount: 19_99, currency: 'USD' },
  { id: 'coins_290k', coins: 290_000, amount: 49_99, currency: 'USD' },
]
