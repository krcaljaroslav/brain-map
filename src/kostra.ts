import type { TFile, Vault } from 'obsidian';
import type { DataMapy } from './adapter.ts';
import { parsujPoznamku } from './jadro/poznamka/parser.ts';
import { hlavniUroven } from './jadro/poznamka/rust.ts';

export function pocetVetvi(nadpisy: readonly { level: number }[]): number {
  const hlavni = hlavniUroven(nadpisy);
  return nadpisy.filter(n => n.level === hlavni).length;
}

export type Vysledek = { mtime: number; size: number; k1: number };
type Prijemce = (zmeny: ReadonlyMap<string, Vysledek>) => void;
type Beh = { data: DataMapy; index: number };
const SOUBEH = 4;
const ROZPOCET_MS = 3; // rezerva do osmi ms na dokončení rozpracované poznámky
const VELKA_POZNAMKA = 32 * 1024;
const pauza = () => new Promise<void>(resolve => globalThis.setTimeout(resolve, 0));

/** Jedna fronta pro všechny listy. Z textu zůstává mezi otevřeními jen počet. */
export class KostraPoznamek {
  private readonly pamet = new Map<string, Vysledek>();
  private readonly prijemci = new Set<Prijemce>();
  private beh: Beh | null = null;

  constructor(private readonly vault: Vault) {}

  najdi(soubor: TFile): number | undefined {
    const v = this.pamet.get(soubor.path);
    if (!v) return;
    if (v.mtime === soubor.stat.mtime && v.size === soubor.stat.size) return v.k1;
    this.pamet.delete(soubor.path);
  }

  zapomen(cesta: string, slozka: boolean): void {
    this.pamet.delete(cesta);
    if (!slozka) return;
    for (const klic of this.pamet.keys()) if (klic.startsWith(cesta + '/')) this.pamet.delete(klic);
  }

  pripoj(prijemce: Prijemce): () => void {
    this.prijemci.add(prijemce);
    return () => {
      this.prijemci.delete(prijemce);
      if (!this.prijemci.size) this.beh = null;
    };
  }

  dopln(data: DataMapy): void {
    if (!this.prijemci.size) return;
    if (this.beh) {
      // Po resolved/changed dokončíme rozčtenou čtveřici. Nový průchod přeskočí hotové verze.
      this.beh.data = data;
      this.beh.index = 0;
      return;
    }
    const beh = { data, index: 0 };
    this.beh = beh;
    globalThis.setTimeout(() => {
      void this.spocitej(beh).catch(() => {
        // Nečekaná chyba nesmí zablokovat další doplnění ani zrušit novější běh.
        if (this.beh === beh) this.beh = null;
      });
    }, 0);
  }

  private async nacti(soubor: TFile, odhad: number) {
    const { path, stat: { mtime, size } } = soubor;
    let text: string | undefined;
    try {
      text = await this.vault.cachedRead(soubor);
    } catch {
      // Odhad neukládáme jako výsledek, příští událost může čtení zopakovat.
    }
    return { soubor, path, mtime, size, text, odhad };
  }

  private async spocitej(beh: Beh): Promise<void> {
    const zmeny = new Map<string, Vysledek>();
    let zacatek = performance.now();
    let velka = false;
    while (this.beh === beh) {
      const davka = [];
      while (beh.index < beh.data.nodes.length && davka.length < SOUBEH) {
        if (performance.now() - zacatek >= ROZPOCET_MS) {
          if (davka.length) break;
          await pauza();
          if (this.beh !== beh) return;
          zacatek = performance.now();
          velka = false;
        }
        const i = beh.index++;
        const [, , typ, , cesta] = beh.data.nodes[i];
        if (typ !== 1) continue;
        const soubor = this.vault.getFileByPath(cesta);
        if (soubor && this.najdi(soubor) === undefined) davka.push(this.nacti(soubor, beh.data.kostra?.[i] ?? 0));
      }
      const prectene = await Promise.all(davka);
      if (this.beh !== beh) return;
      for (const { soubor, path, mtime, size, text, odhad } of prectene) {
        // Rozpočet patří celému vláknu, i když cachedRead vrací už splněné Promise.
        if (velka || size >= VELKA_POZNAMKA || performance.now() - zacatek >= ROZPOCET_MS) {
          await pauza();
          if (this.beh !== beh) return;
          zacatek = performance.now();
        }
        velka = size >= VELKA_POZNAMKA;
        if (this.vault.getFileByPath(path) !== soubor || soubor.path !== path) continue;
        if (soubor.stat.mtime !== mtime || soubor.stat.size !== size) {
          beh.index = 0;
          continue;
        }
        let k1: number | undefined;
        if (text !== undefined) {
          try {
            k1 = pocetVetvi(parsujPoznamku(text).headings);
          } catch {
            // Stejně jako po chybě čtení předáme odhad a příště zkusíme poznámku znovu.
          }
        }
        const vysledek = { mtime, size, k1: k1 ?? odhad };
        if (k1 !== undefined) this.pamet.set(path, vysledek);
        zmeny.set(path, vysledek);
      }
      if (beh.index === beh.data.nodes.length) {
        this.beh = null;
        if (zmeny.size) for (const prijemce of this.prijemci) prijemce(zmeny);
      }
    }
  }
}
