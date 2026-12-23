import type { App, TAbstractFile, TFile } from 'obsidian';
import { vytvorPrvek } from './dom-prvky.ts';
import { nahradKod } from './jadro/poznamka/parser.ts';
import { ikonaPrilohy, konecCile, konecPopisu, VLOZENI_WIKI, type PoziceMD, type StromPoznamky, type UzelPoznamky } from './jadro/poznamka/strom.ts';

// Pro párování s Textem potřebujeme zdrojový sloupec, pro vault celý nezkrácený cíl.
const sloupce = new WeakMap<UzelPoznamky, number>();
interface Cil { link: string; line: number; sloupec: number }

// Parser parity vrací jen wiki vložení. Přímé cíle Markdownu doplníme jen pro plugin,
// v textových úsecích parseru, mimo kód. Původní čísla řádků a text zůstávají.
export function prilohyPluginu(text: string, pozice: PoziceMD) {
  const radky = new Map<number, Cil[]>();
  if (!text.includes('![')) return radky;
  const zdroj = text.split('\n');
  const wiki = new Map<number, Set<string>>();
  for (const { line, link } of pozice.embeds) {
    if (!wiki.has(line)) wiki.set(line, new Set());
    wiki.get(line)!.add(link.split('#', 1)[0].trim());
  }
  for (const {line, endLine} of [...pozice.sections.filter(s => s.type === 'paragraph' || s.type === 'heading'), ...pozice.listItems]) {
    const blok = line === endLine ? zdroj[line] : zdroj.slice(line, endLine+1).join('\n');
    if (!blok.includes('![')) continue;
    const bezKodu = nahradKod(blok, ' ');
    const radkyBloku = line === endLine ? [bezKodu] : bezKodu.split('\n');
    for (const [i, s] of radkyBloku.entries()) {
      const r = line+i;
      if (!s.includes('![') || radky.has(r)) continue;
      const cile: Cil[] = [];
      for (const m of s.matchAll(VLOZENI_WIKI)) {
        const link = m[1].trim();
        if (wiki.get(r)?.has(link)) cile.push({line:r, link, sloupec:m.index!});
      }
      for (let j = s.indexOf('!['); j >= 0; j = s.indexOf('![', j+1)) {
        if (s[j+2] === '[' || s[j-1] === '\\') continue;
        const za = konecPopisu(s, j+1);
        if (za < 0) break;
        if (s[za+1] !== '(') continue;
        const konec = konecCile(s, za+1);
        if (konec < 0) break;
        const cil = s.slice(za+2, konec).trim();
        const raw = (cil.startsWith('<') ? cil.slice(1, cil.indexOf('>')) : cil.split(/\s/, 1)[0]).split('#', 1)[0];
        let link = raw;
        try { link = decodeURIComponent(raw); } catch { /* Doslovné procento ve jméně. */ }
        if (link) cile.push({line:r, link, sloupec:j});
        j = konec;
      }
      if (cile.length > 1) cile.sort((a,b) => a.sloupec-b.sloupec);
      radky.set(r, cile);
    }
  }
  pozice.embeds = pozice.embeds.filter(e => !radky.has(e.line));
  for (const cile of radky.values()) for (const cil of cile) pozice.embeds.push(cil);
  return radky;
}

export function spojPrilohy(strom: StromPoznamky, radky: Map<number, Cil[]>) {
  if (!radky.size) return;
  const poradi = new Map<number, number>();
  for (const u of strom.uzly) {
    if (u.druh !== 'priloha') continue;
    const r = u.radekOd, i = poradi.get(r) ?? 0;
    poradi.set(r, i+1);
    const cil = radky.get(r)?.[i];
    if (cil && u.ikona === 'obrazek') {
      u.obrazek = cil.link;
      sloupce.set(u, cil.sloupec);
    }
  }
}

interface Polozka {
  strom: StromPoznamky;
  uzel: UzelPoznamky;
  soubor: TFile;
  cesta: string;
  mtime: number;
  size: number;
  platno?: HTMLCanvasElement;
  misto?: HTMLElement;
}

const cizi = /^(?:[a-z][a-z0-9+.-]*:|[/\\]{2})/i;
const MAX_NAHLEDU = 24;

/** Jedno dekódování na pohled. Mapa a Text sdílejí malé plátno i životnost. */
export class Nahledy {
  private readonly polozky = new Map<UzelPoznamky, Polozka>();
  private fronta: Polozka[] = [];
  private bezi = false;
  private aktivni?: { img: HTMLImageElement; polozka: Polozka; zrus: () => void };
  private readonly radky = new Map<number, UzelPoznamky[]>();
  private panel: StromPoznamky | null = null;
  private prekresli?: () => void;

