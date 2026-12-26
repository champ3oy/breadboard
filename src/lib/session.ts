import { useSyncExternalStore } from 'react';
import { getSession, listProjects, loadProject, saveTrouble, watch } from '@/model/store';

export const useSession = () => useSyncExternalStore(watch, getSession);
export const useSaveTrouble = () => useSyncExternalStore(watch, saveTrouble);
/** The project as it is now, whoever changed it last. */
export const useProject = (id: string) => useSyncExternalStore(watch, () => loadProject(id));

let last: ReturnType<typeof listProjects> = [];
/** The same list for as long as nothing in it changes. */
const steady = () => { const now = listProjects(); if (now.length !== last.length || now.some((p, i) => p !== last[i])) last = now; return last; };
export const useProjects = () => useSyncExternalStore(watch, steady);
