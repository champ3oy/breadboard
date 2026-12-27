import { newId } from './circuits.ts';

/** A project is a set of files. Folders are listed only so that empty ones last. */
export type ProjectFile = { id: string; path: string };
/** What someone a project is shared with may do. */
export type Role = 'edit' | 'view';
export type Project = { id: string; name: string; createdAt: string; updatedAt: string; files: ProjectFile[]; folders: string[]; /** Someone else's: whose, and what the person may do. */ shared?: { by: string; role: Role } };
export const viewOnly = (p: Project) => p.shared?.role === 'view';
export type FileKind = 'circuit' | 'pcb' | 'case' | 'model' | 'code';
/** Files with an editor of their own, by how their names end. Everything else is code. */
const OWN_KINDS = ['circuit', 'pcb', 'case', 'model'] as const;
export const KIND_NAMES: Record<FileKind, string> = { circuit: 'a circuit', pcb: 'a PCB', case: 'a case', model: 'a 3D model', code: 'code' };

export const kindOf = (path: string): FileKind => OWN_KINDS.find((k) => path.endsWith(`.${k}`)) ?? 'code';
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

export function blankProject(name: string): Project {
  const now = new Date().toISOString();
  return { id: newId(), name, createdAt: now, updatedAt: now, files: [], folders: [] };
}

/** "main.ino", then "main-2.ino", for as long as the name is taken. */
export function freePath(project: Project, path: string): string {
  const taken = new Set([...project.files.map((f) => f.path), ...project.folders]);
  const slash = path.endsWith('/') ? '/' : '';
  const bare = slash ? path.slice(0, -1) : path;
  const dot = slash ? bare.length : bare.lastIndexOf('.');
  for (let n = 1; ; n++) {
    const next = n === 1 ? path : `${bare.slice(0, dot)}-${n}${bare.slice(dot)}${slash}`;
    if (!taken.has(next)) return next;
  }
}

/** What the tree shows: every file, and the folders with nothing in them. */
export const treePaths = (p: Project) => [...p.files.map((f) => f.path), ...p.folders.filter((d) => ![...p.files.map((f) => f.path), ...p.folders].some((x) => x !== d && x.startsWith(d)))];

const withFolders = (folders: string[], ...paths: string[]) => [...new Set([...folders, ...paths.flatMap((p) => p.split('/').slice(0, -1).map((_, i, all) => `${all.slice(0, i + 1).join('/')}/`))])];

export function addFile(project: Project, file: ProjectFile): Project {
  return { ...project, files: [...project.files, file], folders: withFolders(project.folders, file.path) };
}
export const addFolder = (project: Project, path: string): Project => ({ ...project, folders: withFolders(project.folders, path) });

/** Renames or moves a file, or a folder (ending in "/") with everything in it. Throws a message worth showing. */
export function movePath(project: Project, from: string, to: string): Project {
  if (from.endsWith('/')) {
    if (to.startsWith(from) && to !== from) throw new Error('A folder can’t go inside itself.');
    const move = (p: string) => (p.startsWith(from) ? to + p.slice(from.length) : p);
    const next = { ...project, files: project.files.map((f) => ({ ...f, path: move(f.path) })), folders: withFolders(project.folders.map(move), to) };
    if (new Set(next.files.map((f) => f.path)).size !== next.files.length) throw new Error('That folder already has a file with the same name.');
    return next;
  }
  const kind = kindOf(from);
  let target = to;
  // A circuit stays a circuit, whatever it's called.
  if (kind !== 'code' && kindOf(to) !== kind) target = `${to}.${kind}`;
  if (kind === 'code' && kindOf(to) !== 'code') throw new Error(`Code can’t be renamed to ${KIND_NAMES[kindOf(to)]}. Make a new one instead.`);
  if (/^\.(circuit|pcb|case)$/.test(nameOf(target))) throw new Error('Give it a name.');
  if (target !== from && project.files.some((f) => f.path === target)) throw new Error(`There’s already a file called ${nameOf(target)} here.`);
  return { ...project, files: project.files.map((f) => (f.path === from ? { ...f, path: target } : f)), folders: withFolders(project.folders, target) };
}

/** Removes a file, or a folder and what's in it. */
export function removePath(project: Project, path: string): Project {
  const gone = (p: string) => p === path || (path.endsWith('/') && p.startsWith(path));
  return { ...project, files: project.files.filter((f) => !gone(f.path)), folders: project.folders.filter((d) => !gone(d)) };
}
