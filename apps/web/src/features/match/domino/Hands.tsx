import type { ReactNode } from 'react'
import { Tile, tileName, tilePair } from '../../../ui/domino.tsx'

/** Кости, которые остались у игрока, и сумма очков. */
export function Remains({ name, tiles, pips }: { name: ReactNode; tiles: string[]; pips: number }) {
  return (
    <div className="row sp" style={{ padding: '10px 0', borderTop: '1px solid var(--line)' }}>
      <div>
        <b>{name}</b>
        <div className="rev" style={{ marginTop: 6 }}>
          {tiles.length ? (
            tiles.map((t) => <NamedTile key={t} tile={t} width={26} />)
          ) : (
            <span className="mute sm">Все кости выложены</span>
          )}
        </div>
      </div>
      <span className="d num" style={{ fontSize: 22 }}>
        {pips}
      </span>
    </div>
  )
}

export function NamedTile({ tile, width }: { tile: string; width: number }): ReactNode {
  const [a, b] = tilePair(tile)
  return (
    <span role="img" aria-label={tileName(tile)}>
      <Tile a={a} b={b} width={width} />
    </span>
  )
}
