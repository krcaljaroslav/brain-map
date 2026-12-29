import { editorInfoField, MarkdownView, Notice, Platform, type App, type Editor, TFile, type WorkspaceLeaf, type WorkspaceParent } from 'obsidian';
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { ChangeDesc, Text } from '@codemirror/state';
import type { StromPoznamky, UzelPoznamky } from './jadro/poznamka/strom.ts';
import { usekVetve } from './jadro/poznamka/usek.ts';
import type { InstanceMapy } from './jadro/mapa.ts';
import type { textyNoteMap } from './i18n.ts';
import { PametStromu } from './pamet-stromu.ts';

const pary = new WeakMap<Editor, EditorPoznamky>();
const pohledy = new WeakMap<Editor, EditorView>();
const radekVetve = Decoration.line({ class: 'brain-map-section' });
const zacatekVetve = Decoration.line({ class: 'brain-map-section brain-map-heading' });

// EditorView získáme při vzniku veřejného rozšíření, i když ještě není spárovaný.
export const rozsireniEditoru = [
  ViewPlugin.define(view => {
    const editor = view.state.field(editorInfoField, false)?.editor;
    if (editor) pohledy.set(editor, view);
    return { destroy() { if (editor && pohledy.get(editor) === view) pohledy.delete(editor); } };
  }),
  EditorView.updateListener.of(update => {
    if (!update.selectionSet && !update.docChanged) return;
    const editor = update.state.field(editorInfoField, false)?.editor;
    const par = editor && pary.get(editor);
    if (!par) return;
    if (update.view) pohledy.set(editor, update.view);
    const pos = update.state.selection.main.head;
    const line = update.state.doc.lineAt(pos);
    par.zmena(update.docChanged, line.number - 1, pos - line.from, update);
  }),
  EditorView.decorations.of(view => {
    const editor = view.state.field(editorInfoField, false)?.editor;
    const usek = editor && pary.get(editor)?.usek;
    if (!usek) return Decoration.none;
    const doc = view.state.doc, rozsahy = [];
    // U dlouhých sekcí ozdobíme pouze vykreslené řádky.
    for (let i = Math.max(usek[0] + 1, doc.lineAt(view.viewport.from).number);
      i <= Math.min(usek[1] + 1, doc.lineAt(view.viewport.to).number); i++) {
      rozsahy.push((i === usek[0] + 1 ? zacatekVetve : radekVetve).range(doc.line(i).from));
    }
    return Decoration.set(rozsahy);
  }),
  EditorView.baseTheme({
    '.cm-line.brain-map-section': { boxShadow: 'inset 3px 0 var(--interactive-accent)', backgroundColor: 'var(--text-selection)' },
    '.cm-line.brain-map-heading': { fontWeight: 'bold' },
  }),
];

interface Par {
  list: WorkspaceLeaf;
  vratSirku?: (app: App) => void;
  view: MarkdownView;
  soubor: TFile;
  editor: Editor;
  snimek?: { strom: StromPoznamky; k1: number; text: string };
  prodleva?: number;
  cesta: string; // klíč snímku mapy zůstává stejný i po přejmenování
}

// Jediný nepovinný doplněk k veřejnému API. Obsidian rozděluje váhu, ne počet pixelů.
interface RozmerSkupiny {
  dimension?: number | null;
  setDimension?(vaha: number | null): void;
}

function rozmer(rodic: WorkspaceParent) {
  try {
    const skupina = rodic as RozmerSkupiny;
    if (typeof skupina?.setDimension !== 'function') return;
    const vaha = skupina.dimension ?? null;
    if (vaha !== null && (!Number.isFinite(vaha) || vaha <= 0 || vaha >= 100)) return;
    return { skupina: rodic, vaha, nastav: skupina.setDimension.bind(skupina) };
  } catch { return; }
}

type Rozmer = NonNullable<ReturnType<typeof rozmer>>;

function sousedi(app: App, mapa: WorkspaceParent, editor: WorkspaceParent) {
  const skupiny = new Set<WorkspaceParent>();
  app.workspace.iterateAllLeaves(list => {
    // Soused může být celý sloupec s několika listy nad sebou.
    let g: WorkspaceParent = list.parent;
    while (g && g.parent !== mapa.parent) g = g.parent;
    if (g && g !== mapa && g !== editor) skupiny.add(g);
  });
  const vedle: Rozmer[] = [];
  for (const g of skupiny) {
    const r = rozmer(g);
    if (!r) return;
    vedle.push(r);
  }
  return vedle;
}

