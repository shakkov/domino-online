import { create } from 'zustand'
import { persist } from 'zustand/middleware'

type Settings = {
  sound: boolean
  hints: boolean
  colorDots: boolean
  chat: boolean
  stake: number | null
  set: (patch: Partial<Omit<Settings, 'set'>>) => void
}

/** Настройки игры живут в браузере, на сервер не уходят. */
export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      sound: true,
      hints: true,
      colorDots: true,
      chat: true,
      stake: null,
      set: (patch) => set(patch),
    }),
    { name: 'domino-settings' },
  ),
)
