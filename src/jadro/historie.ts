import type { DataMapy, VznikUzlu } from '../adapter.ts';

export function konstantyHistorie() { return { zakladS: 15, logS: 15, zakladSouboru: 100, minS: 20, maxS: 60, nabehMs: 400 } as const; }
export function delkaHistorie(n: number): number {
 const HISTORIE = konstantyHistorie();
 return Math.min(HISTORIE.maxS, Math.max(HISTORIE.minS, HISTORIE.zakladS + HISTORIE.logS * Math.log10(Math.max(1, n) / HISTORIE.zakladSouboru))) * 1000;
}
export function pripravHistorii(nodes: DataMapy['nodes'], vznik: readonly (VznikUzlu | null)[]) {
 const soubory = nodes.flatMap((uzel, i) => uzel[2] !== 0 && vznik[i] ? [i] : []);
 soubory.sort((a, b) => vznik[a]!.cas - vznik[b]!.cas || vznik[a]!.ctime - vznik[b]!.ctime || (nodes[a][4] < nodes[b][4] ? -1 : nodes[a][4] > nodes[b][4] ? 1 : 0));
 const poradi = new Float64Array(nodes.length).fill(Infinity);
 soubory.forEach((i, poradiSouboru) => { poradi[i] = poradiSouboru; });
 for (let i = nodes.length - 1; i > 0; i--) {
  const rodic = nodes[i][0]!;
  poradi[rodic] = Math.min(poradi[rodic], poradi[i]);
 }
 const trvani = delkaHistorie(soubory.length);
 return { soubory, poradi, trvani, vznik };
}
export type CasovaOsa = ReturnType<typeof pripravHistorii>;
export function odhaleno(osa: CasovaOsa, cas: number): number {
 return Math.min(osa.soubory.length, Math.max(1, Math.floor(Math.max(0, cas) / osa.trvani * Math.max(0, osa.soubory.length - 1)) + 1));
}
export interface ObalHistorie { x0: number; y0: number; x1: number; y1: number }
export function diagnostikaVzniku(vznik: readonly (VznikUzlu | null)[], typy: readonly number[]) {
 const mesice: Record<string, number> = {}, dny: Record<string, number> = {}, zdroje = { frontmatter: 0, ctime: 0, mtime: 0 };
 let souboru = 0;
 vznik.forEach((zaznam, i) => {
  if (!zaznam || typy[i] === 0) return;
  souboru++;
  const den = new Date(zaznam.cas).toISOString().slice(0, 10), mesic = den.slice(0, 7);
  mesice[mesic] = (mesice[mesic] ?? 0) + 1; dny[den] = (dny[den] ?? 0) + 1; zdroje[zaznam.zdroj]++;
 });
 return { mesice: Object.fromEntries(Object.entries(mesice).sort()), zdroje, souboru, podilNejcastejsihoDne: souboru ? Math.max(...Object.values(dny)) / souboru : 0 };
}

export function vychoziRychlost(n: number): number { return Math.max(0, n - 1) / (delkaHistorie(n) / 1000); }
export function minimumRychlosti(n: number): number { return Math.min(5, vychoziRychlost(n)); }
export function maximumRychlosti(n: number): number { return Math.max(1000, vychoziRychlost(n)); }
export function nactiRychlost(hodnota: unknown, n: number): number {
 if (n <= 1) return vychoziRychlost(n);
 const cislo = typeof hodnota === 'number' ? hodnota : typeof hodnota === 'string' && hodnota.trim() ? Number(hodnota) : NaN;
 return Number.isFinite(cislo) && cislo > 0 ? Math.max(minimumRychlosti(n), Math.min(maximumRychlosti(n), cislo)) : vychoziRychlost(n);
}
export function polohaRychlosti(rychlost: number, n: number): number { return n <= 1 ? 0 : Math.max(0, Math.min(1, Math.log(rychlost / minimumRychlosti(n)) / Math.log(maximumRychlosti(n) / minimumRychlosti(n)))); }
export function rychlostZPolohy(poloha: number, n: number): number { return n <= 1 ? vychoziRychlost(n) : minimumRychlosti(n) * Math.pow(maximumRychlosti(n) / minimumRychlosti(n), Math.max(0, Math.min(1, poloha))); }
export function nasobicRychlosti(rychlost: number, n: number): number { return n > 1 ? rychlost / vychoziRychlost(n) : 1; }
export function zbyvaHistorie(osa: CasovaOsa, cas: number, rychlost: number): number { return Math.ceil(Math.max(0, osa.trvani - cas) / 1000 / nasobicRychlosti(rychlost, osa.soubory.length)); }
export interface HodinyHistorie { cas: number; posledni: number; pauza: boolean; narozeni: Float64Array }
export function posunHistorii(h: HodinyHistorie, osa: CasovaOsa, ted: number, nasobic: number): void {
 const pred = h.cas, delta = Math.max(0, ted - h.posledni);
 if (!h.pauza) h.cas += delta * nasobic;
 for (let p = odhaleno(osa, pred); p < odhaleno(osa, h.cas); p++) {
  const prah = p / Math.max(1, osa.soubory.length - 1) * osa.trvani;
  h.narozeni[p] = h.posledni + (prah - pred) / nasobic;
 }
 h.posledni = ted;
}
export function alfaRealne(osa: CasovaOsa, narozeni: Float64Array, i: number, ted: number): number {
 const zacatek = narozeni[osa.poradi[i]];
 return zacatek === undefined || !Number.isFinite(zacatek) ? 0 : Math.max(0.02, Math.min(1, 0.02 + 0.98 * (ted - zacatek) / konstantyHistorie().nabehMs));
}
