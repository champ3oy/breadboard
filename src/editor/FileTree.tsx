import { FileTree as Tree, useFileTree } from '@pierre/trees/react';
import { type CSSProperties, type Ref, useEffect, useImperativeHandle, useRef } from 'react';
import { createPortal } from 'react-dom';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { FileKind } from '@/model/project';

/** The tree draws in a shadow root; these carry the app's own colours and type into it, as in Milkbox. */
const LOOK = {
  '--trees-bg-override': 'transparent',
  '--trees-fg-override': 'var(--foreground)',
  '--trees-fg-muted-override': 'var(--muted-foreground)',
  '--trees-bg-muted-override': 'color-mix(in oklab, var(--foreground) 4%, transparent)',
  '--trees-selected-bg-override': 'color-mix(in oklab, var(--foreground) 7%, transparent)',
  '--trees-selected-fg-override': 'var(--foreground)',
  '--trees-selected-focused-border-color-override': 'transparent',
  '--trees-focus-ring-color-override': 'color-mix(in oklab, var(--foreground) 35%, transparent)',
  '--trees-border-color-override': 'var(--border)',
  '--trees-border-radius-override': '8px',
  '--trees-font-family-override': 'var(--font-sans)',
  '--trees-font-size-override': '14px',
  '--trees-padding-inline-override': '0px',
  '--trees-level-gap-override': '16px',
} as CSSProperties;

/** Icons for the files only breadboard has: a jumper between holes, and a board with its tracks. */
const SPRITES = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">
<symbol id="bb-circuit" viewBox="0 0 16 16"><path d="M3.5 4v2.5A1.5 1.5 0 0 0 5 8h6a1.5 1.5 0 0 1 1.5 1.5V12" fill="none" stroke="#3e8ef7" stroke-width="1.6"/><circle cx="3.5" cy="3.5" r="2" fill="#3e8ef7"/><circle cx="12.5" cy="12.5" r="2" fill="#3e8ef7"/></symbol>
<symbol id="bb-pcb" viewBox="0 0 16 16"><rect x="1.5" y="1.5" width="13" height="13" rx="2.5" fill="#30a46c"/><path d="M5 5v3l3 3h3M8 5h3v2" fill="none" stroke="#fff" stroke-width="1.2"/><circle cx="5" cy="5" r="1.2" fill="#fff"/><circle cx="11" cy="11" r="1.2" fill="#fff"/></symbol>
<symbol id="bb-model" viewBox="0 0 16 16"><path d="M8 1 14.200 4.500 8 8 1.800 4.500z" fill="#a9b7ff"/><path d="M1.800 5.400 7.500 8.700v6.100L1.800 11.500z" fill="#6d7df0"/><path d="M14.200 5.400 8.500 8.700v6.100l5.700-3.300z" fill="#8593f7"/></symbol>
<symbol id="bb-case" viewBox="0 0 16 16"><path d="M8 1.300 14 4.300 8 7.300 2 4.300z" fill="#f0a35e"/><path d="M1.500 5.400 7.400 8.300v6.400L1.500 11.700z" fill="#d9803a"/><path d="M14.500 5.400 8.600 8.300v6.400l5.900-3z" fill="#e8914a"/></symbol>

