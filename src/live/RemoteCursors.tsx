import { useEffect, useReducer } from 'react';
import type { RoomSession } from './RoomSession';
import { palette } from './protocol';

export function RemoteCursors({ room, viewport }: { room: RoomSession; viewport: { x: number; y: number; zoom: number } }) {
  const [, redraw] = useReducer(n => n + 1, 0);
  useEffect(() => room.subscribePointers(redraw), [room]);
  return <div className="remote-cursors" aria-hidden="true">
    {room.members.map(member => {
      const p = room.pointers.get(member.id);
      if (!p || member.id === room.self) return null;
      return <div key={member.id} className="remote-cursor" style={{ color: palette[member.color],
        transform: `translate(${(p.x + viewport.x) * viewport.zoom}px, ${(p.y + viewport.y) * viewport.zoom}px)` }}>
        {p.tool === 'laser' ? <span className="remote-laser" /> :
          <svg width="18" height="22" viewBox="0 0 18 22"><path d="M2 2 15 11 9 12.5 6 19Z" fill="currentColor" stroke="white" strokeWidth="2" strokeLinejoin="round"/></svg>}
        <span className="cursor-name" style={{ background: palette[member.color] }}>{member.name}</span>
      </div>;
    })}
  </div>;
}