  constructor(private readonly app: App, private readonly dokument: Document,
    private readonly zdroj: (strom: StromPoznamky) => TFile | null,
    private readonly platiStrom: (strom: StromPoznamky) => boolean) {}

  otevri(strom: StromPoznamky | null) {
    this.prestav(strom);
    this.panel = strom;
    if (strom) for (const u of strom.uzly) {
      if (!u.obrazek) continue;
      if (!this.radky.has(u.radekOd)) this.radky.set(u.radekOd, []);
      this.radky.get(u.radekOd)!.push(u);
    }
  }

  // Převod je synchronní. Každý výskyt v Textu potřebuje vlastní DOM uzel.
  prestav(strom: StromPoznamky | null, rozsah: 'lokalni' | 'pohled' = 'pohled') {
    if (!strom || !this.polozky.size) return this.uvolni();
    const hotove = new Map<TFile, Polozka[]>();
    for (const p of this.polozky.values()) {
      if (!p.platno || p.strom.cesta !== strom.cesta || this.zdroj(p.strom) !== this.zdroj(strom) || !this.plati(p)) continue;
      if (!hotove.has(p.soubor)) hotove.set(p.soubor, []);
      hotove.get(p.soubor)!.push(p);
    }
    const prevzate: Polozka[] = [];
    for (const uzel of strom.uzly) {
      if (!hotove.size) break;
      if (!uzel.obrazek) continue;
      const soubor = this.vyres(strom, uzel.obrazek);
      if (!soubor) continue;
      const vyskyty = hotove.get(soubor);
      const p = vyskyty?.shift();
      if (!p) continue;
      if (!vyskyty?.length) hotove.delete(soubor);
      this.polozky.delete(p.uzel);
      prevzate.push({ ...p, strom, uzel, misto: undefined });
    }
    if (rozsah === 'lokalni') {
      for (const p of this.polozky.values()) {
        if (p.strom.cesta === strom.cesta) this.odstran(p);
      }
    } else this.uvolni();
    for (const p of prevzate) this.polozky.set(p.uzel, p);
  }

  private odstran(p: Polozka) {
    this.polozky.delete(p.uzel);
    if (this.aktivni?.polozka === p) {
      const { img, zrus } = this.aktivni;
      // Po odebrání src může decode() při načítání zůstat viset.
      // Už načtený obrázek necháme doběhnout, aby se dekódování nepřekryla.
      const nacteno = img.complete;
      img.removeAttribute('src');
      if (!nacteno) zrus();
    }
    this.fronta = this.fronta.filter(cekajici => cekajici !== p);
    if (p.platno) p.platno.width = 0;
    if (p.misto) p.misto.textContent = '🖼';
  }

  // Skrytý symbol zachová délku textu pro převod kliknutého znaku na sloupec zdroje.
  private zobraz(misto: HTMLElement, platno: HTMLCanvasElement) {
    const symbol = vytvorPrvek(this.dokument, 'span');
    symbol.className = 'md-skryte';
    symbol.textContent = '🖼';
    misto.replaceChildren(symbol, platno);
  }

  uvolni() {
    this.panel = null;
    this.radky.clear();
    for (const p of this.polozky.values()) this.odstran(p);
    this.prekresli = undefined;
  }

  pripni(cesty: string[]) {
    for (const p of this.polozky.values()) {
      if (p.strom !== this.panel && !cesty.includes(p.strom.cesta)) this.odstran(p);
    }
  }

  zmena(soubor: TAbstractFile, zmenaCesty = false) {
    // Před obnovou prvního výskytu musí zmizet i všechny jeho staré kopie.
    const dotcene = [...this.polozky.values()].filter(p =>
      soubor === p.soubor || soubor.path === p.cesta || (zmenaCesty && soubor === this.zdroj(p.strom)));
    for (const p of dotcene) this.odstran(p);
    for (const p of dotcene) {
      if (p.misto) {
        const nova = this.ziskej(p.strom, p.uzel);
        if (nova) {
          nova.misto = p.misto;
          if (nova.platno) this.zobraz(p.misto, nova.platno);
        }
      }
    }
    if (dotcene.length) this.prekresli?.();
  }

  mapa(strom: StromPoznamky, uzel: UzelPoznamky, prekresli: () => void) {
    this.prekresli = prekresli;
    return this.ziskej(strom, uzel)?.platno;
  }