function nastavVahy(zmeny: [Rozmer, number][]) {
  const dotcene: Rozmer[] = [];
  try {
    for (const [r, cil] of zmeny) {
      if (r.vaha === cil) continue;
      dotcene.push(r);
      r.nastav(cil);
    }
    return true;
  } catch {
    // Metoda může vyhodit výjimku až po zápisu.
    for (const r of dotcene.reverse()) {
      try { r.nastav(r.vaha); } catch { /* nekompatibilní verze */ }
    }
    return false;
  }
}

function rozdelSirku(app: App, mapa: WorkspaceLeaf, editor: WorkspaceLeaf, sirka: number) {
  const m = rozmer(mapa.parent), e = rozmer(editor.parent);
  if (!m || !e || m.skupina === e.skupina || !(sirka > 0)) return;
  const radek = m.skupina.parent;
  if (!radek || radek !== e.skupina.parent) return;
  const vedle = sousedi(app, m.skupina, e.skupina);
  if (!vedle) return;
  // Split půlí váhu mapy. Bez vah měl každý panel před dělením stejný díl.
  const celek = m.vaha && e.vaha ? m.vaha + e.vaha : 100 / (vedle.length + 1);
  const podil = Math.min(0.5, Math.max(0.25, 280 / sirka));
  const zmeny: [Rozmer, number][] = [[e, celek * podil], [m, celek * (1 - podil)]];
  for (const r of vedle) if (r.vaha === null) zmeny.push([r, celek]);
  if (!nastavVahy(zmeny)) return;
  return (app: App) => {
    if (mapa.parent !== m.skupina) return;
    if (m.skupina.parent !== radek) return;
    // Po detach už list nemusí znát rodiče. Další záložka i změna souboru příčku zachovají.
    let zustala = false;
    app.workspace.iterateAllLeaves(list => {
      if (list.parent === e.skupina) zustala = true;
    });
    if (zustala) return;
    const a = rozmer(m.skupina), b = rozmer(e.skupina);
    const ostatni = sousedi(app, m.skupina, e.skupina);
    if (!a?.vaha || !b?.vaha || !ostatni?.length || ostatni.some(r => !r.vaha)) return;
    // Z mapy zbývá 100 - e, po křížku hostitel už přepočetl zbytek na 100.
    const zbytek = a.vaha + ostatni.reduce((s, r) => s + r.vaha!, 0);
    const pomer = (100 - b.vaha) / zbytek;
    nastavVahy([[a, a.vaha * pomer + b.vaha],
      ...ostatni.map((r): [Rozmer, number] => [r, r.vaha! * pomer])]);
  };
}

export class EditorPoznamky {
  readonly pamet: PametStromu;
  usek: [number, number] | null = null;
  private par?: Par;
  private souborTelefonu: TFile | null = null;
  private strom?: StromPoznamky;
  private vyber: UzelPoznamky | null = null;
  private odklad?: ReturnType<typeof globalThis.setTimeout>;
  private poZapisu?: { radek: number; znak: number; druh?: UzelPoznamky['druh'] };
  private zmeny?: { pred: Text; po: Text; popis: ChangeDesc };
  private presouvam = false;
  private zruseno = false;
  private poradi = 0;
  private fronta = Promise.resolve();
  private readonly ohlasene = new Set<string>();
  private readonly smazanePanely = new Set<string>();

  constructor(private readonly app: App, private readonly listMapy: WorkspaceLeaf,
    private readonly texty: ReturnType<typeof textyNoteMap>,
    private readonly mapa: () => InstanceMapy | null,
    private readonly kostra: (strom: StromPoznamky, soubor: TFile, k1: number) => void) {
    this.pamet = new PametStromu(app.vault, texty.cteni, Platform.isPhone);
  }

  private souhlasi(p: Par) {
    return p.list.view === p.view && p.view.file === p.soubor && this.app.workspace.getLeavesOfType('markdown').includes(p.list);
  }

  kontrola() {
    if (this.par && !this.souhlasi(this.par)) {
      const { vratSirku } = this.par;
      this.ztratList();
      vratSirku?.(this.app);
    }
  }

