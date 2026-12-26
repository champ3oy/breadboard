import { IconFolderFilled } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { dither } from '@/lib/inks';
import { parseCircuit } from '@/model/circuits';
import { blankPcb, type Pcb, parsePcb, syncPcb } from '@/model/pcb';
import { kindOf, type Project } from '@/model/project';
import { readFile } from '@/model/store';
import type { Circuit } from '@/model/types';

/** Its size in the list. One dot of the print is one pixel of this, so the dots stay sharp. */
const W = 80, H = 64;
type Shots = { dots: string; photo: string };
const taken = new Map<string, Promise<Shots | null>>();

/** The project's PCB, or its circuit laid out on one, if it has any parts. */
function boardOf(project: Project): { pcb: Pcb; circuit: Circuit } | null {
  const read = <T,>(run: () => T) => { try { return run(); } catch { return null; } };
  const options = [
    ...project.files.filter((f) => kindOf(f.path) === 'pcb').map((f) => read(() => parsePcb(readFile(f.id)))),
    ...project.files.filter((f) => kindOf(f.path) === 'circuit').map((f) => blankPcb(f.id)),
  ];
  for (const pcb of options) {
    const file = pcb && project.files.find((f) => f.id === pcb.circuit), circuit = file && read(() => parseCircuit(readFile(file.id)));
    if (!pcb || !circuit) continue;
    const synced = syncPcb(pcb, circuit);
    if (synced.parts.length) return { pcb: synced, circuit };
  }
  return null;
}
async function shoot(project: Project): Promise<Shots | null> {
  const board = boardOf(project);
  if (!board) return null;
  const { still } = await import('@/three/stage');
  const photo = await still(board.pcb, board.circuit, W * 4, H * 4);
  return { photo: photo.toDataURL('image/webp', 0.9), dots: dither(photo, W, H).toDataURL() };
}

/** A project's board as a dithered print, which turns into the real thing under the pointer. */
export function Preview({ project }: { project: Project }) {
  const key = `${project.id}${project.updatedAt}`;
  const [shots, setShots] = useState<Shots | null>(null);
  useEffect(() => {
    let on = true;
    if (!taken.has(key)) taken.set(key, shoot(project).catch(() => null)); // Without WebGL there's still the folder.
    void taken.get(key)!.then((s) => { if (on) setShots(s); });
    return () => { on = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div aria-hidden className="relative grid shrink-0 place-items-center text-muted-foreground/40" style={{ width: W, height: H }}>
      {shots ? (
        <>
          <img src={shots.dots} alt="" className="absolute inset-0 size-full transition-opacity duration-200 [image-rendering:pixelated] group-focus-within:opacity-0 group-hover:opacity-0" />
          <img src={shots.photo} alt="" className="absolute inset-0 size-full opacity-0 transition-opacity duration-200 group-focus-within:opacity-100 group-hover:opacity-100" />
        </>
      ) : <IconFolderFilled className="size-9" />}
    </div>
  );
}
