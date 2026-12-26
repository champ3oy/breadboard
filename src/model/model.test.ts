import { describe, expect, it } from 'vitest';
import { CATALOG, defOf } from './catalog';
import { checkCircuit } from './checks';
import { addWire, duplicateParts, parseCircuit, removeItems } from './circuits';
import { EXAMPLES } from './examples';
import { bodyBox, findPin, rotatePart } from './geometry';
import { buildNets } from './nets';
import { routeWires } from './route';
import type { Circuit, Part } from './types';

/** make({ esp: 'esp32-devkit' }, 'esp:3V3 bme:VCC', …) */
function make(types: Record<string, string | [string, Record<string, string>]>, ...wires: string[]): Circuit {
  const parts = Object.entries(types).map(([id, t], i): Part => ({ id, type: typeof t === 'string' ? t : t[0], x: i * 600, y: 0, rot: 0, ...(typeof t !== 'string' && { options: t[1] }) }));
  const ref = (s: string) => { const [part, pin] = s.split(':') as [string, string]; if (!findPin(parts, { part, pin })) throw new Error(`no pin ${s}`); return { part, pin }; };
  return wires.reduce((c, w) => { const [a, b] = w.split(' ') as [string, string]; return addWire(c, ref(a), ref(b)); }, { parts, wires: [] } as Circuit);
}
/** The checks that fired, as "severity kind". */
const found = (c: Circuit) => checkCircuit(c).map((i) => `${i.severity} ${i.id.split(':')[0]}`);
const i2c = (id: string, from = 'esp') => [`${from}:3V3 ${id}:VCC`, `${from}:GND ${id}:GND`, `${from}:21 ${id}:SDA`, `${from}:22 ${id}:SCL`];

describe('catalog', () => {
  it('gives every pin of a part its own id and place', () => {
    for (const def of CATALOG) {
      expect(new Set(def.pins.map((p) => p.id)).size, def.type).toBe(def.pins.length);
      const seen = def.pins.filter((p) => !p.hidden);
      expect(new Set(seen.map((p) => `${p.x},${p.y}`)).size, def.type).toBe(seen.length);
      for (const id of [...(def.needs ?? []), ...(def.i2c?.altPin ? [def.i2c.altPin] : [])]) expect(def.pins.some((p) => p.id === id), `${def.type} ${id}`).toBe(true);
    }
  });
  it('has the right number of header pins', () => {
    expect(defOf('esp32-devkit').pins).toHaveLength(38);
    expect(defOf('pico').pins).toHaveLength(40);
    expect(defOf('arduino-uno').pins).toHaveLength(32);
  });
});

describe('nets', () => {
  it('follows wires and the metal inside parts', () => {
    const c = make({ uno: 'arduino-uno', b: 'button' }, 'uno:2 b:A', 'b:B uno:GND');
    const nets = buildNets(c);
    expect(nets.of('uno', '2')).toBe(nets.of('b', 'A.2'));
    expect(nets.of('uno', 'GND.3')).toBe(nets.of('b', 'B.2'));
    expect(nets.of('b', 'A')).not.toBe(nets.of('b', 'B'));
  });
});