  // Mapa drží původní klíč snímku, Upravit potřebuje aktuální cestu.
  get cestaTelefonu() { return this.souborTelefonu?.path; }

  zmenen(soubor: TFile, data: string) {
    if (this.zruseno || !soubor || (this.par?.soubor === soubor && this.souhlasi(this.par))) return;
    this.pamet.zneplatni(soubor);
    const cesta = this.pamet.panel;
    if (!cesta || (Platform.isPhone ? this.souborTelefonu !== soubor : this.app.vault.getFileByPath(cesta) !== soubor)) return;
    // Událost už nese celý text. Další cachedRead by mohl vrátit starší verzi.
    if (this.app.vault.getFileByPath(soubor.path) !== soubor) return;
    try {
      const zdroj = { cesta, soubor };
      this.promitni(zdroj, this.snimek(zdroj, data, false));
    } catch { this.chybaCteni(cesta); }
  }

  smazano(soubor: unknown) {
    if (this.par ? this.par.soubor === soubor
      : Platform.isPhone && soubor instanceof TFile && soubor === this.souborTelefonu) {
      if (this.pamet.panel) this.smazanePanely.add(this.pamet.panel);
      if (!this.par && this.pamet.panel) this.pamet.zapomen(this.pamet.panel);
      new Notice(this.texty.zmizela);
      this.ztratList();
    }
  }

  private ztratList() {
    this.odpoj();
    this.mapa()?.zavriPoznamku();
  }

  obnov() {
    this.ohlasene.clear();
    this.smazanePanely.clear();
    // Samostatná Note map může přežít nastavData s kostrou ze souboru.
    const p = this.par;
    if (p?.snimek && this.strom === p.snimek.strom && this.souhlasi(p)) this.promitni(p, p.snimek);
  }

  private chybaCteni(cesta: string) {
    if (this.ohlasene.has(cesta)) return;
    this.ohlasene.add(cesta);
    new Notice(this.app.vault.getFileByPath(cesta) ? this.texty.cteni : this.texty.staryStrom);
  }

  async nacti(cesta: string, duvod: 'klik' | 'rust', signal: AbortSignal) {
    try {
      if (signal.aborted || this.zruseno) throw new DOMException('', 'AbortError');
      const p = this.par;
      if (p?.cesta === cesta && this.souhlasi(p)) {
        return this.pamet.zTextu(cesta, p.soubor, p.view.editor.getValue(), true);
      }
      return await this.pamet.zeSouboru(cesta, signal);
    } catch (e) {
      if (signal.aborted || this.zruseno) throw e;
      // Po smazání může první hlášku spotřebovat růst na pozadí.
      if (duvod === 'klik' && this.smazanePanely.has(cesta) && !this.app.vault.getFileByPath(cesta)) this.ohlasene.delete(cesta);
      this.chybaCteni(cesta);
      throw new Error(this.texty.cteni);
    }
  }

  nacita(cesta: string) {
    if (Platform.isPhone) this.souborTelefonu = this.app.vault.getFileByPath(cesta);
    this.pamet.panel = cesta;
    this.poradi++;
  }

  panel(strom: StromPoznamky | null) {
    if (this.zruseno) return;
    this.pamet.panel = strom?.cesta ?? null;
    // Pohled připojuje Text na telefonu bez dělení listu.
    this.souborTelefonu = Platform.isPhone && strom ? this.pamet.souborStromu(strom) : null;
    if (Platform.isPhone) return;
    if (strom && strom === this.strom) return;
    this.poZapisu = undefined;
    if (this.odklad !== undefined) this.poPsani();
    this.strom = strom ?? undefined;
    this.vyber = null;
    const poradi = ++this.poradi;
    // openFile nelze odvolat. V jednom listu nikdy neběží dvě otevření současně.
    this.fronta = this.fronta.then(async () => {
      if (poradi !== this.poradi) return;
      if (strom) await this.otevri(strom, poradi);
      else await this.zavri(poradi);
    }).catch(() => {
      if (poradi !== this.poradi) return;
      new Notice(strom ? this.texty.otevreni : this.texty.ulozeni);
      if (strom) this.ztratList();
    });
  }

