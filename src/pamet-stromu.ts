import type { TFile, Vault } from 'obsidian';
import { sestavStrom, type PoziceMD, type StromPoznamky } from './jadro/poznamka/strom.ts';
import { konecHlavicky, parsujPoznamku } from './jadro/poznamka/parser.ts';
import type { DataMapy } from './adapter.ts';
import { prilohyPluginu, spojPrilohy } from './nahledy.ts';

interface Verze {
  soubor: TFile;
  mtime: number;
  size: number;
}

interface Polozka extends Verze {
  text: string;
  bajty: number;
  strom: StromPoznamky;
  editor: boolean;
}

function stejnaVerze(p: Verze, f: TFile) {
  return p.soubor === f && p.mtime === f.stat.mtime && p.size === f.stat.size;
}

/** Jedna paměť na pohled. Souběžný růst a klik sdílejí čtení, nikoli odhlášení. */
export class PametStromu {
  // Jádro může ještě kreslit strom, který se do LRU nevešel.
  private readonly verze = new WeakMap<StromPoznamky, Verze & { revize?: number }>();
  private readonly revize = new WeakMap<TFile, number>();
  private readonly lru = new Map<string, Polozka>();
  private readonly cteni = new Map<TFile, { mtime: number; size: number; text: Promise<string> }>();
  private pripnute = new Set<string>();
  panel: string | null = null;
  private indexy = new Map<string, number>();

  // I strom mimo LRU může být na plátně. Obsah patří k jeho přesné verzi, nikoli k cestě.
  private readonly zdroje = new WeakMap<StromPoznamky, { text: string; pozice: PoziceMD }>();

  constructor(private readonly vault: Vault, private readonly chyba: string, private readonly proPanel = false) {}

  obsahPanelu(strom: StromPoznamky) {
    const zdroj = this.zdroje.get(strom);
    if (!zdroj) return;
    const text = zdroj.text.split('\n');
    // Pozice stromu i editoru se počítají od prvního řádku souboru.
    text.fill('', 0, konecHlavicky(text) + 1);
    return { text, pozice: zdroj.pozice, jenNadpisy: false };
  }

  nastavIndexy(nodes: DataMapy['nodes']) {
    this.indexy = new Map(nodes.map((n, i) => [n[4], i]));
  }

  index(cesta: string) { return this.indexy.get(cesta); }

  // Po přejmenování může na původní cestě ležet jiná poznámka.
  souborStromu(strom: StromPoznamky) { return this.verze.get(strom)?.soubor ?? null; }

  plati(strom: StromPoznamky) {
    const v = this.verze.get(strom);
    return !!v && v.revize === this.revize.get(v.soubor) && stejnaVerze(v, v.soubor) && this.vault.getFileByPath(strom.cesta) === v.soubor;
  }

  pripni(cesty: string[]) { this.pripnute = new Set(cesty); }

  *stromy() {
    for (const [cesta, p] of this.lru) {
      const i = this.indexy.get(cesta);
      if (i === undefined || (!p.editor && !this.plati(p.strom))) {
        this.lru.delete(cesta);
      } else yield [i, p.strom] as const;
    }
  }

  zapomen(cesta: string) { this.lru.delete(cesta); }

  // changed může předběhnout modify i změnu stat. Zruší také rozpracované čtení.
  zneplatni(f: TFile) {
    const p = this.lru.get(f.path);
    if (p && !p.editor) this.zapomen(f.path);
    this.revize.set(f, (this.revize.get(f) ?? 0) + 1);
    this.cteni.delete(f);
  }

  private uloz(cesta: string, p: Polozka) {
    this.lru.delete(cesta);
    if (p.bajty > 8_000_000) return;
    let zbyva = 8_000_000 - p.bajty;
    for (const v of this.lru.values()) zbyva -= v.bajty;
    for (const [k, v] of this.lru) {
      if (this.lru.size < 24 && zbyva >= 0) break;
      if (k === this.panel || this.pripnute.has(k)) continue;
      this.lru.delete(k);
      zbyva += v.bajty;
    }
    // Když se nevejde, čekatel dostane strom přímo, bez další kopie v LRU.
    if (this.lru.size < 24 && zbyva >= 0) this.lru.set(cesta, p);
  }

  zTextu(cesta: string, soubor: TFile, vstup: string, editor: boolean) {
    const text = vstup.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const p = this.lru.get(cesta);
    const shoda = p && stejnaVerze(p, soubor) && p.text === text;
    let strom: StromPoznamky;
    if (shoda) strom = p.strom;
    else {
      const pozice = parsujPoznamku(text);
      const prilohy = prilohyPluginu(text, pozice);
      strom = sestavStrom(text, pozice, { cesta });
      spojPrilohy(strom, prilohy);
      if (this.proPanel) this.zdroje.set(strom, { text, pozice });
    }
    const bajty = shoda ? p.bajty : new TextEncoder().encode(text).length;
    const verze = { soubor, mtime: soubor.stat.mtime, size: soubor.stat.size };
    this.verze.set(strom, { ...verze, revize: this.revize.get(soubor) });
    this.uloz(cesta, { ...verze, text, bajty, strom, editor });
    return strom;
  }

  async zeSouboru(cesta: string, signal: AbortSignal) {
    return this.pokus(cesta, signal, true);
  }

  private async pokus(cesta: string, signal: AbortSignal, opakovat: boolean): Promise<StromPoznamky> {
    const f = this.vault.getFileByPath(cesta);
    if (!f) throw new Error(this.chyba);
    const p = this.lru.get(cesta);
    if (p && !p.editor && stejnaVerze(p, f)) {
      this.lru.delete(cesta);
      this.lru.set(cesta, p);
      return p.strom;
    }
    const { mtime, size } = f.stat;
    const revize = this.revize.get(f);
    let cteni = this.cteni.get(f);
    if (!cteni || cteni.mtime !== mtime || cteni.size !== size) {
      cteni = { mtime, size, text: this.vault.cachedRead(f) };
      this.cteni.set(f, cteni);
    }
    try {
      const text = await cteni.text;
      if (signal.aborted) throw new DOMException('', 'AbortError');
      const zivy = this.lru.get(cesta);
      if (zivy?.editor && zivy.soubor === f) return zivy.strom;
      if (revize !== this.revize.get(f) || this.vault.getFileByPath(cesta) !== f || !stejnaVerze({ soubor: f, mtime, size }, f)) {
        if (opakovat) return this.pokus(cesta, signal, false);
        throw new Error(this.chyba);
      }
      return this.zTextu(cesta, f, text, false);
    } finally {
      if (this.cteni.get(f) === cteni) this.cteni.delete(f);
    }
  }
}