describe('checks', () => {
  it('finds nothing wrong with good circuits', () => {
    expect(found(EXAMPLES.weather())).toEqual([]);
    expect(found(EXAMPLES.blink())).toEqual([]);
    expect(found(make({ p: 'pico', s: 'soil' }, 'p:3V3 s:VCC', 'p:GND s:GND', 'p:GP26 s:AOUT'))).toEqual([]);
    expect(found(make({ e: 'esp32-devkit', p: 'pir' }, 'e:5V p:VCC', 'e:GND p:GND', 'e:27 p:OUT'))).toEqual([]);
  });
  it('finds a short circuit', () => {
    expect(found(make({ esp: 'esp32-devkit' }, 'esp:3V3 esp:GND'))).toEqual(['error short']);
    expect(found(make({ b: 'lipo' }, 'b:+ b:GND'))).toEqual(['error short']);
  });
  it('finds a supply that is too high or too low', () => {
    expect(found(make({ esp: 'esp32-devkit', bme: 'bme280' }, 'esp:5V bme:VCC', 'esp:GND bme:GND', 'esp:21 bme:SDA', 'esp:22 bme:SCL'))).toContain('error over');
    expect(found(make({ esp: 'esp32-devkit', s: 'hc-sr04' }, 'esp:3V3 s:VCC', 'esp:GND s:GND', 'esp:18 s:TRIG', 'esp:19 s:ECHO'))).toEqual(['error under']);
    expect(found(make({ esp: 'esp32-devkit', b: '9v' }, 'b:+ esp:5V', 'b:GND esp:GND'))).toContain('error over');
  });
  it('judges a LiPo by its full voltage', () => {
    expect(found(make({ b: 'lipo', bme: 'bme280' }, 'b:+ bme:VCC', 'b:GND bme:GND'))).toContain('error over');
  });
  it('lets a battery feed a board’s own supply pin', () => {
    expect(found(make({ p: 'pico', b: 'lipo' }, 'b:+ p:VSYS', 'b:GND p:GND'))).toEqual(['note usb']);
    expect(found(make({ u: 'arduino-uno', b: '9v' }, 'b:+ u:VIN', 'b:GND u:GND'))).toEqual([]);
  });
  it('finds two different supplies joined', () => {
    expect(found(make({ esp: 'esp32-devkit', b: 'lipo' }, 'b:+ esp:3V3', 'b:GND esp:GND'))).toContain('error supplies');
    expect(found(make({ esp: 'esp32-devkit' }, 'esp:3V3 esp:5V'))).toContain('error supplies');
  });
  it('finds a 5 V output going into a 3.3 V pin, and accepts a divider', () => {
    expect(found(EXAMPLES.distance())).toEqual(['error level']);
    const parts = { esp: 'esp32-devkit', s: 'hc-sr04', r1: ['resistor', { ohms: '1000' }] as [string, Record<string, string>], r2: ['resistor', { ohms: '2000' }] as [string, Record<string, string>] };
    expect(found(make(parts, 'esp:5V s:VCC', 'esp:GND s:GND', 'esp:18 s:TRIG', 's:ECHO r1:1', 'r1:2 esp:19', 'esp:19 r2:1', 'r2:2 esp:GND'))).toEqual([]);
  });
  it('warns once, not per wire, when a 5 V board talks to a 3.3 V sensor', () => {
    expect(found(make({ u: 'arduino-uno', b: 'bme280' }, 'u:3V3 b:VCC', 'u:GND b:GND', 'u:A4 b:SDA', 'u:A5 b:SCL'))).toEqual(['warning level']);
  });
  it('finds a supply wired to a signal pin', () => {
    expect(found(make({ esp: 'esp32-devkit' }, 'esp:5V esp:21'))).toContain('error rail');
  });
  it('finds missing power, ground and signals', () => {
    expect(found(make({ esp: 'esp32-devkit', bme: 'bme280' }, 'esp:21 bme:SDA')).sort()).toEqual(['error noground', 'error noground', 'error nopower', 'warning missing']);
    expect(found(make({ a: 'bme280', b: 'bme280' }, 'a:VCC b:VCC'))).toContain('error unfed');
  });
  it('finds grounds that aren’t joined', () => {
    const c = make({ esp: 'esp32-devkit', s: 'servo', p: 'psu-5v' }, 'p:+ s:VCC', 'p:GND s:GND', 'esp:18 s:SIG', 'esp:GND esp:GND.2');
    expect(found(c)).toEqual(['error ground']);
  });
  it('finds I2C mistakes', () => {
    const swapped = make({ esp: 'esp32-devkit', a: 'bme280', b: 'oled' }, ...i2c('a'), 'esp:3V3 b:VCC', 'esp:GND b:GND', 'esp:21 b:SCL', 'esp:22 b:SDA');
    expect(found(swapped).filter((f) => f === 'error swap')).toHaveLength(2);
    expect(found(make({ p: 'pico', b: 'bme280' }, 'p:3V3 b:VCC', 'p:GND b:GND', 'p:GP1 b:SDA', 'p:GP0 b:SCL'))).toEqual(['error i2cpin', 'error i2cpin']);
  });
  it('finds two devices on one address, unless one is moved', () => {
    const wires = [...i2c('a'), ...i2c('b')];
    expect(found(make({ esp: 'esp32-devkit', a: 'bme280', b: 'bme280' }, ...wires))).toEqual(['error address']);
    expect(found(make({ esp: 'esp32-devkit', a: 'bme280', b: 'bme280' }, ...wires, 'b:SDO esp:3V3'))).toEqual([]);
  });
  it('knows about LEDs', () => {
    expect(found(make({ u: 'arduino-uno', l: 'led' }, 'u:13 l:A', 'l:K u:GND'))).toEqual(['error ledr']);
    expect(found(make({ u: 'arduino-uno', l: 'led', r: 'resistor' }, 'u:13 r:1', 'r:2 l:K', 'l:A u:GND'))).toEqual(['error ledrev']);
    expect(found(make({ u: 'arduino-uno', l: 'led', r: ['resistor', { ohms: '100' }] }, 'u:13 r:1', 'r:2 l:A', 'l:K u:GND'))).toEqual(['warning ledma']);
    expect(found(make({ u: 'arduino-uno', l: 'led', r: 'resistor' }, 'u:5V r:1', 'r:2 l:A', 'l:K u:13'))).toEqual([]);
    expect(found(make({ u: 'arduino-uno', l: 'led' }, 'u:13 l:A'))).toContain('warning ledleg');
  });
  it('knows which board pins to avoid', () => {
    const soil = (pin: string) => found(make({ e: 'esp32-devkit', s: 'soil' }, 'e:3V3 s:VCC', 'e:GND s:GND', `e:${pin} s:AOUT`));
    expect(soil('34')).toEqual([]);
    expect(soil('19')).toEqual(['error analog']);
    expect(soil('27')).toEqual(['note adc2']);
    expect(soil('CMD')).toContain('error reserved');
    expect(found(make({ e: 'esp32-devkit', s: 'servo' }, 'e:5V s:VCC', 'e:GND s:GND', 'e:34 s:SIG'))).toEqual(['error inputonly', 'warning budget']);
  });
  it('knows about buttons, potentiometers and pull-ups', () => {
    expect(found(make({ e: 'esp32-devkit', b: 'button' }, 'e:3V3 b:A', 'b:B e:GND'))).toEqual(['error press']);
    expect(found(make({ e: 'esp32-devkit', p: 'potentiometer' }, 'e:5V p:1', 'p:3 e:GND', 'p:OUT e:34'))).toEqual(['error pot']);
    const dht = ['e:3V3 d:VCC', 'e:GND d:GND', 'e:4 d:DATA'];
    expect(found(make({ e: 'esp32-devkit', d: 'dht22' }, ...dht))).toEqual(['warning pullup']);
    expect(found(make({ e: 'esp32-devkit', d: 'dht22', r: ['resistor', { ohms: '10000' }] }, ...dht, 'r:1 e:4', 'r:2 e:3V3'))).toEqual([]);
  });
});

