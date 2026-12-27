import { IconArtboardFilled, IconBadge3dFilled, IconChartDots3Filled, IconDownloadFilled, IconFileCodeFilled, IconFilesFilled, IconFolderFilled, IconPackageFilled, IconPlusFilled } from '@tabler/icons-react';
import { ComponentsIcon } from '@/lib/icons';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { CaseEditor } from '@/editor/CaseEditor';
import { CircuitEditor } from '@/editor/CircuitEditor';
import { CodeEditor } from '@/editor/CodeEditor';
import { FileTree, type FileTreeHandle } from '@/editor/FileTree';
import { PcbEditor } from '@/editor/PcbEditor';
import { useProject } from '@/lib/session';
import { Shell } from '@/lib/shell';
import type { Live } from '@/lib/useHistory';
import { ViewOnly } from '@/lib/viewOnly';
import { cn } from '@/lib/utils';
import { ModelEditor } from '@/editor/ModelEditor';
import { blankCase, parseCase } from '@/model/case';
import { blankModel, parseModel } from '@/model/model3d';
import { blankCircuit, newId, parseCircuit } from '@/model/circuits';
import { blankPcb, type Pcb, parsePcb, syncPcb } from '@/model/pcb';
import { addFile, addFolder, type FileKind, folderOf, freePath, kindOf, movePath, nameOf, type Project, type ProjectFile, removePath, treePaths, viewOnly } from '@/model/project';
import { starterSketch } from '@/model/sketch';
import { deleteFile, download, downloadProject, readFile, saveProject, watchFile, writeFile } from '@/model/store';
import type { Circuit } from '@/model/types';
import { EmptyBoard } from './Boards';
import { Share } from './Share';

export function ProjectPage() {
  const { id = '' } = useParams();
  const project = useProject(id);
  if (!project) {
    return (
      <Shell>
        <div className="grid flex-1 place-content-center justify-items-center gap-3 text-center">
          <EmptyBoard of="missing" />
          <p className="text-muted-foreground">This project isn’t in your account.</p>
          <Button asChild variant="secondary"><Link to="/">See your projects</Link></Button>
        </div>
      </Shell>
    );
  }
  return <ViewOnly value={viewOnly(project)}><Workspace key={id} project={project} /></ViewOnly>;
}

type Panel = 'files' | 'components';
const PANELS = [['files', 'Files', IconFilesFilled], ['components', 'Components', ComponentsIcon]] as const;

/** Whether the sidebar fits beside the sheet. The shell's styles use the same width. */
const roomy = () => window.innerWidth >= 900;

/** A folder itself, or the one a file is in. */
const within = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

const readCircuit = (file: ProjectFile): Circuit | undefined => { try { return parseCircuit(readFile(file.id)); } catch { return undefined; } };
const circuitFiles = (p: Project) => p.files.filter((f) => kindOf(f.path) === 'circuit');
const pcbFiles = (p: Project) => p.files.filter((f) => kindOf(f.path) === 'pcb');