  text(radek: number, rozbor: {skryte: ([number, number] | null)[]}) {
    const vlozeni = new Map<number, HTMLElement>();
    for (const uzel of this.radky.get(radek) ?? []) {
      const symbol = rozbor.skryte[sloupce.get(uzel)!];
      if (!symbol || !this.panel) continue;
      const p = this.ziskej(this.panel, uzel);
      if (!p) continue;
      const misto = p.misto = vytvorPrvek(this.dokument, 'span');
      misto.className = 'obal-nahled';
      misto.textContent = '🖼';
      if (p.platno) this.zobraz(misto, p.platno);
      vlozeni.set(symbol[0], misto);
    }
    return vlozeni;
  }

  private vyres(strom: StromPoznamky, obrazek: string) {
    const cil = obrazek.trim();
    if (cizi.test(cil)) return;
    const zdroj = this.zdroj(strom);
    if (!zdroj || this.app.vault.getFileByPath(zdroj.path) !== zdroj) return;
    try {
      const soubor = this.app.metadataCache.getFirstLinkpathDest(cil, zdroj.path);
      if (!soubor || ikonaPrilohy(soubor.path) !== 'obrazek') return;
      return soubor;
    } catch { return; }
  }

  private ziskej(strom: StromPoznamky, uzel: UzelPoznamky) {
    if (!uzel.obrazek || (this.panel && this.panel !== strom)) return;
    const stara = this.polozky.get(uzel);
    if (stara) return stara;
    // Soused překreslený novým stromem: jeho staré položky by jinak zabíraly strop až do výměny panelu.
    if ([...this.polozky.values()].some(p => p.strom !== strom && p.strom.cesta === strom.cesta)) {
      this.prestav(strom, 'lokalni');
      const prevzata = this.polozky.get(uzel);
      if (prevzata) return prevzata;
    }
    if (this.polozky.size >= MAX_NAHLEDU) {
      // Změněný soused bez obrázků si o náhled neřekne. Jeho staré položky uvolní až první platný zájemce.
      if (!this.platiStrom(strom)) return;
      for (const p of this.polozky.values()) if (!this.platiStrom(p.strom)) this.odstran(p);
      if (this.polozky.size >= MAX_NAHLEDU) return;
    }
    const soubor = this.vyres(strom, uzel.obrazek);
    if (!soubor) return;
    const { mtime, size } = soubor.stat;
    const p: Polozka = {strom, uzel, soubor, cesta: soubor.path, mtime, size};
    this.polozky.set(uzel, p);
    this.fronta.push(p);
    if (!this.bezi) void this.dekoduj();
    return p;
  }

  private plati(p: Polozka) {
    return this.polozky.get(p.uzel) === p && p.cesta === p.soubor.path &&
      p.mtime === p.soubor.stat.mtime && p.size === p.soubor.stat.size &&
      this.app.vault.getFileByPath(p.cesta) === p.soubor;
  }

  private async dekoduj() {
    this.bezi = true;
    try {
      while (this.fronta.length) {
        const p = this.fronta.shift()!;
        try {
          if (this.plati(p)) await this.nacti(p);
        } catch { /* Chybějící nebo nečitelný obrázek si ponechá symbol. */ }
      }
    } finally { this.bezi = false; }
  }

  private async nacti(p: Polozka) {
    for (const jiny of this.polozky.values()) {
      if (jiny.soubor === p.soubor && jiny.platno && this.plati(jiny)) {
        this.nakresli(p, jiny.platno, jiny.platno.width, jiny.platno.height);
        return;
      }
    }
    const img = vytvorPrvek(this.dokument, 'img');
    const zruseno = new Promise<void>(zrus => {
      this.aktivni = { img, polozka: p, zrus };
    });
    try {
      img.src = this.app.vault.getResourcePath(p.soubor);
      await Promise.race([img.decode(), zruseno]);
      if (!this.plati(p)) return;
      if (!img.naturalWidth || !img.naturalHeight) return;
      const k = Math.min(1, 320 / img.naturalWidth, 240 / img.naturalHeight);
      this.nakresli(p, img, img.naturalWidth * k, img.naturalHeight * k);
    } finally {
      img.removeAttribute('src');
      this.aktivni = undefined;
    }
  }

  private nakresli(p: Polozka, zdroj: HTMLImageElement | HTMLCanvasElement, sirka: number, vyska: number) {
    const male = vytvorPrvek(this.dokument, 'canvas');
    male.width = Math.max(1, Math.round(sirka));
    male.height = Math.max(1, Math.round(vyska));
    const ctx = male.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, male.width, male.height);
    ctx.drawImage(zdroj, 0, 0, male.width, male.height);
    p.platno = male;
    if (p.misto) this.zobraz(p.misto, male);
    this.prekresli?.();
  }
}
