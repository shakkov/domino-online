import type { Game } from '@domino/contracts'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

type Settings = {
  /** Игра, выбранная последней. */
  game: Game
  sound: boolean
  hints: boolean
  colorDots: boolean
  chat: boolean
  /** Показывать скины соперника. */
  rivalSkins: boolean
  /** Последняя выбранная ставка. */
  stake: number | null
  /** Последняя своя сумма и была ли она последним выбором. */
  ownStake: number | null
  own: boolean
  /** Можно ли подбирать рекламу под игрока. null: ещё не спрашивали. */
  adConsent: 'personal' | 'basic' | null
  /** Можно ли загружать в лобби код рекламной сети. null: ещё не спрашивали. */
  adCode: boolean | null
  set: (patch: Partial<Omit<Settings, 'set'>>) => void
}

/** Настройки игры живут в браузере, на сервер не уходят. */
export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      game: 'domino',
      sound: true,
      hints: true,
      colorDots: true,
      chat: true,
      rivalSkins: true,
      stake: null,
      ownStake: null,
      own: false,
      adConsent: null,
      adCode: null,
      set: (patch) => set(patch),
    }),
    { name: 'domino-settings' },
  ),
)