describe('routing', () => {
  it('goes around parts and keeps paths that still work', () => {
    for (const make of Object.values(EXAMPLES)) {
      const c = make();
      const routes = routeWires(c);
      expect(routes.size).toBe(c.wires.length);
      for (const { points } of routes.values()) for (const p of points.slice(1, -1)) for (const part of c.parts) {
        const b = bodyBox(part);
        expect(p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h).toBe(false);
      }
      const again = routeWires(c, routes);
      for (const [id, r] of again) expect(r).toBe(routes.get(id));
    }
  });
});

describe('editing', () => {
  it('returns to where it was after four turns', () => {
    for (const { type } of CATALOG) {
      const part: Part = { id: 'a', type, x: 100, y: 100, rot: 0 };
      const turned = [1, 2, 3, 4].reduce(rotatePart, part);
      expect(turned.rot).toBe(0);
      expect(Math.abs(turned.x - part.x) + Math.abs(turned.y - part.y), type).toBeLessThanOrEqual(20);
    }
  });
  it('takes a part’s wires with it, and copies the wires between copied parts', () => {
    const c = EXAMPLES.weather();
    expect(removeItems(c, new Set(['bme'])).wires).toEqual([]);
    const copy = duplicateParts(c, new Set(['bme', 'oled']));
    expect(copy.circuit.wires).toHaveLength(12);
    expect(copy.ids).toHaveLength(2);
  });
  it('reads back a saved file and refuses others', () => {
    const c = EXAMPLES.weather();
    expect(parseCircuit(JSON.stringify(c))).toEqual(c);
    expect(() => parseCircuit('{}')).toThrow('isn’t a breadboard circuit');
    expect(() => parseCircuit('nope')).toThrow();
    expect(() => parseCircuit(JSON.stringify({ parts: [{ id: 'a', type: 'flux', x: 0, y: 0 }], wires: [] }))).toThrow('flux');
  });
});
