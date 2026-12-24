import { create } from 'zustand'

type Notice = { id: number; icon: 'coin' | 'check' | 'alert'; text: string }
export const useNotice = create<{ notice: Notice | null }>()(() => ({ notice: null }))

let id = 0
export const toast = (icon: Notice['icon'], text: string) =>
  useNotice.setState({ notice: { id: ++id, icon, text } })
export const clearToast = () => useNotice.setState({ notice: null })
