import { type ReactNode, useEffect, useRef } from 'react'
import { useHoldToasts } from '../progress/rewards.ts'

/** Окно на весь экран. Клавишей Escape не закрывается. Закрытое держит содержимое наготове. */
export function FullDialog(props: { label: string; open?: boolean; children: ReactNode }) {
  const { label, open = true, children } = props
  const ref = useRef<HTMLDialogElement>(null)
  useHoldToasts(open)
  useEffect(() => {
    const el = ref.current
    if (!open) return
    if (!el?.open) el?.showModal()
    return () => el?.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="full"
      aria-label={label}
      onCancel={(e) => e.preventDefault()}
      onClose={(e) => {
        // Браузер может закрыть окно и сам, после второго Escape подряд.
        const el = e.currentTarget
        if (open && !el.open && el.isConnected) el.showModal()
      }}
    >
      {children}
    </dialog>
  )
}
