import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { EditorState } from '@codemirror/state';
import { IconCheckFilled, IconChevronDownFilled, IconDeviceUsbFilled, IconPlayerPlayFilled, IconPlayerStopFilled, IconXFilled } from '@tabler/icons-react';
import { basicSetup, EditorView } from 'codemirror';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { NativeSelect } from '@/components/ui/native-select';
import { canUpload, choosePort, type Port, saveFile, upload } from '@/lib/usb';
import { arduinoStatus, buildSketch, type Result, type Status } from '@/lib/arduino';
import { isolateHistory } from '@codemirror/commands';
import type { Live } from '@/lib/useHistory';
import { useViewOnly } from '@/lib/viewOnly';
import { ChipIcon } from '@/lib/icons';
import { SLIDE, useLinger } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { BOARDS as BOARD_CORES } from '@/model/boards';
import { CATALOG, defOf } from '@/model/catalog';
import { type WiredPin, wiredPins } from '@/model/sketch';
import type { Circuit } from '@/model/types';
import { codeTheme } from './codeTheme';
import { Heading } from './Inspector';
import { Terminal } from './Terminal';
import { DetailsPanel } from './ToolBar';

const BOARDS = CATALOG.filter((d) => d.board);
const USES: Record<WiredPin['use'], string> = { sda: 'I2C data', scl: 'I2C clock', analog: 'Analog in', output: 'Output', input: 'Input', button: 'Button', servo: 'Servo', data: 'Data' };

const ITEM = 'gap-2.5 rounded-lg px-2.5 py-2';

