import { useEffect, useState } from 'react';
import { api } from '@/model/store';
import { TOOL_GROUPS } from './pages';
import { A, Code, Group, idOf, Part } from './parts';

type Schema = { type?: string; description?: string; enum?: string[]; const?: unknown; default?: unknown; properties?: Record<string, Schema>; required?: string[]; items?: Schema; anyOf?: Schema[]; oneOf?: Schema[] };
type Tool = { name: string; description: string; inputSchema: Schema; annotations?: { readOnlyHint?: boolean } };

const kindsOf = (s: Schema) => s.oneOf ?? s.anyOf;
const typeOf = (s: Schema): string => s.enum ? s.enum.join(' | ') : s.items ? `${typeOf(s.items)}[]` : s.type === 'integer' ? 'whole number' : s.type ?? 'object';
const stop = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

function Fields({ schema }: { schema: Schema }) {
  return (
    <dl className="flex flex-col gap-4">
      {Object.entries(schema.properties ?? {}).filter(([, f]) => f.const === undefined).map(([name, f]) => {
        const inside = f.items ?? f, kinds = kindsOf(inside), about = f.description ?? f.items?.description;
        return (
          <div key={name} className="text-[15px]">
            <dt className="flex flex-wrap items-baseline gap-x-2 text-[13px]"><span className="font-mono font-medium">{name}</span><span className="font-mono text-muted-foreground">{typeOf(f)}</span>{schema.required?.includes(name) && f.default === undefined && <span className="text-muted-foreground">required</span>}</dt>
            <dd className="mt-1 text-muted-foreground">
              {about && stop(about)}
              {kinds?.map((k) => { const op = String(k.properties?.op?.const ?? ''); return <Inside key={op} label={op} about={k.description}><Fields schema={k} /></Inside>; })}
              {!kinds && inside.properties && <Inside label="What each one holds"><Fields schema={inside} /></Inside>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
const Inside = ({ label, about, children }: { label: string; about?: string; children: React.ReactNode }) => (
  <details className="mt-1.5">
    <summary className="w-fit cursor-pointer text-[13px] text-foreground"><span className={label.includes(' ') ? '' : 'font-mono'}>{label}</span></summary>
    <div className="mt-2 mb-3 pl-4">{about && <p className="mb-3">{stop(about)}</p>}{children}</div>
  </details>
);

/** What to put in the fields a call can't do without, where the tool gives no example of its own. */
const SAMPLE: Record<string, unknown> = { project: 'a1b2c3d4', path: 'main.circuit', to: 'code/main.ino', name: 'Plant waterer', content: 'void setup() {}\nvoid loop() {}\n', circuit: 'main.circuit', code: 'main.ino', board: 'esp32-devkit' };
function exampleOf(t: Tool): string {
  const [, given] = t.description.split(' Example: ');
  const path = t.name.includes('pcb') ? 'main.pcb' : t.name.includes('case') ? 'main.case' : t.name.includes('model') ? 'main.model' : /code|file/.test(t.name) ? 'main.ino' : 'main.circuit';
  return JSON.stringify(given ? JSON.parse(given) : Object.fromEntries((t.inputSchema.required ?? []).map((name) => [name, name === 'path' ? path : SAMPLE[name] ?? ''])), null, 2);
}

function Entry({ tool: t }: { tool: Tool }) {
  const id = idOf(t.name);
  return (
    <section id={id} className="grid scroll-mt-6 grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-6 pt-10 xl:grid-cols-2">
      <div className="min-w-0">
        <h3 className="flex flex-wrap items-baseline gap-x-2.5 font-mono text-[15px] font-medium"><a href={`#${id}`} className="hover:underline hover:underline-offset-4">{t.name}</a>{t.annotations?.readOnlyHint && <span className="font-sans text-[13px] font-normal text-muted-foreground">changes nothing</span>}</h3>
        <p className="mt-2 mb-5 leading-relaxed text-pretty">{t.description.split(' Example: ')[0]}</p>
        <Fields schema={t.inputSchema} />
      </div>
      <div className="min-w-0"><div className="xl:sticky xl:top-6"><Code title="Arguments" label={`the ${t.name} example`}>{exampleOf(t)}</Code></div></div>
    </section>
  );
}

let loading: Promise<{ tools: Tool[] }> | undefined;
/** Every tool as the server has it, so this can't fall behind. */
export function Reference() {
  const [tools, setTools] = useState<Tool[] | null>(null), [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let on = true;
    setFailed(false);
    loading ??= api<{ tools: Tool[] }>('GET', 'mcp-tools');
    loading.then((r) => { if (on) setTools(r.tools); }, () => { loading = undefined; if (on) setFailed(true); });
    return () => { on = false; };
  }, [attempt]);
  // A link to a tool can only be followed once the tools are here.
  useEffect(() => { if (tools && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView(); }, [tools]);
  return (
    <>
      <Part title="Connection" code={<Code title="Server URL" label="the MCP address">{`${window.location.origin}/mcp`}</Code>}>
        <p>Streamable HTTP, with OAuth to sign in. An agent finds everything it needs from the address, registers itself and opens your browser. <A to="/docs/connect">Connect your agent</A> has the steps for each app.</p>
        <p>Your agent reads this list by itself. It’s here for when you want to know what it can do, or are building an agent of your own.</p>
      </Part>
      {failed && <p role="alert" className="mt-10 text-destructive">Couldn’t load the tools. <button type="button" className="font-medium underline underline-offset-4" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>}
      {TOOL_GROUPS.map(({ name, tools: names }) => <Group key={name} name={name}>{names.map((n) => { const t = tools?.find((x) => x.name === n); return t && <Entry key={n} tool={t} />; })}</Group>)}
    </>
  );
}