function Workspace({ project }: { project: Project }) {
  const navigate = useNavigate();
  const { file: fileId } = useParams();
  const [panel, setPanel] = useState<Panel>('files');
  const [side, setSide] = useState(roomy);
  const [partsSlot, setPartsSlot] = useState<HTMLElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const tree = useRef<FileTreeHandle>(null);
  const latest = useRef(project);
  latest.current = project;

  const update = useCallback((next: Project) => {
    latest.current = next;
    saveProject({ ...next, updatedAt: new Date().toISOString() });
  }, []);
  const saveFile = useCallback((id: string, text: string) => {
    if (!latest.current.files.some((f) => f.id === id)) return;
    writeFile(id, text);
  }, []);

  const file = project.files.find((f) => f.id === fileId);
  const paths = useMemo(() => treePaths(project), [project]);
  const canMakePcb = circuitFiles(project).length > 0, canMakeCase = pcbFiles(project).length > 0, locked = viewOnly(project);
  useEffect(() => { document.title = `${file ? `${nameOf(file.path)} · ` : ''}${project.name} · breadboard`; }, [file, project.name]);
  useEffect(() => { if (!problem) return; const t = setTimeout(() => setProblem(null), 6000); return () => clearTimeout(t); }, [problem]);

  // Where new files go: the folder last clicked in the tree, or the open file's.
  const picked = useRef('');
  useEffect(() => { picked.current = file ? within(file.path) : ''; }, [file]);
  const here = () => (!picked.current || paths.some((p) => p.startsWith(picked.current)) ? picked.current : '');

  function create(kind: FileKind | 'folder', folder = here()) {
    setProblem(locked ? 'There’s no code here to run yet.' : null);
    if (locked) return; // Only running a circuit without any code gets here.
    if (kind === 'folder') {
      setPanel('files');
      setSide(true);
      const path = freePath(project, `${folder}folder/`);
      update(addFolder(project, path));
      setTimeout(() => tree.current?.rename(path), 200); // Once the menu has closed and let go of the focus.
      return;
    }
    const circuits = circuitFiles(project);
    // A new board or sketch is for the circuit that's open, or the first one.
    const source = circuits.find((c) => c.id === file?.id) ?? circuits[0];
    const id = newId(), board = pcbFiles(project).find((f) => f.id === file?.id) ?? pcbFiles(project)[0];
    const text = kind === 'model' ? JSON.stringify(blankModel(source?.id ?? null, board?.id ?? null)) : kind === 'case' ? JSON.stringify(blankCase(board?.id ?? null)) : kind === 'circuit' ? JSON.stringify(blankCircuit()) : kind === 'pcb' ? JSON.stringify(blankPcb(source?.id ?? null)) : starterSketch(source && readCircuit(source));
    const name = kind === 'model' ? 'main.model' : kind === 'case' ? nameOf(board!.path).replace(/pcb$/, 'case') : kind === 'circuit' ? 'main.circuit' : kind === 'pcb' ? nameOf(source!.path).replace(/circuit$/, 'pcb') : 'main.ino';
    writeFile(id, text);
    update(addFile(project, { id, path: freePath(project, folder + name) }));
    navigate(`/p/${project.id}/${id}`);
    if (kind === 'circuit') setPanel('components'); // An empty circuit needs parts next.
  }
  function move(from: string, to: string): boolean {
    try { update(movePath(latest.current, from, to)); return true; } catch (e) { setProblem((e as Error).message); return false; }
  }
  function remove(path: string) {
    const next = removePath(project, path);
    const gone = project.files.filter((f) => !next.files.some((n) => n.id === f.id));
    update(next);
    gone.forEach((f) => deleteFile(f.id));
    if (gone.some((f) => f.id === fileId)) navigate(`/p/${project.id}`, { replace: true });
  }

  if (!file && project.files.length) return <Navigate to={`/p/${project.id}/${(circuitFiles(project)[0] ?? project.files[0]!).id}`} replace />;
  const count = removing?.endsWith('/') ? project.files.filter((f) => f.path.startsWith(removing)).length : 0;
  const menu = (
    <>
      <DropdownMenuItem className="gap-2 rounded-lg" onSelect={() => create('circuit')}><IconChartDots3Filled /> Circuit</DropdownMenuItem>
      <DropdownMenuItem className="gap-2 rounded-lg" onSelect={() => create('code')}><IconFileCodeFilled /> Code</DropdownMenuItem>
      <DropdownMenuItem className="gap-2 rounded-lg" disabled={!canMakePcb} onSelect={() => create('pcb')}><IconArtboardFilled /> PCB{!canMakePcb && <span className="ml-auto text-xs text-muted-foreground">Needs a circuit</span>}</DropdownMenuItem>
      <DropdownMenuItem className="gap-2 rounded-lg" disabled={!canMakeCase} onSelect={() => create('case')}><IconPackageFilled /> Case{!canMakeCase && <span className="ml-auto text-xs text-muted-foreground">Needs a PCB</span>}</DropdownMenuItem>
      <DropdownMenuItem className="gap-2 rounded-lg" onSelect={() => create('model')}><IconBadge3dFilled /> 3D model</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem className="gap-2 rounded-lg" onSelect={() => create('folder')}><IconFolderFilled /> Folder</DropdownMenuItem>
    </>
  );

  const pick = PANELS.findIndex(([id]) => id === panel);
  const rail = <>
    <span aria-hidden className={cn('absolute top-0 size-9 rounded-lg bg-accent transition duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]', !side && 'scale-75 opacity-0')} style={{ translate: `0 ${pick * 40}px` }} />
    {PANELS.map(([id, label, Icon]) => {
    const on = side && panel === id;
    return (
      <button key={id} type="button" aria-label={label} title={label} aria-pressed={on} onClick={() => { setPanel(id); setSide(!on); }}
        className={cn('relative grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50', on ? 'text-foreground' : 'hover:bg-muted')}><Icon className="size-5 transition-transform active:scale-90" /></button>
    );
  })}
  </>;
  const sidebar = (
    <>
      <div className={cn('enter flex min-h-0 flex-1 flex-col', panel !== 'files' && 'hidden')}>
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 pr-1 pl-2">
          <h2 title={project.name} className="min-w-0 truncate text-[15px] font-medium tracking-tight">{project.name}</h2>
          {!locked && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="New file" title="New file"><IconPlusFilled /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-xl p-1" onCloseAutoFocus={(e) => e.preventDefault()}>{menu}</DropdownMenuContent>
          </DropdownMenu>}
        </div>
        {problem && <p role="alert" className="enter px-2 pt-1 text-xs text-destructive">{problem}</p>}
        <div className="mt-1.5 flex min-h-0 flex-1">
          <FileTree key={String(locked)} locked={locked} ref={tree} paths={paths} open={file?.path} canMakePcb={canMakePcb} canMakeCase={canMakeCase} onProblem={setProblem} onMove={move} onRemove={setRemoving} onCreate={create} onPick={(path) => { picked.current = within(path); }}
            onOpen={(path) => { const next = project.files.find((f) => f.path === path); if (next && next.id !== fileId) { navigate(`/p/${project.id}/${next.id}`); if (!roomy()) setSide(false); } }}
            onDownload={(path) => { const f = project.files.find((x) => x.path === path); if (f) download(nameOf(path), readFile(f.id)); }} />
        </div>
      </div>
      {panel === 'components' && (
        <div className="enter flex min-h-0 flex-1 flex-col">
          <h2 className="flex h-9 shrink-0 items-center px-2 text-[15px] font-medium tracking-tight">Components</h2>
          {locked ? <p className="mt-1 px-2 text-sm text-muted-foreground">You can view this project, but not add to it.</p> : file && kindOf(file.path) === 'circuit' ? <div ref={setPartsSlot} className="mt-1.5 flex min-h-0 flex-1 flex-col" /> : (
            <div className="mt-1 px-2 text-sm text-muted-foreground">
              <p>{file && kindOf(file.path) === 'pcb' ? 'A PCB gets its components from its circuit. Add them there and they show up here.' : 'Components go in a circuit.'}</p>
              <Button variant="secondary" size="sm" className="mt-3" onClick={() => { const c = circuitFiles(project)[0]; if (c) navigate(`/p/${project.id}/${c.id}`); else create('circuit'); }}>{canMakePcb ? 'Open the circuit' : 'New circuit'}</Button>
            </div>
          )}
        </div>
      )}
    </>
  );

  return (
    <Shell
      sidebar={{ open: side, onOpen: setSide, rail, children: sidebar }}
      crumb={<input key={project.name} aria-label="Project name" readOnly={locked} defaultValue={project.name} maxLength={80} size={Math.max(6, project.name.length)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = project.name; e.currentTarget.blur(); } }}
        onBlur={(e) => { const name = e.target.value.replace(/\s+/g, ' ').trim(); if (name && name !== project.name) update({ ...project, name }); else e.target.value = project.name; }}
        className="min-w-0 max-w-[360px] rounded-lg bg-muted px-3 py-1.5 text-center font-medium text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50" />}
      actions={<>{locked && <span className="px-1 text-sm text-muted-foreground max-sm:sr-only">View only</span>}<Share project={project} /><Button variant="ghost" size="icon" aria-label="Download project" title="Download project" onClick={() => downloadProject(project)}><IconDownloadFilled /></Button></>}
    >
      {!file && locked ? <Notice title="Nothing here yet" text={`${project.shared!.by} hasn’t added any files.`} /> : !file ? (
        <section className="enter flex flex-1 flex-col items-center justify-center gap-4 px-4 pb-16 text-center">
          <EmptyBoard of="project" />
          <h2 className="text-lg font-medium tracking-tight">Start with a circuit</h2>
          <Button onClick={() => create('circuit')}>New circuit</Button>
          <button type="button" onClick={() => create('code')} className="rounded-md text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">or write code first</button>
        </section>
      ) : (
        <div key={file.id} className="enter-fade relative flex min-h-0 flex-1 px-2 pb-2">
          <OpenFile key={file.id} project={project} file={file} partsSlot={partsSlot} onSave={(text) => saveFile(file.id, text)} onSaveOther={saveFile} onNewCode={() => create('code', folderOf(file.path))} />
        </div>
      )}
      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogTitle>Delete {removing?.endsWith('/') ? 'this folder' : 'this file'}?</DialogTitle>
          <DialogDescription>“{removing?.replace(/\/$/, '')}”{count ? ` and the ${count === 1 ? 'file' : `${count} files`} in it` : ''} will be gone for good.</DialogDescription>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => { remove(removing!); setRemoving(null); }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Shell>
  );
}

