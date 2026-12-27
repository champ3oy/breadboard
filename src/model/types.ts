/** One pin pitch (2.54 mm) on the canvas. Everything is drawn to this scale, so sizes compare truthfully. */
export const PITCH = 20;
export const MM = PITCH / 2.54;

export type Side = 'left' | 'right' | 'top' | 'bottom';

/**
 * What a pin does electrically.
 * - power-in: needs a supply. power-out: is a supply. power-io: a board's own supply pin, which can also be fed.
 * - io: can drive or listen. in: only listens. out: always drives.
 * - passive: just metal (a resistor's leg). nc: connected to nothing. reserved: used inside the board, leave alone.
 */
export type PinKind = 'ground' | 'power-in' | 'power-out' | 'power-io' | 'io' | 'in' | 'out' | 'passive' | 'nc' | 'reserved';

export type Cap = 'sda' | 'scl' | 'analog';

export type Pin = {
  id: string;
  label: string;
  /** In pitches, from the part's own origin. */
  x: number;
  y: number;
  /** Which way a wire leaves. */
  side: Side;
  kind: PinKind;
  /** The voltage it puts out. 'supply' follows whatever powers the part. */
  volts?: number | 'supply';
  /** The supply pin that 'supply' means, on a part with more than one. */
  rail?: string;
  /** The supply it accepts (power-in, power-io). */
  range?: [min: number, max: number];
  /** The highest voltage a signal pin survives. */
  max?: number;
  /** What a board pin can do. */
  caps?: Cap[];
  /** What a module's pin is for. */
  role?: Cap;
  /** Also has to receive, so the pin at the other end must be able to drive. */
  bidirectional?: boolean;
  /** Pins of one part with the same `join` are the same piece of metal. */
  join?: string;
  /** The same signal as the others with its `join`, but on a pad of its own that the PCB has to connect. */
  apart?: boolean;
  /** Another pad of a pin that's already there: on the PCB only. */
  hidden?: boolean;
  /** Current this supply can give, in mA. */
  budget?: number;
  /** Its number in code, where the id doesn't say. */
  gpio?: number;
  /** A pad on the edge with no leg under it, so it doesn't reach a breadboard's holes. */
  bare?: boolean;
  /** Worth knowing when this pin is used. Shown as a note in the checks. */
  caution?: string;
};

export type Option = { id: string; label: string; choices: { value: string; label: string }[]; initial: string };

/** Something that sits on a board, in mm from its top-left corner. Drawn in 2D and built in 3D from the same list. */
export type Block = { x: number; y: number; w: number; h: number; tall: number; look: 'metal' | 'chip' | 'button' | 'light' | 'antenna'; label?: string; round?: boolean; /** Of its sides, where that isn't its look's. */ color?: string };

/** A pad in mm from the middle of the part. `hole` is drilled through it, and `slot` is that hole's length if it's a long one. */
export type PadShape = { x: number; y: number; w: number; h: number; hole?: number; slot?: number };
/** How a part is soldered flat to a PCB, where that isn't the same as its pins in the circuit. All in mm. */
export type Footprint = { body: { x: number; y: number; w: number; h: number }; tall: number; pads: Record<string, PadShape>; pegs?: { x: number; y: number; r: number }[]; keep?: { x: number; y: number; w: number; h: number } };

export type PartDef = {
  type: string;
  name: string;
  category: 'Boards' | 'Breadboards' | 'Sensors' | 'Outputs' | 'Basics' | 'Power' | 'Chips' | 'Yours';
  summary: string;
  keywords?: string;
  /** Its body is a circle. */
  round?: boolean;
  /** Real outline in mm, and where its top-left corner sits relative to the pin origin, in pitches. */
  size: { w: number; h: number; tall?: number };
  offset: { x: number; y: number };
  pins: Pin[];
  /** A microcontroller board: it runs the code and is powered over USB unless something else feeds it. */
  board?: boolean;
  /** A bare chip to solder on a PCB: nothing on it feeds itself. */
  chip?: boolean;
  footprint?: Footprint;
  /** What a bare chip looks like in 3D, if not a black block with its name on: a module under a metal lid, a metal shell, or a button. */
  look?: 'can' | 'metal' | 'button';
  /** Footprints by the value of the part's `package` option. Without one, it goes through the board on its pins. */
  footprints?: Record<string, Footprint>;
  /** For parts drawn from a list instead of by hand: the board's colour, and what's on it. */
  color?: string;
  blocks?: Block[];
  /** A round colour touch screen facing up: how wide the picture is in pixels and mm. It covers the pins behind it. */
  screen?: { pixels: number; mm: number };
  /** Chips that are part of a board and that code can talk to, by the numbers of the pins they're on. */
  onboard?: { kind: 'amoled' | 'touch' | 'qmi8658' | 'pcf85063'; a: number; b: number; address: number }[];
  /** Current it draws at its busiest, in mA. */
  draws?: number;
  /** For batteries: the voltage when full, which is what can do damage. */
  fullVolts?: number;
  /** Signal pins it can't work without. */
  needs?: string[];
  /** I2C address, and the pin that changes it. */
  i2c?: { address: number; altPin?: string; altAddress?: number };
  options?: Option[];
  facts?: [label: string, value: string][];
};

export type Part = { id: string; type: string; x: number; y: number; rot: 0 | 1 | 2 | 3; name?: string; options?: Record<string, string> };
export type PinRef = { part: string; pin: string };
/** `via`: spots on the sheet the wire was pulled through, from one end to the other. */
export type Wire = { id: string; from: PinRef; to: PinRef; color: string; via?: { x: number; y: number }[] };
export type Circuit = { parts: Part[]; wires: Wire[] };
