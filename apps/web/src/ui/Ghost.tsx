import { createContext, type ReactNode, useContext } from 'react'

/** Блок рисуют с образцом данных. */
const Sample = createContext(false)
export const useSample = () => useContext(Sample)

/**
 * Один скелетон на всю игру. Внутрь кладём сам блок экрана с образцом данных: он занимает ровно столько
 * места, сколько займут настоящие, а вместо текста и картинок серые плашки. Нажать и прочитать вслух нельзя.
 */
export const Ghost = ({ when = true, children }: { when?: boolean; children: ReactNode }) =>
  when ? (
    <Sample value={true}>
      <div className="gh" aria-hidden="true" inert>
        {children}
      </div>
    </Sample>
  ) : (
    children
  )

/** Страницу открыли с нуля, и кто игрок, ещё не известно: экран уже на месте, но весь в скелетонах. */
export const Opening = createContext(false)
export const useOpening = () => useContext(Opening)