/** A circuit with this code on one of its boards. */
const giveCode = (circuit: Circuit, board?: string, code?: string): Circuit => (board && code ? { ...circuit, parts: circuit.parts.map((p) => (p.id === board ? { ...p, options: { ...p.options, code } } : p)) } : circuit);

/** The editor for a file's kind. What it needs from other files is read as it opens. */
function OpenFile({ project, file, partsSlot, onSave, onSaveOther, onNewCode }: { project: Project; file: ProjectFile; partsSlot: HTMLElement | null; onSave: (text: string) => void; onSaveOther: (id: string, text: string) => void; onNewCode: () => void }) {
  const navigate = useNavigate(), location = useLocation();
  // What the file was opened for. Forgotten once read, so that reloading the page doesn't do it again.
  const [wish] = useState(() => (location.state ?? {}) as { run?: boolean; line?: number; code?: string; board?: string });
  useEffect(() => { if (location.state) navigate(location.pathname, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const beside = (f: ProjectFile) => project.files.filter((o) => o.id !== f.id && folderOf(o.path) === folderOf(f.path) && /\.(h|hpp|c|cpp)$/.test(o.path)).map((o) => ({ name: nameOf(o.path), text: readFile(o.id) }));
  const kind = kindOf(file.path), locked = viewOnly(project);
  const [source, setSource] = useState(0); // Counts changes that mean reading it all again.
  const live = useCallback<Live>((take) => watchFile(file.id, take), [file.id]);
  // Someone else changed a circuit that this board, case or code is for.
  const circuitIds = [...circuitFiles(project), ...(kind === 'case' || kind === 'model' ? pcbFiles(project) : [])].filter((f) => f.id !== file.id).map((f) => f.id).join(' ');
  useEffect(() => {
    const stops = kind === 'circuit' ? [] : circuitIds.split(' ').filter(Boolean).map((id) => watchFile(id, () => setSource((n) => n + 1)));
    return () => stops.forEach((stop) => stop());
  }, [circuitIds, kind]);
  const opened = useMemo(() => {
    try {
      if (kind === 'circuit') return { circuit: giveCode(parseCircuit(readFile(file.id)), wish.board, wish.code) };
      if (kind === 'code') return { code: readFile(file.id), circuits: circuitFiles(project).flatMap((f) => { const circuit = readCircuit(f); return circuit ? [{ id: f.id, path: f.path, circuit }] : []; }) };
      if (kind === 'model') { // For the board and circuit it names, or else the project's first. It can do without.
        const model = parseModel(readFile(file.id)), f = project.files.find((x) => x.id === model.pcb) ?? pcbFiles(project)[0];
        let board: Pcb | undefined;
        try { board = f && parsePcb(readFile(f.id)); } catch { /* Shown without it. */ }
        const from = project.files.find((x) => x.id === (board?.circuit ?? model.circuit)) ?? circuitFiles(project)[0], circuit = from && (readCircuit(from) ?? undefined), fits = board && circuit && board.circuit === from!.id;
        return { model: { ...model, pcb: fits ? f!.id : null, circuit: from?.id ?? null }, board: fits ? syncPcb(board!, circuit!) : undefined, circuit };
      }
      if (kind === 'case') {
        const box = parseCase(readFile(file.id)), f = project.files.find((x) => x.id === box.pcb), pcb = f && parsePcb(readFile(f.id)), from = pcb && project.files.find((x) => x.id === pcb.circuit), circuit = from && readCircuit(from);
        return circuit ? { box, board: syncPcb(pcb!, circuit), circuit } : { loose: box };
      }
      const pcb = parsePcb(readFile(file.id));
      const from = project.files.find((f) => f.id === pcb.circuit);
      const circuit = from && readCircuit(from);
      return circuit ? { pcb: syncPcb(pcb, circuit), stored: pcb, circuit } : { orphan: pcb };
    } catch (e) { return { error: (e as Error).message }; }
    // Opened once: from then on the editor has the newest version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id, source]);
  // The board follows its circuit. Keep what that changed.
  useEffect(() => { if (opened.pcb && opened.pcb !== opened.stored) onSave(JSON.stringify(opened.pcb)); }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps

  if (opened.error) return <Notice title="This file can’t be opened" text={opened.error} />;
  if (opened.orphan) {
    const choices = locked ? [] : circuitFiles(project);
    if (locked) return <Notice title="This PCB has no circuit" text="The circuit it was made from is gone." />;
    return (
      <Notice title="This PCB has no circuit" text={choices.length ? 'Choose the circuit it’s for. Its parts will be laid out on the board.' : 'The circuit it was made from is gone. Make a new circuit, then choose it here.'}>
        {choices.map((c) => <Button key={c.id} variant="secondary" onClick={() => { onSave(JSON.stringify({ ...opened.orphan, circuit: c.id })); setSource(source + 1); }}>{c.path}</Button>)}
      </Notice>
    );
  }
  if (opened.loose) {
    const choices = locked ? [] : pcbFiles(project);
    return (
      <Notice title="This case has no PCB" text={choices.length ? 'Choose the PCB it’s for.' : 'The PCB it was made for is gone, or has lost its circuit.'}>
        {choices.map((c) => <Button key={c.id} variant="secondary" onClick={() => { onSave(JSON.stringify({ ...opened.loose, pcb: c.id })); setSource(source + 1); }}>{c.path}</Button>)}
      </Notice>
    );
  }
  if (opened.model) return <ModelEditor key={source} live={live} name={nameOf(file.path).replace(/\.model$/, '')} initial={opened.model} pcb={opened.board} circuit={opened.circuit} onSave={(x) => onSave(JSON.stringify(x))} />;
  if (opened.box) return <CaseEditor key={source} live={live} name={nameOf(file.path).replace(/\.case$/, '')} initial={opened.box} pcb={opened.board} circuit={opened.circuit} onSave={(c) => onSave(JSON.stringify(c))} />;
  if (opened.pcb) return <PcbEditor key={source} live={live} name={nameOf(file.path).replace(/\.pcb$/, '')} initial={opened.pcb} circuit={opened.circuit} onSave={(pcb) => onSave(JSON.stringify(pcb))} />;
  if (opened.circuit) return <CircuitEditor initial={opened.circuit} live={live} side={partsSlot} onSave={(circuit) => onSave(JSON.stringify(circuit))} autorun={!!wish.run}
    sketches={project.files.filter((f) => f.path.endsWith('.ino')).sort((a, b) => Number(folderOf(b.path) === folderOf(file.path)) - Number(folderOf(a.path) === folderOf(file.path)))}
    readSketch={(id) => { const f = project.files.find((x) => x.id === id)!; return { id, name: nameOf(f.path), main: readFile(id), files: beside(f) }; }}
    onOpenCode={(id, line) => navigate(`/p/${project.id}/${id}`, { state: { line } })} onNewCode={onNewCode} />;
  return (
    <CodeEditor live={live} id={file.id} name={nameOf(file.path)} initial={opened.code ?? ''} circuits={opened.circuits ?? []} onSave={onSave} line={wish.line}
      siblings={() => beside(file)}
      onRun={(id, board) => { // The board is given this code first, then its circuit opens running.
        onSaveOther(id, JSON.stringify(giveCode(parseCircuit(readFile(id)), board, file.id)));
        // Someone who can only view can't save that, so the circuit is also told.
        navigate(`/p/${project.id}/${id}`, { state: { run: true, ...(locked && { board, code: file.id }) } });
      }} />
  );
}

const Notice = ({ title, text, children }: ComponentProps<'div'> & { title: string; text: string }) => (
  <div className="grid flex-1 place-content-center justify-items-center gap-1 px-6 text-center">
    <EmptyBoard of="missing" />
    <h2 className="mt-2 font-heading text-xl font-medium tracking-tight">{title}</h2>
    <p className="max-w-sm text-sm text-muted-foreground">{text}</p>
    <div className="mt-3 flex flex-wrap justify-center gap-2">{children}</div>
  </div>
);