<symbol id="bb-folder" viewBox="0 0 16 16"><path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3.1a1.5 1.5 0 0 1 1.06.44l1.06 1.06H13A1.5 1.5 0 0 1 14.500 5.500v6.500a1.500 1.500 0 0 1-1.500 1.500H3A1.500 1.500 0 0 1 1.500 12z" fill="#8b9bb4"/></symbol>
<symbol id="bb-folder-open" viewBox="0 0 16 16"><path d="M1.500 11.500V4A1.500 1.500 0 0 1 3 2.500h3.100a1.500 1.500 0 0 1 1.060.440L8.220 4H12a1.500 1.500 0 0 1 1.500 1.500V6H5a2 2 0 0 0-1.880 1.320z" fill="#6f7f99"/><path d="M4.060 7.660A1 1 0 0 1 5 7h9.300a1 1 0 0 1 .940 1.340l-1.590 4.500a1 1 0 0 1-.940.660H2.200z" fill="#9aabc6"/></symbol>
</svg>`;

const foldersOf = (paths: string[]) => new Set(paths.flatMap((p) => p.split('/').slice(0, -1).map((_, i, parts) => `${parts.slice(0, i + 1).join('/')}/`)));
export type FileTreeHandle = { rename: (path: string) => void };

/**
 * A project's files. The project owns the list: a rename or a drag here asks for the move, and the tree is then set
 * from the project again, whether or not it was allowed. Folders end in "/".
 */
export function FileTree({ paths, open, canMakePcb, locked = false, onOpen, onPick, onMove, onRemove, onCreate, onDownload, onProblem, ref, canMakeCase }: {
  paths: string[]; open?: string; canMakePcb: boolean; canMakeCase: boolean;
  /** Only to be looked at. Read once, as the tree does. */
  locked?: boolean;
  onOpen: (path: string) => void;
  /** A file or folder was clicked: new ones go beside or into it. */
  onPick: (path: string) => void;
  /** Whether it was moved. */
  onMove: (from: string, to: string) => boolean;
  onRemove: (path: string) => void;
  onCreate: (kind: FileKind | 'folder', folder: string) => void;
  onDownload: (path: string) => void;
  onProblem: (problem: string | null) => void;
  ref?: Ref<FileTreeHandle>;
}) {
  // The tree reads its options once, so they look up what is current here.
  const now = useRef({ paths, open, onOpen, onPick, onMove, onProblem });
  now.current = { paths, open, onOpen, onPick, onMove, onProblem };
  /** Set while the list is being replaced, when selections are ours and not the person's. */
  const showing = useRef(false);
  const folders = useRef(foldersOf(paths));
  const asFolder = (path: string) => `${path.replace(/\/$/, '')}/`;

  const { model } = useFileTree({
    paths,
    initialExpansion: 'open',
    initialSelectedPaths: open ? [open] : [],
    flattenEmptyDirectories: false,
    density: 'compact',
    itemHeight: 32,
    unsafeCSS: `[data-item-selected='true'] [data-item-section='content'] { font-weight: 500; }
      [data-type='item'] { transition: background-color 160ms, color 160ms; animation: bb-row 200ms ease-out backwards; }
      @keyframes bb-row { from { opacity: 0; translate: 0 -4px; } }
      @media (prefers-reduced-motion: reduce) { [data-type='item'] { transition: none; animation: none; } }`,
    icons: { set: 'complete', spriteSheet: SPRITES, folder: { open: 'bb-folder-open', closed: 'bb-folder' }, byFileExtension: { circuit: 'bb-circuit', pcb: 'bb-pcb', case: 'bb-case', model: 'bb-model', ino: 'file-tree-builtin-cpp' } },
    onSelectionChange: (selected) => {
      const path = selected.at(-1);
      if (!showing.current && path) now.current.onPick(path);
      if (!showing.current && path && !path.endsWith('/') && now.current.paths.includes(path)) now.current.onOpen(path);
    },
    renaming: locked ? false : {
      onRename: ({ sourcePath, destinationPath, isFolder }) => ask([isFolder ? [asFolder(sourcePath), asFolder(destinationPath)] : [sourcePath, destinationPath]]),
      onError: (error) => { now.current.onProblem(error.includes('"/"') ? 'A name can’t have a / in it.' : error); setTimeout(show); },
    },
    dragAndDrop: locked ? false : {
      onDropComplete: ({ draggedPaths, target }) => ask(draggedPaths.map((path) => {
        const folder = path.endsWith('/'), name = path.replace(/\/$/, '').split('/').at(-1)!;
        return [path, `${target.directoryPath ?? ''}${name}${folder ? '/' : ''}`];
      })),
    },
    composition: { contextMenu: { enabled: true, triggerMode: 'both', buttonVisibility: 'when-needed' } },
  });

  /** Asks for moves once the tree is done with its own. A list that comes out the same has to be put back by hand. */
  function ask(moves: [from: string, to: string][]) {
    now.current.onProblem(null);
    setTimeout(() => { moves.forEach(([from, to]) => now.current.onMove(from, to)); setTimeout(show); });
  }
  /** Shows the project's list. Folders that were closed stay closed, and new ones start open. */
  function show() {
    const { paths, open } = now.current;
    showing.current = true;
    const expanded = new Set(model.getExpandedPaths());
    const next = foldersOf(paths);
    const keep = [...next].filter((f) => expanded.has(f) || !folders.current.has(f));
    folders.current = next;
    model.resetPaths(paths, { initialExpandedPaths: keep });
    model.setExpandedPaths(keep);
    if (open) reveal(open);
    showing.current = false;
  }
  function reveal(path: string) {
    showing.current = true;
    model.setExpandedPaths([...new Set([...model.getExpandedPaths(), ...foldersOf([path])])]);
    for (const other of model.getSelectedPaths()) if (other !== path) model.getItem(other)?.deselect();
    model.getItem(path)?.select();
    model.scrollToPath(path, { focus: false });
    showing.current = false;
  }
  useImperativeHandle(ref, () => ({ rename: (path) => setTimeout(() => model.startRenaming(path)) }));
  const list = paths.join('\n'), shown = useRef(list);
  useEffect(() => {
    if (shown.current === list) return;
    shown.current = list;
    show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);
  useEffect(() => {
    if (open && !model.getSelectedPaths().includes(open)) reveal(open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Tree model={model} aria-label="Files" data-file-tree style={LOOK} className="min-h-0 flex-1 scheme-light dark:scheme-dark"
      renderContextMenu={(item, context) => {
        const folder = item.kind === 'directory';
        const path = folder ? asFolder(item.path) : item.path;
        // A file's menu adds beside it.
        const within = folder ? path : path.slice(0, path.lastIndexOf('/') + 1);
        const { left, top, width, height } = context.anchorRect;
        const done = (then: () => void) => () => { context.close({ restoreFocus: false }); setTimeout(then); };
        return createPortal(
          <DropdownMenu open modal={false} onOpenChange={(o) => { if (!o) context.close(); }}>
            <DropdownMenuTrigger asChild><span aria-hidden className="pointer-events-none fixed" style={{ left, top, width, height }} /></DropdownMenuTrigger>
            <DropdownMenuContent data-file-tree-context-menu-root="true" align="start" className="w-44 rounded-xl p-1" onCloseAutoFocus={(e) => e.preventDefault()}>
              {locked ? (folder ? <DropdownMenuItem disabled className="rounded-lg">View only</DropdownMenuItem> : <DropdownMenuItem className="rounded-lg" onSelect={done(() => onDownload(path))}>Download</DropdownMenuItem>) : <>
              <DropdownMenuItem className="rounded-lg" onSelect={done(() => onCreate('circuit', within))}>New circuit</DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg" onSelect={done(() => onCreate('code', within))}>New code</DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg" disabled={!canMakePcb} onSelect={done(() => onCreate('pcb', within))}>New PCB</DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg" disabled={!canMakeCase} onSelect={done(() => onCreate('case', within))}>New case</DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg" onSelect={done(() => onCreate('model', within))}>New 3D model</DropdownMenuItem>
              <DropdownMenuItem className="rounded-lg" onSelect={done(() => onCreate('folder', within))}>New folder</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="rounded-lg" onSelect={done(() => model.startRenaming(item.path))}>Rename</DropdownMenuItem>
              {!folder && <DropdownMenuItem className="rounded-lg" onSelect={done(() => onDownload(path))}>Download</DropdownMenuItem>}
              <DropdownMenuItem className="rounded-lg" variant="destructive" onSelect={done(() => onRemove(path))}>Delete</DropdownMenuItem>
              </>}
            </DropdownMenuContent>
          </DropdownMenu>,
          document.body,
        );
      }} />
  );
}