  private async otevri(strom: StromPoznamky, poradi: number) {
    const cesta = strom.cesta, f = this.app.vault.getFileByPath(cesta);
    if (!f) throw new Error(this.texty.zmizela);
    const pred = this.par;
    this.odpoj();
    const znovu = pred && this.volny(pred) && (pred.soubor === f || await this.uloz(pred));
    if (poradi !== this.poradi) {
      if (znovu && !this.zruseno) this.par = pred;
      return;
    }
    const sirka = this.listMapy.view?.containerEl?.clientWidth;
    const list = znovu ? pred.list : this.app.workspace.createLeafBySplit(this.listMapy, 'vertical', true);
    const vratSirku = znovu ? pred.vratSirku : rozdelSirku(this.app, this.listMapy, list, sirka);
    await list.openFile(f, { active: false, state: { mode: 'source', source: true } });
    if (list.isDeferred) await list.loadIfDeferred();
    if (this.zruseno) return;
    const view = list.view;
    if (!(view instanceof MarkdownView) || view.file !== f || this.app.vault.getFileByPath(f.path) !== f) throw new Error(this.texty.otevreni);
    const p = { list, vratSirku, view, editor: view.editor, soubor: f, cesta };
    if (!this.souhlasi(p)) throw new Error(this.texty.otevreni);
    this.par = p;
    if (poradi !== this.poradi) return;
    pary.set(view.editor, this);
    this.prestav();
    if (this.vyber) this.ukaz(this.strom?.uzly[this.vyber.id] ?? null);
  }

  private volny(p: Par) {
    return !this.zruseno && this.souhlasi(p) && !p.list.getViewState().pinned;
  }

  private async uloz(p: Par) {
    const text = p.editor.getValue();
    try { await p.view.save(); }
    catch { new Notice(this.texty.ulozeni); return false; }
    if (!this.volny(p)) return false;
    // Během čekání mohl uživatel připsat další text. Takový list nesmíme zavřít.
    if (p.editor.getValue() !== text) { new Notice(this.texty.zmenaPriUkladani); return false; }
    // Po Obnovit má jádro vlastní kopii kostry. Použijeme už rozebraný text.
    if (p.snimek?.text === text) this.promitni(p, p.snimek);
    return true;
  }

  private async zavri(poradi: number) {
    const p = this.par;
    this.odpoj();
    if (!p || !this.volny(p) || !await this.uloz(p)) return;
    if (poradi === this.poradi) {
      p.list.detach();
      p.vratSirku?.(this.app);
    }
    else this.par = p;
  }

  private odpoj() {
    globalThis.clearTimeout(this.odklad);
    this.odklad = undefined;
    const p = this.par;
    this.par = undefined;
    this.poZapisu = undefined;
    this.zmeny = undefined;
    if (!p) return;
    this.pamet.zapomen(p.cesta);
    pary.delete(p.editor);
    this.usek = null;
    pohledy.get(p.editor)?.dispatch({});
  }

  zrus() {
    this.souborTelefonu = null;
    this.zruseno = true;
    this.poradi++;
    this.odpoj();
  }

  zmena(text: boolean, radek: number, znak: number, update?: ViewUpdate) {
    if (this.presouvam || !this.par || this.strom?.cesta !== this.par.cesta || this.par.view.file !== this.par.soubor) return;
    if (text) {
      const z = this.zmeny;
      if (update?.changes && this.odklad === undefined) {
        this.zmeny = { pred: update.startState.doc, po: update.state.doc, popis: update.changes.desc };
      } else if (update?.changes && z && z.po === update.startState.doc) {
        this.zmeny = { pred: z.pred, po: update.state.doc, popis: z.popis.composeDesc(update.changes) };
      } else this.zmeny = undefined; // neúplná řada změn nezačíná u původního stromu
      this.poZapisu = { radek, znak };
      this.pamet.zapomen(this.par.cesta);
      globalThis.clearTimeout(this.odklad);
      this.odklad = globalThis.setTimeout(() => this.poPsani(), this.par.prodleva ?? 160);
    } else if (this.odklad !== undefined) this.poZapisu = { radek, znak };
    else this.mapa()?.vyberRadek(radek, znak);
  }

  private poPsani() {
    try { this.prestav(); }
    catch {
      this.vyber = null;
      if (this.par) this.chybaCteni(this.par.cesta);
    }
  }

  private snimek(p: Pick<Par, 'cesta' | 'soubor'>, text: string, editor: boolean) {
    const strom = this.pamet.zTextu(p.cesta, p.soubor, text, editor);
    const k1 = strom.uzly.reduce((n, u) => Math.max(n, u.vetev + 1), 0);
    return { strom, k1, text };
  }

