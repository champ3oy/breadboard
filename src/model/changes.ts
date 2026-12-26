import { freePath, type Project, type ProjectFile } from './project.ts';

/**
 * What someone did to a project's list of files. Sent instead of the whole list, so that two people, or a person and
 * an AI, can change one project at once without undoing each other's work.
 */
export type Change = { name?: string; put: ProjectFile[]; drop: string[]; addFolders: string[]; dropFolders: string[] };
/** A project as the server keeps it. A file's `rev` goes up each time its text changes. */
export type StoredFile = ProjectFile & { text: string; rev: number };
export type StoredProject = Omit<Project, 'files'> & { files: StoredFile[] };

export function diff(from: Project | undefined, to: Project): Change {
  const was = new Map(from?.files.map((f) => [f.id, f.path])), ids = new Set(to.files.map((f) => f.id));
  return {
    ...(from?.name !== to.name && { name: to.name }),
    put: to.files.filter((f) => was.get(f.id) !== f.path),
    drop: [...was.keys()].filter((id) => !ids.has(id)),
    addFolders: to.folders.filter((d) => !from?.folders.includes(d)),
    dropFolders: from?.folders.filter((d) => !to.folders.includes(d)) ?? [],
  };
}
export const isEmpty = (c: Change) => c.name === undefined && !c.put.length && !c.drop.length && !c.addFolders.length && !c.dropFolders.length;

export function applyChange(project: Project, c: Change): Project {
  let files = project.files.filter((f) => !c.drop.includes(f.id));
  for (const { id, path } of c.put) {
    // Someone else may have taken the name in the meantime.
    const free = freePath({ ...project, files: files.filter((f) => f.id !== id), folders: [] }, path);
    files = files.some((f) => f.id === id) ? files.map((f) => (f.id === id ? { id, path: free } : f)) : [...files, { id, path: free }];
  }
  const needed = files.flatMap((f) => f.path.split('/').slice(0, -1).map((_, i, all) => `${all.slice(0, i + 1).join('/')}/`));
  const folders = [...new Set([...project.folders.filter((d) => !c.dropFolders.includes(d)), ...c.addFolders, ...needed])];
  return { ...project, name: c.name ?? project.name, files, folders };
}
