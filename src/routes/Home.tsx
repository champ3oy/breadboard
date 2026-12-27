import { IconDotsFilled, IconFileUploadFilled, IconPlusFilled, IconTrashFilled } from '@tabler/icons-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Preview } from '@/editor/Preview';
import { timeAgo, useNow } from '@/lib/relativeTime';
import { useLingerList } from '@/lib/motion';
import { Shell } from '@/lib/shell';
import { cn } from '@/lib/utils';
import { kindOf, type Project } from '@/model/project';
import { EmptyBoard } from './Boards';
import { LeaveProject } from './Share';
import { useProjects } from '@/lib/session';
import { browserProjects, createProject, deleteProject, downloadProject, duplicateProject, importProject, moveBrowserProjects } from '@/model/store';

/** "2 circuits, 1 PCB, 1 code file" */
function contents({ files }: Project): string {
  const count = (kind: string) => files.filter((f) => kindOf(f.path) === kind).length;
  const say = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
  return [...say(count('circuit'), 'circuit', 'circuits'), ...say(count('pcb'), 'PCB', 'PCBs'), ...say(count('case'), 'case', 'cases'), ...say(count('model'), '3D model', '3D models'), ...say(count('code'), 'code file', 'code files')].join(', ') || 'Empty';
}

export function Home() {
  const navigate = useNavigate();
  const now = useNow();
  const projects = useProjects();
  const [stray, setStray] = useState(() => browserProjects().length), [moving, setMoving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [confirm, setConfirm] = useState<Project | null>(null), [quitting, setQuitting] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { document.title = 'breadboard'; }, []);

  const shown = useLingerList(projects, 260);
  /** Runs something that can fail with a message worth showing. */
  function attempt(run: () => void) {
    setError(null);
    try { run(); } catch (e) { setError((e as Error).message); }
  }
  async function moveHere() {
    setError(null);
    setMoving(true);
    try { await moveBrowserProjects(); } catch (e) { setError((e as Error).message); }
    setMoving(false);
    setStray(browserProjects().length);
  }
  function start(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name')).replace(/\s+/g, ' ').trim();
    if (!name) return;
    setNaming(false);
    attempt(() => navigate(`/p/${createProject(name).id}`));
  }

  return (
    <Shell>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <section className="mx-auto flex min-h-full w-full max-w-[760px] flex-col px-4 pt-10 pb-8 sm:px-8">
          <div className="mb-8 flex items-center gap-2">
            <h1 className="enter min-w-0 flex-1 font-heading text-3xl font-medium tracking-tight">Projects</h1>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="secondary" size="icon-lg" aria-label="Add a project" title="Add a project"><IconPlusFilled /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 rounded-xl p-1" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuItem className="gap-2 rounded-lg" onSelect={() => setNaming(true)}><IconPlusFilled /> New project</DropdownMenuItem>
                <DropdownMenuItem className="gap-2 rounded-lg" onSelect={() => file.current?.click()}><IconFileUploadFilled /> Open a file</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const picked = e.target.files?.[0]; e.target.value = ''; void picked?.text().then((text) => attempt(() => navigate(`/p/${importProject(text).id}`))); }} />
          </div>
          {error && <p role="alert" className="enter mb-4 text-sm text-destructive">{error}</p>}
          {stray > 0 && (
            <div className="enter mb-6 flex items-center gap-4 rounded-xl bg-muted p-4 max-sm:flex-col max-sm:items-start">
              <p className="min-w-0 flex-1 text-sm"><span className="font-medium">{stray === 1 ? '1 project is' : `${stray} projects are`} only in this browser.</span> <span className="text-muted-foreground">Move {stray === 1 ? 'it' : 'them'} to your account to keep {stray === 1 ? 'it' : 'them'} safe and let an AI help.</span></p>
              <Button size="sm" disabled={moving} onClick={() => void moveHere()}>{moving ? 'Moving…' : 'Move to my account'}</Button>
            </div>
          )}
          {shown.length ? (
            <ul className="flex flex-col gap-0.5">
              {shown.map(({ item: p, leaving, fresh }, i) => (
                <li key={p.id} inert={leaving} className={cn('row', leaving ? '-mb-0.5 grid-rows-[0fr] opacity-0' : fresh ? 'starting:grid-rows-[0fr] starting:opacity-0' : 'enter')} style={fresh ? undefined : { animationDelay: `${Math.min(i, 10) * 35}ms` }}>
                <div className="-mx-2 min-h-0 overflow-clip [overflow-clip-margin:4px]">
                <div className="group relative flex items-center gap-4 rounded-xl px-2 py-2 transition-colors hover:bg-accent/50">
                  <Preview project={p} />
                  <span className="min-w-0 flex-1">
                    <Link to={`/p/${p.id}`} className="block truncate font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-3 focus-visible:after:ring-ring/50">{p.name}</Link>
                    <span className="block truncate text-sm text-muted-foreground">{p.shared && `Shared by ${p.shared.by}${p.shared.role === 'view' ? ', view only' : ''} · `}{contents(p)}</span>
                  </span>
                  <span className="shrink-0 text-sm text-muted-foreground max-sm:hidden">{timeAgo(new Date(p.updatedAt), now)}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label={`More for ${p.name}`} className="relative z-10 grid size-8 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground data-[state=open]:bg-accent"><IconDotsFilled className="size-4" /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44 rounded-xl p-1">
                      <DropdownMenuItem className="rounded-lg" onClick={() => navigate(`/p/${p.id}`)}>Open</DropdownMenuItem>
                      <DropdownMenuItem className="rounded-lg" onClick={() => attempt(() => duplicateProject(p))}>Duplicate</DropdownMenuItem>
                      <DropdownMenuItem className="rounded-lg" onClick={() => downloadProject(p)}>Download</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {p.shared ? <DropdownMenuItem className="rounded-lg text-destructive focus:text-destructive" onClick={() => setQuitting(p)}>Leave</DropdownMenuItem>
                        : <DropdownMenuItem className="gap-2 rounded-lg text-destructive focus:text-destructive" onClick={() => setConfirm(p)}><IconTrashFilled className="size-4" /> Delete</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="enter flex flex-1 flex-col items-center justify-center py-10 text-center">
              <EmptyBoard of="projects" />
              <h2 className="mt-4 font-heading text-xl font-medium tracking-tight">No projects yet</h2>
              <p className="mt-1 text-sm text-muted-foreground">A project holds a device’s circuits, code and PCBs.</p>
              <Button size="lg" className="mt-5" onClick={() => setNaming(true)}><IconPlusFilled /> New project</Button>
            </div>
          )}
        </section>
      </div>
      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent>
          <form onSubmit={start} className="grid gap-4">
            <DialogTitle>New project</DialogTitle>
            <DialogDescription className="sr-only">Name the project.</DialogDescription>
            <Input name="name" aria-label="Project name" placeholder="What are you building?" maxLength={80} autoFocus required className="bg-background" />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setNaming(false)}>Cancel</Button>
              <Button type="submit">Create</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!quitting} onOpenChange={(o) => !o && setQuitting(null)}><DialogContent>{quitting && <LeaveProject project={quitting} onClose={() => setQuitting(null)} />}</DialogContent></Dialog>
      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent>
          <DialogTitle>Delete this project?</DialogTitle>
          <DialogDescription>“{confirm?.name}” and everything in it will be gone for good. Download it first if you might want it back.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { deleteProject(confirm!); setConfirm(null); }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  );
}