  private promitni(p: Pick<Par, 'cesta' | 'soubor'>, { strom, k1 }: NonNullable<Par['snimek']>) {
    this.kostra(strom, p.soubor, k1);
    this.mapa()?.nastavStromPoznamky(strom, k1);
  }

  private prestav() {
    globalThis.clearTimeout(this.odklad);
    this.odklad = undefined;
    this.zmeny = undefined;
    const p = this.par;
    if (!p || !this.souhlasi(p)) return;
    const zacatek = performance.now();
    const text = p.view.editor.getValue();
    p.snimek = this.snimek(p, text, true);
    const { strom } = p.snimek;
    const predPsanim = this.vyber;
    this.strom = strom;
    this.promitni(p, p.snimek);
    const cekajici = this.poZapisu;
    this.poZapisu = undefined;
    if (cekajici) {
      const { radek, znak, druh } = cekajici;
      // Po kliku nesmí obyčejný text ani jmenovec vybraný při výměně stromu zastoupit zaniklou větev.
      if (!druh) this.mapa()?.vyberRadek(radek, znak, predPsanim);
      else {
        const cil = strom.uzly.find(u => u.druh === druh && u.radekOd === radek &&
          (u.znakOd === undefined || (u.znakOd <= znak && (u.radekDo > radek || znak < u.znakDo!))));
        // Nedotčený uzel drží jádro samo, vyberRadek by místo odstavce vybral jeho první větu.
        if (cil && this.vyber !== cil) this.mapa()?.vyberRadek(radek, znak);
        this.vyber = cil ?? null;
      }
    }
    // Při otevření může být strom už v LRU. Velký soubor potřebuje rezervu i před prvním rozborem.
    const minimum = Math.max(text.length, p.soubor.stat.size) >= 1_000_000 ? 300 : 160;
    p.prodleva = Math.max(minimum, 3 * (performance.now() - zacatek));
  }

  private poZmenach(uzel: UzelPoznamky) {
    const z = this.zmeny;
    if (!z || uzel.radekOd < 0 || uzel.radekOd >= z.pred.lines) return;
    const { from, to } = z.pred.line(uzel.radekOd + 1);
    const od = from + (uzel.znakOd ?? 0);
    const konec = uzel.radekOd === uzel.radekDo && uzel.znakDo !== undefined ? from + uzel.znakDo : to;
    if (od < from || od >= konec || konec > to) return;
    // Vložení na začátek posouvá původní větev. Po smazání celého rozsahu by ale
    // na stejném místě mohl začínat následující uzel stejného druhu i jména.
    const pos = z.popis.mapPos(od, 1);
    if (z.popis.mapPos(konec, -1) <= pos) return;
    const radek = z.po.lineAt(pos);
    return { radek: radek.number - 1, znak: pos - radek.from, druh: uzel.druh };
  }

  ukaz(uzel: UzelPoznamky | null, zdroj?: 'text') {
    this.vyber = uzel;
    const p = this.par;
    if (!p || !this.strom || this.strom.cesta !== p.cesta || !this.souhlasi(p)) return;
    if (zdroj !== 'text' && this.odklad !== undefined) {
      const cil = uzel && this.zmeny ? this.poZmenach(uzel) : undefined;
      const zanikl = uzel && this.zmeny && !cil;
      // Jádro při výměně stromu vrátí nový uzel (nebo null) přes ukaz(..., 'text').
      this.poZapisu = cil;
      this.poPsani();
      if (zanikl) this.vyber = null;
      uzel = this.vyber;
    }
    const editor = p.view.editor;
    this.usek = uzel ? usekVetve(this.strom, uzel, this.strom.uzly[0].vlastniDo + 1) : null;
    // Vyvoláno i uvnitř updateListener. Další transakce smí až po jeho návratu.
    queueMicrotask(() => { if (this.par === p) pohledy.get(editor)?.dispatch({}); });
    if (zdroj === 'text' || !uzel) return;
    this.poZapisu = undefined;
    if (p.view.getMode() === 'source') {
      this.presouvam = true;
      try { editor.setCursor({ line: uzel.radekOd, ch: uzel.znakOd ?? 0 }); }
      finally { this.presouvam = false; }
    }
    p.view.currentMode.applyScroll(uzel.radekOd);
  }
}
