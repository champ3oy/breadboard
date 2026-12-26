import { useSyncExternalStore } from 'react';
import type { SimulationCore } from '@/model/simulation';

const KEY = 'breadboard:muted';

/** Plays what the buzzers in a circuit sound, only while code runs. */
export class Speaker {
  private audio: AudioContext | null = null;
  private voices = new Map<string, { tone: OscillatorNode; volume: GainNode }>();
  private watchers = new Set<() => void>();
  muted = localStorage.getItem(KEY) === '1';
  private readonly sim: SimulationCore;
  constructor(sim: SimulationCore) { this.sim = sim; sim.subscribe(() => this.follow()); }

  subscribe = (fn: () => void) => { this.watchers.add(fn); return () => { this.watchers.delete(fn); }; };
  mute(on: boolean) {
    this.muted = on;
    localStorage.setItem(KEY, on ? '1' : '0');
    this.watchers.forEach((fn) => fn());
    this.follow();
  }

  private follow() {
    const { status } = this.sim, live = status.phase === 'running' && !this.muted;
    if (!live) { if (this.audio) this.hush(); return; }
    for (const id of this.sim.buzzing) {
      const hz = this.sim.look(id).hz ?? 0;
      let voice = this.voices.get(id);
      if (!hz && !voice) continue;
      this.audio ??= new AudioContext();
      if (!voice) {
        const tone = this.audio.createOscillator(), volume = this.audio.createGain();
        tone.type = 'square'; // What a pin that's only ever on or off sounds like.
        volume.gain.value = 0;
        tone.connect(volume).connect(this.audio.destination);
        tone.start();
        this.voices.set(id, voice = { tone, volume });
      }
      const now = this.audio.currentTime;
      if (hz) voice.tone.frequency.setValueAtTime(Math.min(hz, 18_000), now);
      voice.volume.gain.setTargetAtTime(hz ? 0.04 : 0, now, 0.004); // A little slope, or every note clicks.
    }
  }
  private hush() { void this.audio!.close(); this.audio = null; this.voices.clear(); }
}

export const useMuted = (speaker: Speaker) => useSyncExternalStore(speaker.subscribe, () => speaker.muted);
