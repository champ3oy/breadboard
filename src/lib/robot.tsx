import { cn } from './utils';

/** An agent's own robot, from Milkbox: each letter is a colour, and a dot is empty. */
const ROBOT = ['......Y......', '......p......', '..PPPPPPPPP..', '.PPPPPPPPPPp.', '.PGGGGGGGGPp.', 'pPGYYGGYYGPpp', 'pPGYYGGYYGPpp', '.PGGGGGGGGPp.', '.PPPPPPPPPPp.', '..ppppppppp..', '...PPPPPPP...', '..PPPPYPPPp..', '..PPPPPPPPp..', '..pp....pp...'];
const BODIES = [['#a394f4', '#7363cf'], ['#5b8def', '#3f6bc4'], ['#e07a4b', '#a9522f'], ['#56b88a', '#36875f'], ['#e58bb1', '#b45c84'], ['#4fb3c4', '#2f7f8e']] as const;

/** The same name always gets the same colour. */
export function AgentRobot({ name, className }: { name: string; className?: string }) {
  const [P, p] = BODIES[[...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7) % BODIES.length]!;
  const inks: Record<string, string> = { P, p, G: '#23263a', Y: '#ffd166' };
  return (
    <svg viewBox="0 0 13 14" shapeRendering="crispEdges" aria-hidden className={cn('h-8 w-[30px] shrink-0', className)}>
      {ROBOT.flatMap((row, y) => [...row.matchAll(/([^.])\1*/g)].map((run) => <rect key={`${run.index},${y}`} x={run.index} y={y} width={run[0].length} height={1} fill={inks[run[1]!]} />))}
    </svg>
  );
}
