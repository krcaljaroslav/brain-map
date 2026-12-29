import { vytvorPanelTextu } from './panel-textu.ts';
import { vytvorPrvek } from './dom-prvky.ts';
import { EditorPoznamky } from './editor-poznamky.ts';
import { Nahledy } from './nahledy.ts';
import { getLanguage, ItemView, Notice, Platform, TFile, type App, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { platnyStavPohledu, vytvorMapu, type InstanceMapy, type StavPohledu, type VolbyMapy } from './jadro/mapa.ts';
import type { KostraPoznamek, Vysledek } from './kostra.ts';
import type { DataMapy, Vazba } from './adapter.ts';
import type { ZaznamGeometrie } from './diagnostika.ts';
import { PROMENNA_ODSAZENI, PROMENNA_PREKRYVU, pripojProstorListu, type ProstorListu } from './prostor-listu.ts';
import { t, textyMapy, textyHistorie, textyNoteMap } from './i18n.ts';

export const TYP_POHLEDU = 'brain-map';
const ODSTUP_KOSTRY_MS = 2000;
const KLIC_SBALENE = 'mozek.sbalene';

/** Co pohled potřebuje od pluginu (ne třída pluginu: main.ts importuje pohled, kruh by se nehodil). */
export interface PluginProPohled {
  postavData(): DataMapy;
  readonly kostraPoznamek?: KostraPoznamek;
  /** Volby jádra pod klíči mozek.* z nastavení pluginu (sbalené cesty, které ve vaultu teď nejsou, plugin nepředá, ale neukládá). */
  hodnotyMapy(): Record<string, string>;
  /** Změna volby z UI mapy (uloz; null = zapomen) do nastavení pluginu a data.json; znaPohled = cesta je ve snímku dat, který mapa dostala. */
  zmenaZMapy(klic: string, hodnota: string | null, znaPohled?: (cesta: string) => boolean): void;
  /** Záznam geometrie listu pro Export diagnostiky ; bez něj pohled nic nezaznamenává. */
  readonly zaznamGeometrie?: ZaznamGeometrie;
}

/**
 * Otevře poznámku podle přesné cesty z mapy (ne URI). PC: vždy nový list (getLeaf('tab')), list mapy se nepřepíše.
 * Mobil (Platform.isMobile, WBS B3): bez nové záložky, přímo v listu mapy (listMapy = this.leaf pohledu), zpět na mapu vede
 * tlačítko Zpět Obsidianu (historie listu znovu otevře pohled a getState/setState vrátí pohled i výběr, P6). Ne getLeaf(false): ten vrací
 * aktivní navigovatelný list, ne nutně mapu . Bez listu mapy i mobil otevře nový list.
 */
export async function otevriPoznamku(app: App, cesta: string, listMapy: WorkspaceLeaf | null = null, radek?: number): Promise<boolean> {
  const soubor = app.vault.getAbstractFileByPath(cesta);
  if (!(soubor instanceof TFile)) {
    if (/\.md$/i.test(cesta)) new Notice(textyNoteMap(getLanguage()).staryStrom);
    else new Notice(t('souborChybi', { cesta }));
    return false;
  }
  if (Platform.isMobile && listMapy) {
    if (radek === undefined) await listMapy.openFile(soubor);
    else await listMapy.openFile(soubor, { state: { mode: 'source', source: true }, eState: { line: radek } });
  } else await app.workspace.getLeaf('tab').openFile(soubor);
  return true;
}

/** Událost resolved: nové vazby převede na indexy stromu, který jádro už zobrazuje; nové konce počkají na Obnovit. */
export function vazbyKeStejnemuStromu(stara: DataMapy, nova: DataMapy): Vazba[] | null {
  const platna = (mapa: DataMapy): boolean => !!mapa && Array.isArray(mapa.nodes) && Array.isArray(mapa.links)
    && mapa.nodes.every((uzel) => Array.isArray(uzel) && typeof uzel[4] === 'string')
    && new Set(mapa.nodes.map((uzel) => uzel[4])).size === mapa.nodes.length
    && mapa.links.every((vazba) => Array.isArray(vazba) && vazba.length === 2
      && vazba.every((index) => Number.isInteger(index) && index >= 0 && index < mapa.nodes.length));
  if (!platna(stara) || !platna(nova)) return null;
  const indexy = new Map(stara.nodes.map((uzel, index) => [uzel[4], index]));
  const prevedene: Vazba[] = [];
  for (const [a, b] of nova.links) {
    const zdroj = indexy.get(nova.nodes[a][4]), cil = indexy.get(nova.nodes[b][4]);
    if (zdroj !== undefined && cil !== undefined) prevedene.push([zdroj, cil]);
  }
  return prevedene;
}

export class MozekPohled extends ItemView {
  private odpojText?: () => void;
  private editor?: EditorPoznamky;
  private nahledy?: Nahledy;
  private readonly zEditoru = new Map<string, Vysledek>();
  private odpojKostru?: () => void;
  private odkladKostry?: ReturnType<typeof globalThis.setTimeout>;
  private readonly zachyceneUkazatele = new Set<number>();
  private posledniKostra = -Infinity;
  private readonly zmenyKostry = new Map<string, Vysledek>();
  private mapa: InstanceMapy | null = null;
  private data: DataMapy | null = null;
  private cekajiciZmena: { okno: Window; id: number } | null = null;
  /** setState před onOpen (na pořadí volání hostitele se nespoléhá) a poslední stav jádra pro getState po onClose. */
  private stavKObnoveni: unknown = null;
  private stavPoZavreni: StavPohledu | null = null;
  /** Odpojení ResizeObserveru záznamu geometrie (posluchače odebere unload přes registerDomEvent). */
  private odpojGeometrii: (() => void) | null = null;
  /** Měření prostoru listu (P8: padding hostitele a překryv spodní lištou); posluchače odebere unload, pozorovatel onClose. */
  private prostor: ProstorListu | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: PluginProPohled) {
    super(leaf);
  }

  getViewType(): string {
    return TYP_POHLEDU;
  }

  getDisplayText(): string {
    return t('nazevPohledu');
  }

  getIcon(): string {
    return 'brain';
  }

  async onOpen(): Promise<void> {
    this.data = this.plugin.postavData();
    // před jádrem (P8): jeho pozorovatel vzniká dřív než pozorovatel jádra, takže kořen je natažený o padding hostitele, než ho jádro změří
    this.prostor = pripojProstorListu(this.contentEl, (cil, typ, fn, dalsi) => {
      this.registerDomEvent(cil as HTMLElement, typ as keyof HTMLElementEventMap, fn, dalsi);
    }, Platform.isMobile);
    const texty = textyNoteMap(getLanguage());
    const editor = this.editor = new EditorPoznamky(this.app, this.leaf, texty, () => this.mapa, (strom, soubor, k1) => {
      const cesta = strom.cesta;
      const data = this.data;
      if (!data?.kostra) return;
      const i = editor.pamet.index(cesta);
      if (i === undefined) return;
      data.kostra[i] = k1;
      if (!Platform.isPhone) this.nahledy?.prestav(strom, 'lokalni');
      this.zmenyKostry.delete(cesta);
      this.zEditoru.set(cesta, { k1, mtime: soubor.stat.mtime, size: soubor.stat.size });
    });
    editor.pamet.nastavIndexy(this.data.nodes);
    this.registerEvent(this.app.workspace.on('file-open', () => editor.kontrola()));
    this.registerEvent(this.app.vault.on('delete', f => editor.smazano(f)));
    const dokument = this.contentEl.ownerDocument;
    const nahledy = this.nahledy = new Nahledy(this.app, dokument, strom => editor.pamet.souborStromu(strom),
      // Uložení otevřené poznámky změní stat, její strom z editoru ale platí dál.
      strom => strom.cesta === editor.pamet.panel || editor.pamet.plati(strom));
    this.registerEvent(this.app.vault.on('modify', f => nahledy.zmena(f)));
    this.registerEvent(this.app.vault.on('delete', f => nahledy.zmena(f, true)));
    this.registerEvent(this.app.vault.on('rename', f => nahledy.zmena(f, true)));
    const telefon = Platform.isPhone && dokument.defaultView ? this.textTelefonu(editor, texty, nahledy) : null;
    this.mapa = vytvorMapu(this.contentEl, this.data, {
      ...this.volbyMapy(), stavPohledu: this.stavKObnoveni, textyNoteMap: texty,
      // Chybu čtení už ohlásil editor podle cesty, včetně souběžného kliku a růstu.
      upozorni: zprava => { if (zprava !== texty.cteni) new Notice(zprava, 5000); },
      pozadujStrom: (cesta, duvod, signal) => editor.nacti(cesta, duvod, signal),
      stromyVPameti: () => editor.pamet.stromy(),
      platiStrom: strom => editor.pamet.plati(strom),
      pripniStromy: cesty => { editor.pamet.pripni(cesty); nahledy.pripni(cesty); },
      nahled: (strom, uzel, prekresli) => nahledy.mapa(strom, uzel, prekresli),
      ...(telefon?.volby ?? {
        // Karta kryje jen část šířky. Její obdélník čte výběr, nikoli první záběr.
        kartaVyberuNoteMap: () => {
          const koren = this.contentEl.querySelector('.mozek-koren');
          if (!koren || koren.classList.contains('pohled-3d')) return null;
          const karta = koren.querySelector<HTMLElement>('.panel');
          if (!karta || karta.hidden) return null;
          const r = karta.getBoundingClientRect(), p = koren.getBoundingClientRect();
          if (!r.width || !r.height) return null;
          return [r.left - p.left - 8, r.top - p.top - 8, r.right - p.left + 8, r.bottom - p.top + 8];
        },
        nacitaPoznamku: cesta => editor.nacita(cesta),
        otevrenaPoznamka: strom => { nahledy.prestav(strom); editor.panel(strom); },
        vybranUzelPoznamky: (uzel, zdroj) => editor.ukaz(uzel, zdroj),
      }),
    });
    telefon?.pripoj();
    // Obě plátna zachytí ukazatel při pointerdown. Sledujeme i sevření dvěma prsty
    // a podržení před začátkem pohybu, kdy ještě není nastavená třída tahnu.
    this.registerDomEvent(this.contentEl, 'pointerdown', e => {
      // Tlačítka panelu mohou při změně vazeb zmizet i bez lostpointercapture.
      const cil = e.target as Element;
      if (cil.tagName === 'CANVAS' && cil.hasPointerCapture(e.pointerId)) this.zachyceneUkazatele.add(e.pointerId);
    });
    this.registerDomEvent(this.contentEl, 'lostpointercapture', e => this.zachyceneUkazatele.delete(e.pointerId));
    // Uvolní-li jádro zachycení samo (skrytí listu, 3D → 2D) a ukazatel se nepohnul, lostpointercapture nepřijde.
    for (const typ of ['pointerup', 'pointercancel'] as const) {
      this.registerDomEvent(this.contentEl.ownerDocument, typ, e => this.zachyceneUkazatele.delete(e.pointerId));
    }
    this.odpojKostru = this.plugin.kostraPoznamek?.pripoj(zmeny => {
      for (const [cesta, vysledek] of zmeny) this.zmenyKostry.set(cesta, vysledek);
      if (this.odkladKostry === undefined) this.promitniKostru();
    });
    this.plugin.kostraPoznamek?.dopln(this.data);
    this.stavKObnoveni = null;   // předaný jádru: čekající stav odtud drží jádro (stavPohledu)
    this.prostor.zmer();   // stav při otevření: pozorovatel contentEl hlásí až změnu
    // záznam geometrie pro Export diagnostiky : v paměti pluginu, při události nic nezapisuje
    this.odpojGeometrii = this.plugin.zaznamGeometrie?.pripoj(this.contentEl, (cil, typ, fn) => {
      this.registerDomEvent(cil as HTMLElement, typ as keyof HTMLElementEventMap, fn);
    }) ?? null;
    // drill bod 4: snímek vaultu při otevření + Obnovit; živá aktualizace stromu je F7
    this.addAction('refresh-cw', t('obnovit'), () => { this.obnov(); });
    this.registerEvent(this.app.metadataCache.on('resolved', () => this.prestavVazby()));
    this.registerEvent(this.app.metadataCache.on('changed', (soubor, data) => {
      editor.zmenen(soubor, data);
      this.zrusCekajiciZmenu();
      const okno = this.contentEl.ownerDocument.defaultView;
      if (okno) this.cekajiciZmena = { okno, id: okno.setTimeout(() => { this.cekajiciZmena = null; this.prestavVazby(); }, 300) };
    }));
    // skrytý list (jiná záložka, sbalený panel): nulovou plochu vidí jádro přes ResizeObserver, hostitel k tomu hlásí viditelnost listu
    this.registerEvent(this.app.workspace.on('layout-change', () => { editor.kontrola(); this.hlasViditelnost(); }));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.hlasViditelnost()));
  }

  async onClose(): Promise<void> {
    this.nahledy?.uvolni();
    this.nahledy = undefined;
    this.odpojText?.();
    this.odpojText = undefined;
    this.editor?.zrus();
    this.editor = undefined;
    this.zEditoru.clear();
    this.zachyceneUkazatele.clear();
    this.odpojKostru?.();
    this.odpojKostru = undefined;
    this.zrusOdkladKostry();
    this.zrusCekajiciZmenu();
    this.stavPoZavreni = this.mapa?.stavPohledu() ?? this.stavPoZavreni;
    this.odpojGeometrii?.();
    this.odpojGeometrii = null;
    this.prostor?.odpoj();
    this.prostor = null;
    this.mapa?.destroy();
    this.mapa = null;
    this.data = null;
  }

  /**
   * Pohled a výběr do ViewState listu. Historii navigace listu (Zpět) i rozložení plochy nese ViewState.state, tedy getState;
   * setState dostává ViewStateResult, jehož `history` obsidian.d.ts popisuje jako záznam do historie navigace. Ephemeral state
   * do ViewState nepatří (jen samostatný argument setViewState a OpenViewState.eState), proto ne getEphemeralState.
   * Klíče nejsou volby mozek.*: jen pozice a cesta vybraného uzlu. Před onOpen vrací platný stav čekající ze setState (snímek
   * historie mezi setState a onOpen ho nesmí vyprázdnit, .
   */
  getState(): Record<string, unknown> {
    const stav = this.mapa?.stavPohledu() ?? platnyStavPohledu(this.stavKObnoveni) ?? this.stavPoZavreni;
    return { ...super.getState(), ...stav };
  }

  /** Návrat přes Zpět: nová instance pohledu dostane uložený stav; cesta, která v datech není, nechá úvodní pohled. */
  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    await super.setState(state, result);
    if (this.mapa) { this.stavKObnoveni = null; this.mapa.obnovPohled(state); }
    else this.stavKObnoveni = state;
  }

  private textTelefonu(editor: EditorPoznamky, texty: ReturnType<typeof textyNoteMap>, nahledy: Nahledy) {
    const dokument = this.contentEl.ownerDocument;
    const panel = vytvorPanelTextu(dokument, { ...texty, jenNadpisy: '' }, (r, z) => this.mapa?.vyberRadek(r, z), true,
      (r, rozbor) => nahledy.text(r, rozbor));
    const obal = vytvorPrvek(dokument, 'div'), upravit = vytvorPrvek(dokument, 'button');
    obal.className = 'obal-telefon';
    obal.hidden = true;
    upravit.className = 'tlacitko obal-upravit';
    upravit.type = 'button';
    upravit.textContent = texty.upravit;
    obal.append(upravit, panel.prvek);
    let radek = 0;
    const otevri = () => {
      const cesta = editor.cestaTelefonu;
      if (!cesta || upravit.disabled) return;
      void otevriPoznamku(this.app, cesta, this.leaf, radek).catch(() => new Notice(texty.otevreni));
    };
    upravit.addEventListener('click', otevri);

    // Karta mění výšku i bez změny rozměru listu (výběr větve, sbalení).
    let koren: HTMLElement | null = null, karta: HTMLElement | null = null;
    const zobrazObal = (zobrazit: boolean) => {
      obal.hidden = !zobrazit;
      koren?.classList.toggle('s-obalem-telefonu', zobrazit);
    };
    const ramKarty = () => karta && !karta.hidden ? karta.getBoundingClientRect() : null;
    // Překryv hostitele se mění i bez resize karty. Přičte ho přímo CSS.
    const odsad = () => obal.style.setProperty('--obal-vyska-karty', (ramKarty()?.height ?? 0) + 'px');
    const Observer = dokument.defaultView?.ResizeObserver;
    const pozorovatel = Observer && new Observer(odsad);
    this.odpojText = () => {
      pozorovatel?.disconnect();
      upravit.removeEventListener('click', otevri);
      panel.zrus();
      obal.remove();
    };
    const volby: VolbyMapy = {
      castTelefonu: cast => {
        if (cast) panel.prvek.dataset.castTelefonu = cast;
        else delete panel.prvek.dataset.castTelefonu;
        odsad();
      },
      nacitaPoznamku: cesta => {
        editor.nacita(cesta);
        radek = 0;
        upravit.disabled = true;
        panel.nacita(cesta);
        zobrazObal(true);
        odsad();
      },
      otevrenaPoznamka: strom => {
        nahledy.otevri(strom);
        editor.panel(strom);
        radek = 0;
        const obsah = strom && editor.pamet.obsahPanelu(strom);
        if (!strom || !obsah) {
          upravit.disabled = true;
          panel.skryj();
          zobrazObal(false);
          return;
        }
        upravit.disabled = false;
        zobrazObal(true);
        panel.ukaz(strom, obsah);
        odsad();
      },
      vybranUzelPoznamky: (uzel, zdroj) => {
        radek = uzel?.radekOd ?? 0;
        odsad();
        panel.vyber(uzel, zdroj !== 'text');
      },
      zakrytoNoteMap: () => {
        if (!koren || obal.hidden) return null;
        const plocha = koren.getBoundingClientRect(), cast = panel.prvek.dataset.castTelefonu;
        const horni = cast === 'text' || cast === 'map' ? koren.querySelector('.notemap-casti') : obal;
        const ram = horni?.getBoundingClientRect();
        const spodni = ramKarty();
        const styl = dokument.defaultView?.getComputedStyle?.(koren);
        const okraj = (nazev: string) => parseFloat(styl?.getPropertyValue(nazev) ?? '') || 0;
        const dole = Math.max(okraj(PROMENNA_PREKRYVU), okraj(PROMENNA_ODSAZENI),
          spodni?.height ? plocha.bottom - spodni.top + 8 : 0);
        if (!cast && ram && ram.width < plocha.width / 2) {
          let nahore = ram.top - plocha.top;
          for (const trida of ['.lista', '.hledani', '.vysledky']) {
            const prvek = koren.querySelector(trida);
            if (!prvek || dokument.defaultView?.getComputedStyle?.(prvek).visibility === 'hidden') continue;
            const oblast = prvek.getBoundingClientRect();
            if (oblast.height) nahore = Math.max(nahore, oblast.bottom - plocha.top + 8);
          }
          return { vlevo: ram.right - plocha.left + 8, nahore, dole };
        }
        return { nahore: ram ? ram.bottom - plocha.top + 8 : 0, dole };
      },
    };
    return { volby, pripoj: () => {
      koren = this.contentEl.querySelector('.mozek-koren');
      if (!koren) return;
      koren.classList.add('mozek-telefon');
      koren.append(obal);
      karta = koren.querySelector('.panel');
      pozorovatel?.observe(koren);
      if (karta) pozorovatel?.observe(karta);
      odsad();
    } };
  }

  private zrusCekajiciZmenu(): void {
    if (this.cekajiciZmena !== null) this.cekajiciZmena.okno.clearTimeout(this.cekajiciZmena.id);
    this.cekajiciZmena = null;
  }

  private zrusOdkladKostry(): void {
    globalThis.clearTimeout(this.odkladKostry);
    this.odkladKostry = undefined;
    this.zmenyKostry.clear();
  }

  private probihaInterakce(stav: InstanceMapy['ladeni']): boolean {
    const kamera = stav.pohled3d as { leti?: boolean } | null;
    const panel = stav.poznamka as { otevrena?: boolean } | undefined;
    return !!(this.zachyceneUkazatele.size || stav.leti || kamera?.leti || stav.zoomCeka
      || this.contentEl.querySelector('.vysledky:not([hidden]), .mozek-panel-menu:not([hidden])')
      || stav.historie || panel?.otevrena);
  }

  private promitniKostru(): void {
    this.odkladKostry = undefined;
    if (!this.mapa || !this.data?.kostra) return;
    // nastavData přeruší let a historii, zavře panel, nabídku i výsledky hledání.
    // Odstup měříme od skutečného překreslení, včetně konce krátkých běhů.
    const zbyva = this.posledniKostra + ODSTUP_KOSTRY_MS - performance.now();
    if (zbyva > 0 || this.editor?.pamet.panel || this.probihaInterakce(this.mapa.ladeni)) {
      this.odkladKostry = globalThis.setTimeout(() => this.promitniKostru(), zbyva > 0 ? Math.ceil(zbyva) : 200);
      return;
    }
    const { nodes, kostra } = this.data;
    const nova = kostra.map((k1, i) => {
      const cesta = nodes[i][4], zmena = this.zmenyKostry.get(cesta);
      const editor = this.zEditoru.get(cesta);
      if (editor && zmena && editor.mtime === zmena.mtime && editor.size === zmena.size) return k1;
      if (!zmena || zmena.k1 === k1) return k1;
      const stat = this.app.vault.getFileByPath(cesta)?.stat;
      return stat && stat.mtime === zmena.mtime && stat.size === zmena.size ? zmena.k1 : k1;
    });
    this.zmenyKostry.clear();
    if (nova.every((k1, i) => k1 === kostra[i])) return;
    this.data = { ...this.data, kostra: nova };
    this.mapa.nastavData(this.data);
    this.posledniKostra = performance.now();
  }

  /** Po onClose je mapa null, takže pozdní událost resolved nic nekreslí. */
  prestavVazby(): void {
    this.zrusCekajiciZmenu();
    if (!this.mapa || !this.data) return;
    const nova = this.plugin.postavData();
    const vazby = vazbyKeStejnemuStromu(this.data, nova);
    if (!vazby) return;
    const stareIndexy = new Map(this.data.nodes.map((uzel, index) => [uzel[4], index]));
    const tags = nova.tags?.map(tag => ({ ...tag, notes: tag.notes.map(index => stareIndexy.get(nova.nodes[index][4])).filter((index): index is number => index !== undefined) })).filter(tag => tag.notes.length);
    this.plugin.kostraPoznamek?.dopln(nova);
    const zmenaTagu = JSON.stringify(tags ?? []) !== JSON.stringify(this.data.tags ?? []);
    if (zmenaTagu) this.mapa.nastavTagy(tags ?? []);
    if (!zmenaTagu && JSON.stringify(vazby) === JSON.stringify(this.data.links)) return;
    this.data = { ...this.data, links: vazby, tags };
    this.mapa.nastavVazby(vazby);
  }

  /**
   * Obnovit: data znovu z vaultu (vyloučené složky z nastavení) do stávající instance přes nastavData, žádná nová mapa;
   * volby a pohled drží instance. Sbalené cesty se předají znovu: uložená cesta, která při otevření ve vaultu nebyla (vault se ještě
   * indexoval), se po doplnění souborů sbalí. Neplatná data nechají mapu nad starými daty a ohlásí se. Vrací, zda proběhlo.
   */
  obnov(): boolean {
    this.zrusCekajiciZmenu();
    if (!this.mapa) return false;
    const nova = this.plugin.postavData();
    try {
      this.mapa.nastavData(nova);
    } catch (chyba) {
      new Notice(`${t('obnovitSelhalo')}: ${String(chyba)}`);
      return false;
    }
    this.zrusOdkladKostry();
    this.editor?.pamet.nastavIndexy(nova.nodes);
    this.zEditoru.clear();
    this.data = nova;
    this.plugin.kostraPoznamek?.dopln(nova);
    this.editor?.obnov();
    this.mapa.nastavVolby({ [KLIC_SBALENE]: this.plugin.hodnotyMapy()[KLIC_SBALENE] });
    return true;
  }

  /** Změna v záložce nastavení: volby do stávající instance (nastavVolby hostiteli nic nehlásí, uloz se nevolá). */
  nastavVolbyMapy(hodnoty: Readonly<Record<string, string | null>>): void {
    this.mapa?.nastavVolby(hodnoty);
  }

  /** isShown: list připojený a bez display: none nad sebou. Při skrytí jádro zruší čekající snímek, časovač podržení a gesto. */
  hlasViditelnost(): void {
    this.mapa?.nastavViditelnost(this.containerEl.isShown());
  }

  /** Cesta je ve snímku dat, který mapa naposledy dostala (vznik, Obnovit), ne nutně ve vaultu teď. */
  private znaCestu(cesta: string): boolean {
    return this.data?.nodes.some((uzel) => uzel[4] === cesta) ?? false;
  }

  /** Volby jádra z nastavení pluginu (klíče mozek.*) a posluchače přes registerDomEvent, aby je uvolnil i unload pohledu, nejen destroy. */
  private volbyMapy(): VolbyMapy {
    return {
      hodnoty: this.plugin.hodnotyMapy(),
      vzhledObsidian: true,
      nactiVznik: () => {
        const nova = this.plugin.postavData();
        const podleCesty = new Map(nova.nodes.map((uzel, i) => [uzel[4], nova.vznik?.[i] ?? null]));
        return nova.vznik && this.data?.nodes.map(uzel => podleCesty.get(uzel[4]) ?? null);
      },
      obnov: () => { this.obnov(); },
      otevri: (cesta) => {
        void otevriPoznamku(this.app, cesta, this.leaf).catch((chyba: unknown) => new Notice(`${t('otevreniSelhalo')}: ${String(chyba)}`));
      },
      uloz: (klic, hodnota) => { this.plugin.zmenaZMapy(klic, hodnota, (cesta) => this.znaCestu(cesta)); },
      zapomen: (klic) => { this.plugin.zmenaZMapy(klic, null); },
      jeTelefon: () => Platform.isPhone,
      registruj: (cil, typ, posluchac, dalsi) => { this.registerDomEvent(cil as HTMLElement, typ as keyof HTMLElementEventMap, posluchac, dalsi); },
      texty: textyMapy(),
      textyHistorie: textyHistorie(),
    };
  }
}