/** Code for a board, beside the pins that the project's circuit wires up. */
export function CodeEditor({ id, name, initial, live, circuits, siblings, line, onRun, onSave }: {
  id: string; name: string; initial: string; live: Live;
  circuits: { id: string; path: string; circuit: Circuit }[];
  /** A line to start at. */
  line?: number;
  /** Runs this code on a board in one of the circuits. */
  onRun: (circuit: string, board: string) => void;
  /** The other code files in the same folder, which a sketch can include. */
  siblings: () => { name: string; text: string }[];
  onSave: (text: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView>(null);
  const locked = useViewOnly(), save = useRef(onSave);
  save.current = onSave;
  const [details, setDetails] = useState(() => window.innerWidth >= 900);
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();

  useEffect(() => {
    const language = ['ino', 'c', 'cpp', 'h', 'hpp'].includes(extension) ? cpp() : extension === 'py' ? python() : [];
    const text = view.current?.state.doc.toString() ?? initial; // Kept when only the file's name changes.
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: text, extensions: [basicSetup, codeTheme, language, EditorState.tabSize.of(2), EditorState.readOnly.of(locked), EditorView.contentAttributes.of({ 'aria-label': 'Code' }),
        EditorView.updateListener.of((u) => { if (u.docChanged) save.current(u.state.doc.toString()); })] }),
    });
    view.current = editor;
    return () => editor.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extension, locked]);

  // Someone else's change: only what's different is replaced, so the cursor stays put and undo still works.
  useEffect(() => live((text) => {
    const v = view.current!, now = v.state.doc.toString();
    let a = 0, b = 0;
    while (a < now.length && a < text.length && now[a] === text[a]) a++;
    while (b < now.length - a && b < text.length - a && now[now.length - 1 - b] === text[text.length - 1 - b]) b++;
    v.dispatch({ changes: { from: a, to: now.length - b, insert: text.slice(a, text.length - b) }, annotations: isolateHistory.of('full') });
  }), [live]);

  // The circuit this code is for: the first with a board, unless another is chosen.
  const [chosen, setChosen] = useState<string>();
  const usable = useMemo(() => circuits.filter((c) => c.circuit.parts.some((p) => defOf(p.type).board)), [circuits]);
  const source = usable.find((c) => c.path === chosen) ?? usable[0];
  const pins = useMemo(() => (source ? wiredPins(source.circuit) : []), [source]);
  const boards = source?.circuit.parts.filter((p) => defOf(p.type).board) ?? [];
  // The board that already has this code, if there are several.
  const wired = boards.find((p) => p.options?.code === id) ?? boards[0], wiredBoard = wired?.type;

  const insert = (text: string) => {
    if (locked) return;
    const v = view.current!;
    v.dispatch(v.state.replaceSelection(text));
    v.focus();
  };
  const goTo = (line: number, column: number) => {
    const v = view.current!;
    const at = v.state.doc.line(Math.min(Math.max(1, line), v.state.doc.lines));
    v.dispatch({ selection: { anchor: Math.min(at.to, at.from + Math.max(0, column - 1)) }, effects: EditorView.scrollIntoView(at.from, { y: 'center' }) });
    v.focus();
  };

  useEffect(() => { if (line) goTo(line, 1); }, [line]); // eslint-disable-line react-hooks/exhaustive-deps

  // Building and uploading.
  const [board, setBoard] = useState<string>();
  const target = board ?? wiredBoard ?? 'esp32-devkit';
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState<'compile' | 'upload' | null>(null);
  const [result, setResult] = useState<Result | { error: string } | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const stop = useRef<AbortController>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const refresh = () => arduinoStatus().then((s) => { setStatus(s); return s; });
  useEffect(() => {
    if (extension !== 'ino') return;
    const check = () => void refresh().catch(() => setStatus(null));
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [extension]);

  async function run(step: 'compile' | 'upload') {
    setRunning(step);
    setResult(null);
    setLines([]);
    const control = new AbortController();
    stop.current = control;
    const say = (more: string[]) => { if (!control.signal.aborted) setLines((l) => [...l, ...more].slice(-5000)); }, name = defOf(target).name;
    try {
      let usb: Port | undefined;
      const drive = BOARD_CORES[target]!.core === 'rp2040:rp2040';
      if (step === 'upload' && status?.remote && !drive) {
        if (!canUpload()) throw new Error('This browser can’t reach USB boards. Open breadboard in Chrome or Edge on a computer.');
        usb = await choosePort(); // First, while the click still counts.
      }
      const s = await refresh();
      if (control.signal.aborted) return;
      if (!s.installed) throw new Error('Building uses arduino-cli, which isn’t on this computer. Install it with: brew install arduino-cli');
      if (!s.boards[target]?.ready) throw new Error(s.remote ? `Code can’t be built for the ${name} here yet.` : `Support for the ${name} isn’t installed yet. Run this in a terminal, then try again:\n${s.boards[target]?.install}`);
      const port = s.ports[0]?.address;
      if (step === 'upload' && !port && !s.remote) throw new Error('No board found. Plug it in with a USB cable that carries data, not only power.');
      const built = await buildSketch({ id, board: target, main: view.current!.state.doc.toString(), files: siblings(), ...(step === 'upload' && port && { port }) }, control.signal, say);
      if (step === 'upload' && s.remote && built.ok && !control.signal.aborted) {
        built.step = 'upload';
        say(['', drive ? 'Saved the code to your downloads. Hold BOOTSEL while you plug the board in, then drop the file onto the drive that appears.' : '$ sending it to the board']);
        if (drive) saveFile(built.firmware![0]!); else await upload(usb!, built.firmware ?? [], control.signal, (line) => say([line]));
      }
      if (!control.signal.aborted) setResult(built);
    } catch (e) {
      if (!control.signal.aborted) setResult({ error: (e as Error).message });
    } finally {
      if (stop.current === control) setRunning(null); // Unless another has started since.
    }
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center gap-1.5 px-4">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
          {extension === 'ino' && (
            running ? <Button variant="secondary" size="sm" onClick={() => { stop.current?.abort(); setRunning(null); }}><IconPlayerStopFilled /> Stop</Button> : (
              <div className="flex">
                <Button size="sm" className="rounded-r-none pr-2" disabled={!wired} title={wired ? `Run it in ${source!.path}, without a real board` : 'Add a board to a circuit in this project first'} onClick={() => onRun(source!.id, wired!.id)}><IconPlayerPlayFilled /> Run</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button size="sm" aria-label="More ways to build" title="Compile, upload or change the board" className="rounded-l-none px-1.5"><IconChevronDownFilled className="size-3.5" /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5">
                    <DropdownMenuItem className={ITEM} onSelect={() => void run('upload')}><IconDeviceUsbFilled /><span className="min-w-0 flex-1">Upload to board{status?.ports[0] && <span className="block truncate text-xs text-muted-foreground">{status.ports[0].name || status.ports[0].address}</span>}</span></DropdownMenuItem>
                    <DropdownMenuItem className={ITEM} onSelect={() => void run('compile')}><IconCheckFilled /> Compile only</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className={ITEM}><ChipIcon /><span className="min-w-0 flex-1 truncate">{defOf(target).name}</span></DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto rounded-2xl p-1.5">
                        <DropdownMenuRadioGroup value={target} onValueChange={setBoard}>{BOARDS.map((b) => <DropdownMenuRadioItem key={b.type} value={b.type} className="rounded-lg py-1.5">{b.name}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )
          )}
        </div>
        <div ref={host} className="min-h-0 flex-1 overflow-hidden px-2" />
        <BuildPanel build={running || result ? { running, result, lines } : null} name={name} onGoTo={goTo} onClose={() => setResult(null)} />
      </div>
      <DetailsPanel open={details} onOpen={setDetails}>
          <div>
            <Heading>Pins in the circuit</Heading>
            {usable.length > 1 && <NativeSelect aria-label="Circuit" className="mb-3" value={source!.path} onChange={(e) => setChosen(e.target.value)}>{usable.map((c) => <option key={c.path} value={c.path}>{c.path}</option>)}</NativeSelect>}
            {pins.length ? (
              <>
                <ul className="-mx-2">
                  {pins.map((p) => (
                    <li key={`${p.board.id}:${p.label}`}>
                      <button type="button" title="Insert this pin’s number" onClick={() => insert(p.number)} className="flex w-full items-baseline gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50">
                        <span className="w-9 shrink-0 font-mono text-xs">{p.label}</span>
                        <span className="min-w-0 flex-1 truncate">{p.to}</span>
                        <span className="text-xs text-muted-foreground">{USES[p.use]}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!locked && <p className="mt-2 text-xs text-muted-foreground">Click a pin to put its number in your code.</p>}
              </>
            ) : <p className="text-sm text-muted-foreground">{source ? 'No signal pins are wired yet.' : 'Add a board to a circuit in this project, and the pins you wire show up here.'}</p>}
          </div>
      </DetailsPanel>
    </div>
  );
}

type Build = { running: 'compile' | 'upload' | null; result: Result | { error: string } | null; lines: string[] };
/** What the build prints, and what came of it. */
function BuildPanel({ build, name, onGoTo, onClose }: { build: Build | null; name: string; onGoTo: (line: number, column: number) => void; onClose: () => void }) {
  const [shown, leaving] = useLinger(build, SLIDE);
  if (!shown) return null;
  const { running, result, lines } = shown;
  const flash = result && 'sizes' in result ? result.sizes.find((s) => s.name === 'text') ?? result.sizes[0] : undefined;
  return (
    <section aria-label="Build" inert={leaving} className={cn('drawer flex flex-col rounded-xl panel starting:h-0 starting:min-h-0 starting:opacity-0', leaving ? 'h-0 min-h-0 opacity-0' : 'h-[45%] min-h-56')}>
        <div className="flex h-9 shrink-0 items-center gap-2 pr-1 pl-3 text-sm">
          <span role="status" className="min-w-0 flex-1 truncate font-medium">
            {running ? (running === 'upload' ? 'Compiling, then uploading…' : 'Compiling… The first time takes a minute or two.')
              : result && 'error' in result ? 'Couldn’t build'
                : result!.ok ? (result!.step === 'upload' ? 'Uploaded. It’s running on the board.' : 'Compiled') : result!.step === 'upload' ? 'It compiled, but the upload failed' : 'It didn’t compile'}
          </span>
          {!running && flash && <span className="text-xs text-muted-foreground">{Math.round(flash.size / 1024)} KB, {Math.round((flash.size / flash.max) * 100)}% of the board</span>}
          {!running && <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><IconXFilled /></Button>}
        </div>
        {!running && result && 'problems' in result && result.problems.length > 0 && (
          <ul className="max-h-24 shrink-0 overflow-y-auto px-3 pb-2 text-sm select-text">{result.problems.map((p, i) => (
            <li key={i}><button type="button" title={p.file === 'sketch.ino' ? 'Go to this line' : undefined} onClick={() => { if (p.file === 'sketch.ino') onGoTo(p.line, p.column); }} className="flex w-full gap-3 rounded-md py-0.5 text-left outline-none hover:underline focus-visible:underline">
              <span className="w-24 shrink-0 truncate font-mono text-xs leading-5 text-muted-foreground">{p.file === 'sketch.ino' ? `Line ${p.line}` : `${p.file}:${p.line}`}</span>
              <span className={/error/i.test(p.severity) ? 'text-destructive' : 'text-muted-foreground'}>{p.message}</span>
            </button></li>
          ))}</ul>
        )}
        {result && 'error' in result && <p className="shrink-0 px-3 pb-3 font-mono text-xs break-words whitespace-pre-wrap select-text">{result.error}</p>}
        <Terminal lines={lines} name={name} running={!!running} />
    </section>
  );
}
