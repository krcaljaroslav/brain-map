import { platneBezDetailu, omezNasobek, ucinnePrahy, pocetSlotu, P_MAX } from './poznamka/rust.ts';
import { vytvorCacheAgregace, vytvorCachePrahu, nactiHustotu, pripravPary2d, type HustotaVazeb } from './zavislosti.ts';
import { konstantyHistorie, pripravHistorii, odhaleno, alfaRealne, posunHistorii, nactiRychlost, polohaRychlosti, rychlostZPolohy, nasobicRychlosti, zbyvaHistorie, diagnostikaVzniku, type CasovaOsa, type ObalHistorie } from './historie.ts';
import { barvaTagu, svetlaBarvaTagu, vytvorKresleniTagu, rozlozTagy2d, viditelnostTagu, shodaTagu, type BodTagu, type TagNaPlatne } from './tagy.ts';
import type { TagMapy } from '../adapter.ts';
import { vytvorPrvek } from '../dom-prvky.ts';
// Jádro mapy Mozek jako instance (WBS B1b): vytvorMapu(kontejner, data, volby) → { destroy, nastavData, nastavVolby, … }.
// Vzniklo z referenční kopie src/jadro/mozek-kopie.js : logika rozložení a kreslení je
// beze změny, mění se jen obal - veškerý stav žije v uzávěru instance (na úrovni modulu jsou jen typy a tato funkce), DOM jen
// v kontejneru (mapa-dom.ts), posluchače přes předanou registraci (plugin: registerDomEvent) v seznamu instance, ResizeObserver
// na kontejneru, destroy() uklidí posluchače, časovač podržení, rAF, observer i plátna. Volby mají tytéž klíče mozek.*, jaké web
// držel v localStorage (hodnoty při vzniku, nastavVolby za běhu, uloz zpět hostiteli). 3D pohled vzniká importovanou továrnou v téže instanci.
// Původní popis: radiální strom na plátně, složky po soustředných úrovních (každá hloubka dál od středu)
// s relaxací po obvodu, iluze hloubky (z-souřadnice a perspektiva), sémantický zoom, vazby z wikilinků.
// Data dává adaptér vaultu ve formátu data.json webu (jen cesty a vazby, žádný text poznámek).
import { setCssStyles } from '../css-styly.ts';
import type { DataMapy, Vazba, Uzel } from '../adapter.ts';
import { vytvorPohled3d, platnaKamera3d, bodVObdelniku, cilMimoKartu, type Kamera3d, type ObdelnikPlatna } from './mozek3d.ts';
import { postavDom } from './mapa-dom.ts';
import { vychoziTextyMapy, vychoziTextyHistorie, vychoziTextyNoteMap, type TextyHistorie, type TextyMapy, type TextyNoteMap } from './texty-mapy.ts';
import { bodyDendritu, rozsahDendritu, kresliDendrit, vytvorBufferDendritu, kresliNoteMapu, textPopisku, zasahNoteMap, prahyZoomu, viditelneUzlyNoteMap, type VysledekNoteMap } from './poznamka/kresleni2d.ts';
import { rozlozRust, rozlozNoteMap, type RozlozeniNoteMap } from './poznamka/rozlozeni.ts';
import { VLOZENI_WIKI, type StromPoznamky, type UzelPoznamky } from './poznamka/strom.ts';
import { nahradKod } from './poznamka/parser.ts';

/** Registrace posluchače DOM; plugin předá registerDomEvent, bez ní jádro volá addEventListener. destroy() posluchače odebere vždy. */
export type RegistracePosluchace = (cil: EventTarget, typ: string, posluchac: EventListener, volby?: AddEventListenerOptions) => void;

export type CastTelefonu = 'text' | 'map' | 'split';

/**
 * Volby a hostitel instance. `hodnoty` jsou volby při vzniku pod klíči webu: mozek.paleta ('0'-'2'), mozek.sbalene (JSON pole cest),
 * mozek.zavislosti ('0'/'25'/'50'/'75'/'100'), mozek.hloubka ('1'/'0', výchozí zapnuto), mozek.pohled ('2d'/'3d'), mozek.krouzeni ('1'/'0'),
 * mozek.ostatni ('1'/'0'). Změnu volby z UI jádro hlásí přes uloz(klic, hodnota); nastavVolby bere tytéž klíče zvenku (B2).
 */
export interface VolbyMapy {
	upozorni?(zprava: string): void;
	vyhonkyOd?: number;
	nactiVznik?(): DataMapy['vznik'];
	vzhledObsidian?: boolean;
	hodnoty?: Readonly<Record<string, string>>;
	/** Obnova dat hostitele; bez ní panel Nastavení tlačítko Obnovit nenabízí. */
	obnov?: () => void;
	/** Otevře poznámku podle původní cesty ve vaultu (dvojklik, podržení, tlačítko v panelu). */
	otevri?(cesta: string): void;
	uloz?(klic: string, hodnota: string): void;
	zapomen?(klic: string): void;
	jeTelefon?(): boolean;
	/** Hostitel ukáže svůj text v části Text nebo Split. Null vrací běžné rozložení hostitele. */
	castTelefonu?(cast: CastTelefonu | null): void;
	registruj?: RegistracePosluchace;
	/** Texty v mapě (B2i); chybějící klíč má výchozí anglický text (vychoziTextyMapy). */
	texty?: Partial<TextyMapy>;
	textyHistorie?: Partial<TextyHistorie>;
	/** Uložený pohled k obnovení místo úvodního (tvar StavPohledu, neověřený); neplatný nebo s výběrem mimo data = úvodní pohled. */
	stavPohledu?: unknown;
	/** Note map (B3): texty tlačítka a hlášek; chybějící klíč má výchozí anglický text (vychoziTextyNoteMap). */
	textyNoteMap?: Partial<TextyNoteMap>;
	/** Strom poznámky pro Note map (plugin z textu, web ze souboru obsahu). */
	nactiStrom?(cesta: string): Promise<StromPoznamky>;
	pozadujStrom?(cesta: string, duvod: 'rust' | 'klik', signal: AbortSignal): Promise<StromPoznamky>;
	/** Pohled do jediné LRU bez změny pořadí. Index patří do vstupních dat. */
	stromyVPameti?: () => Iterable<readonly [number, StromPoznamky]>;
	/** Před opětovným použitím rostoucího stromu mimo otevřený panel. */
	platiStrom?(strom: StromPoznamky): boolean;
	/** Lokální náhled hostitele pro 2D. Po dekódování vyžádá novou kresbu. */
	nahled?: (strom: StromPoznamky, uzel: UzelPoznamky, prekresli: () => void) => HTMLCanvasElement | undefined;
	textNadpisu?: (cesta: string, uzel: UzelPoznamky) => string;
	pripniStromy?: (cesty: string[]) => void;
	novaDataStromu?(data: DataMapy): boolean;
	/** Uzel Note map vybraný v mapě (klik), null = výběr zrušen; hostitel podle něj posune editor. */
	vybranUzelPoznamky?(uzel: UzelPoznamky | null, zdroj?: 'text'): void;
	/** Hostitel ukáže panel i během prvního požadavku na obsah. */
	nacitaPoznamku?(cesta: string): void;
	/** Note map otevřená nebo přestavěná (její strom), nebo zavřená (null); hostitel podle ní ukáže nebo skryje text poznámky. */
	otevrenaPoznamka?(strom: StromPoznamky | null): void;
	/**
	 * Okraje plátna v CSS px, které při otevřené Note map zakrývá hostitel (panel s textem poznámky). Volá se při otevření hned po
	 * otevrenaPoznamka; záběr Note map se počítá ze zbytku plochy. Bez volby nebo null = celá plocha.
	 */
	/** Příznak výběru z textu umožní hostiteli pro tento let upravit okraje záběru. */
	zakrytoNoteMap?(vyberZTextu?: boolean): { vlevo?: number; nahore?: number; vpravo?: number; dole?: number } | null;
	/** Obdélník zakrytý kartou v CSS px vzhledem k plátnu, včetně odstupu. */
	kartaVyberuNoteMap?(): ObdelnikPlatna | null;
}

/**
 * Pohled 2D a výběr pro historii navigace hostitele (Zpět v Obsidianu, P6): posun x, y a měřítko k jako vnitřní pohled jádra,
 * rozměr plátna a natažení rozložení, při kterých platil, a vybraný uzel jako cesta ve vaultu (index se s daty mění);
 * vybrany null = nic nevybráno.
 */
export interface StavPohledu { x: number; y: number; k: number; sirka: number; vyska: number; natazeni: number; vybrany: string | null; rezim?: '2d' | '3d'; kamera3d?: Kamera3d }

export interface MeridloMapy {
	otevreniNoteMapMs?: number;
	prvniSnimekMs: number | null;
	snimekVyberuMs: number | null;
	pametMB: number | null;
}

export interface InstanceMapy {
	/** Ladicí getter pro harnessy (pripraveno, cesty, promitni(i) → {xy, z, s}, hloubka, pocetUzlu, pohled, rozmery, vybrany, …). */
	readonly ladeni: Record<string, unknown>;
	readonly meridlo: MeridloMapy;
	destroy(): void;
	/** Nová data (Obnovit, změna vaultu): strom, rozložení a barvy se přestaví ve stejné instanci; volby, pohled a DOM zůstanou. */
	nastavData(data: DataMapy): void;
	/** Změna voleb zvenku pod klíči mozek.*; null klíč zapomene. Mapa se přestaví ve stejné instanci, hostiteli se nic nehlásí. */
	nastavVolby(zmeny: Readonly<Record<string, string | null>>): void;
	/** Událost resolved: jen vazby, strom a rozložení zůstanou. */
	nastavVazby(links: Vazba[]): void;
	nastavTagy(tags: TagMapy[]): void;
	zmenVelikost(): void;
	/** Viditelnost listu podle hostitele: false = pauza (zruší čekající snímek, podržení i gesto), true = obnovení. Nulovou plochu hlídá jádro samo. */
	nastavViditelnost(viditelny: boolean): void;
	/** Pohled a výběr pro hostitele (getState); null, dokud mapa neměla plochu a nic se neobnovuje. */
	stavPohledu(): StavPohledu | null;
	/** Obnoví uložený pohled (setState po Zpět); před prvním vykreslením čeká na plochu, neplatný stav nic nezmění. */
	obnovPohled(stav: unknown): void;
	/** Note map (B3): rozbalí poznámku (typ 1) na místě nad ztlumeným vaultem; false = nejde (jiný typ, 3D, historie, bez plochy). */
	otevriPoznamku(cesta: string, strom: StromPoznamky): boolean;
	/** Zavře Note map a vrátí pohled a výběr z doby otevření (souřadnice vaultu jako bez Note map). */
	zavriPoznamku(): void;
	/** Živá přestavba Note map. S K1 aktualizuje i výhonky a růst, včetně poslední změny při zavření panelu. */
	nastavStromPoznamky(strom: StromPoznamky, k1?: number): void;
	/** Vybere uzel podle zdrojového řádku a nepovinného sloupce (obojí od nuly).
	 * Nad 2D panelem i při zadání sloupce v samostatné Note map hlásí výběr z textu a podle potřeby posune pohled.
	 * Samostatná Note map bez sloupce zachovává tichý výběr řádku. */
	vyberRadek(radek: number, znak?: number, predPsanim?: UzelPoznamky | null): void;
}

interface Posluchac { cil: EventTarget; typ: string; fn: EventListener; volby?: AddEventListenerOptions }
interface Viditelny { id: number; x: number; y: number; r: number; alfa: number }
interface Obdelnik { x0: number; y0: number; x1: number; y1: number }
// kotva (B5, jen lety Note map): světový bod, jehož poloha na plátně se mění lineárně (bez skoku i při velkém rozsahu měřítka);
// maxLn: strop změny ln měřítka za snímek (pomalý snímek let prodlouží, neskočí); u = dosažený postup letu
interface Let2d { od: Pohled; cil: Pohled; start: number; trvani: number; poTe(this: void): void; kotva?: readonly [number, number]; maxLn?: number; u?: number }
interface UzelOchranyTagu { x: number; y: number; r: number; mezera: number; dosah: number }
type ProjekceTagu = ((wx: number, wy: number) => number[]) & { index?: IndexOchranyTagu };
interface IndexOchranyTagu {
 px: Float64Array; py: Float64Array; zet: Float32Array; hloubka: boolean; k: number; x: number; y: number; sirka: number; vyska: number; maxMezera: number; maxDosah: number;
 uzly: UzelOchranyTagu[]; usece: UzelOchranyTagu[][];
}
interface Pohled { x: number; y: number; k: number }

// stav od hostitele (historie listu, workspace.json) je nedůvěryhodný: bez kladných konečných čísel se nepoužije (jádro i getState
// pohledu před onOpen)
export function platnyStavPohledu(stav: unknown): StavPohledu | null {
	if (!stav || typeof stav !== 'object') return null;
	const { x, y, k, sirka: s, vyska: v, natazeni: f, vybrany: cestaVyberu } = stav as StavPohledu;
	if (![x, y, k, s, v, f].every((cislo) => typeof cislo === 'number' && Number.isFinite(cislo)) || k <= 0 || s <= 0 || v <= 0 || f <= 0) return null;
	if (cestaVyberu !== null && typeof cestaVyberu !== 'string') return null;
	if ((stav as StavPohledu).rezim !== undefined && (stav as StavPohledu).rezim !== '2d' && (stav as StavPohledu).rezim !== '3d') return null;
	const kamera3d = platnaKamera3d((stav as StavPohledu).kamera3d);
	return { x, y, k, sirka: s, vyska: v, natazeni: f, vybrany: cestaVyberu, ...((stav as StavPohledu).rezim ? { rezim: (stav as StavPohledu).rezim } : {}), ...(kamera3d ? { kamera3d } : {}) };
}

export function vytvorMapu(kontejner: HTMLElement, data: DataMapy, volby: VolbyMapy = {}): InstanceMapy {
const TOLERANCE_PRAHU = 1.001; // rezerva pro zaokrouhlení iterativního fitu Celku
const PODIL_VIDLICKY = 0.32;
const DOSAH_VETVI = 0.55;
const SIRKA_NAHLEDU = 80, VYSKA_NAHLEDU = 60;
const PRAH_ROZESTUPU = 6;      // px na obrazovce: podstrom se rozkreslí po bodech, až když se potomci takhle rozestoupí
const MAX_DPR = 2;
const MAX_POPISKU = 500;
// Stejný práh má @media ve web/index.html a @container ve styles.css.
const SIRKA_TELEFONU = 700;
// mobilní gesta (B3): zoom dvěma prsty roste s poměrem vzdálenosti prstů umocněným na CITLIVOST_SEVRENI (web 1 = lineárně;
// 0,6 dává při obvyklém roztažení 80 → 180 px 1,63× místo 2,25×, tedy zhruba
// tři zoubky kolečka na PC (1,17× na zoubek, to zůstává). Dotyk začínající u svislého okraje obrazovky patří Obsidianu
// (swipe bočních panelů): jádro ho nezachytí ani nezačne tažení; sledování klávesnice: viditelná část kořene ve visualViewport
// menší o víc než PRAH_KLAVESNICE px = klávesnice (nebo jiné překrytí), lišta hledání se přesune do viditelné části.
const CITLIVOST_SEVRENI = 0.6;
const OKRAJ_OBSIDIANU = 24;
const PRAH_KLAVESNICE = 100;
// během držení plochy se geometrie ověřuje i bez události (klávesnice zavřená bez VV/RO události)
const KONTROLA_DRZENI_MS = 250;
const ZLATY_UHEL = Math.PI * (3 - Math.sqrt(5));
// poloměr úrovně podle hloubky složky: každá další úroveň dál od středu, skoky se zkracují, ať je celek kompaktní
const POLOMER_UROVNE = [0, 200, 345, 455, 540, 610, 668, 716, 756, 790, 818, 842];
const KROK_LISTU = [0, 18, 14, 11, 8, 6, 5, 4.5, 4];  // světové jednotky na list ve svazku podle hloubky složky (mělké svazky řidší, ať se v přehledu rozkreslí)
const OBSAZENI_OBVODU = 0.95;  // podíl obvodu úrovně, který smí zabrat minimální rozestupy; zbytek je vůle
const TAH_K_RODICI = 0.04;     // síla, kterou se složka při relaxaci vrací ke směru rodiče
const ITERACI_RELAXACE = 80;
const MIN_OBLOUK = [0, 0.3, 0.08, 0.03, 0.02];  // nejmenší oblouk složky podle hloubky (rad), ať malé větve nezmizí vedle velkých
const PERSPEKTIVA = 0.3;       // měřítko podle z: 1/(1 - z*P); blízké (z=1) 1,43×, vzdálené (z=-1) 0,77×
const ROZPTYL_Z = [0, 0.6, 0.4, 0.3, 0.22, 0.16, 0.12, 0.1, 0.08, 0.06];
const KLIC = { paleta: 'mozek.paleta', sbalene: 'mozek.sbalene', zavislosti: 'mozek.zavislosti', hloubka: 'mozek.hloubka', pohled: 'mozek.pohled', krouzeni: 'mozek.krouzeni', ostatni: 'mozek.ostatni', rychlostHistorie: 'mozek.rychlostHistorie', vyhonkyOd: 'mozek.vyhonkyOd', kartaPoznamky: 'mozek.kartaPoznamky' };
const PALETY = [
	{ barvy: ['#4df3ff', '#7cff6b', '#ff6bd6', '#ffd166', '#8c7bff', '#ff8a5b', '#5bffc2', '#ff5e7e'], vazba: '#dff6ff', ven: '#ffe9a8', dovnitr: '#9fe7ff', soubor: '#cfd8ff' },
	{ barvy: ['#ff2bd6', '#00f0ff', '#b6ff00', '#ff9f1c', '#8d6bff', '#00ff9c', '#ff4d6d', '#ffe600'], vazba: '#f3e6ff', ven: '#fff3a0', dovnitr: '#b4f0ff', soubor: '#e4d6ff' },
	{ barvy: ['#ff7b54', '#ffd93d', '#6bffb8', '#54c6ff', '#ff5fa2', '#c7ff5c', '#b28dff', '#ffb86b'], vazba: '#fff1e0', ven: '#ffe3a8', dovnitr: '#a8f0ff', soubor: '#ffe8d6' }
];
// sprity bodů podle úrovně rozostření 0 (blízko, ostré jádro) až 3 (daleko, měkké): zastávky gradientu a síla jádra
const JADRO_SPRITU = [[0.2, 0.36, 0.64, 1], [0.12, 0.3, 0.6, 0.85], [0.06, 0.26, 0.62, 0.65], [0.02, 0.2, 0.66, 0.5]];

let historie: { osa: CasovaOsa; narozeni: Float64Array; rychlost: number; cas: number; posledni: number; pauza: boolean; rucni: boolean; stav: StavPohledu | null } | null = null;
let varovaniHistorie = false, rychlostHistorie = 1;
let historiePripravaMs = 0, posledniSnimekHistorieMs = 0, posledniOdhaleno = -1, snimku = 0;

const dokument = kontejner.ownerDocument, okno = dokument.defaultView as Window & typeof window;
const kresliTagy = vytvorKresleniTagu(dokument => vytvorPrvek(dokument, 'canvas'));
const casVzniku = performance.now();
const texty: TextyMapy = { ...vychoziTextyMapy(), ...volby.texty };
const textyAnimace: TextyHistorie = { ...vychoziTextyHistorie(), ...volby.textyHistorie };
const textyNoteMap: TextyNoteMap = { ...vychoziTextyNoteMap(), ...volby.textyNoteMap };
const { koren, prvky } = postavDom(dokument, kontejner, texty, !!volby.obnov, textyAnimace, textyNoteMap);
if (volby.vzhledObsidian) koren.classList.add('obsidian');
type Prvky = { 'pohled-3d': HTMLButtonElement; platno: HTMLCanvasElement; platno3d: HTMLCanvasElement; popisky3d: HTMLCanvasElement; hledat: HTMLInputElement; paleta: HTMLSelectElement; hloubka: HTMLInputElement; krouzeni: HTMLInputElement; ostatni: HTMLInputElement; tagLinks: HTMLInputElement; allTags: HTMLInputElement; zavislosti: HTMLSelectElement };
const prvek = <K extends string>(id: K): K extends keyof Prvky ? Prvky[K] : HTMLElement => prvky.get(id) as K extends keyof Prvky ? Prvky[K] : HTMLElement;
const platno = prvek('platno');
const ctx = platno.getContext('2d') as CanvasRenderingContext2D;
const statika = vytvorPrvek(dokument, 'canvas');
const sctx = statika.getContext('2d') as CanvasRenderingContext2D;
// hierarchie výběru se mění jen se statickou vrstvou nebo výběrem, ne s impulzy: kreslí se jednou do vlastní vrstvy
const vrstvaHierarchie = vytvorPrvek(dokument, 'canvas'), hctx = vrstvaHierarchie.getContext('2d') as CanvasRenderingContext2D;
const platnoVyhonku = vytvorPrvek(dokument, 'canvas');
// životní cyklus instance (A3b, B1b): posluchače v seznamu instance (registrace přes volby.registruj, odebrání v destroy),
// uložené rAF a časovač podržení, observer kontejneru, pauza bez plochy; měřidlo pro měření na zařízení
const posluchace: Posluchac[] = [];
const registruj: RegistracePosluchace = volby.registruj ?? ((cil, typ, fn, dalsi) => { cil.addEventListener(typ, fn, dalsi); });
// volby pod klíči mozek.*: kopie hodnot při vzniku, uloz je drží v souladu s hostitelem, nastavVolby je mění zvenku
const hodnoty: Record<string, string> = { ...(volby.hodnoty ?? {}) };
let zniceno = false, pozastaveno = false, obsluhyNapojeny = false, fitHotov = false, idSnimku = 0, pozorovatel: ResizeObserver | null = null, casovacDrzeni: number | null = null;
let bezPlochy = false, skrytoHostitelem = false, zrusGesto: () => void = () => {};   // pauza = nulová plocha nebo list skrytý podle hostitele; gesto ruší napojOvladani
// klávesnice (P7): viditelná část kořene ve visualViewport (souřadnice kořene) a příznak, že plátno drží plochu před klávesnicí
let viditelnaCast = { vrch: 0, vyska: 0 }, plochaPredKlavesnici = false, kontrolaDrzeni: number | null = null;
// nezakrytá plocha listu (rozměr bez klávesnice) se drží odděleně od plátna, i přes skrytí listu;
// pomer = o kolik px se zmenšil kořen na 1 px poklesu okna nebo visualViewportu (Android adjustResize ~1, telefon z mezizkoušky ~2,
// iOS 0), aby šla po otočení odvodit nová nezakrytá výška. oknoBezKlavesnice = okno a visualViewport, při kterých jádro naposledy
// převzalo plochu bez klávesnice; klávesnice je jen zmenšení, které odpovídá jejich poklesu (resize panelu okno nemění)
let nezakryta: { sirka: number; vyska: number; pomer: number } | null = null;
let oknoBezKlavesnice = { sirka: 0, vyska: 0, vvSirka: 0, vvVyska: 0 };
const meridlo: MeridloMapy = { prvniSnimekMs: null, snimekVyberuMs: null, pametMB: null };
let zacatekNoteMap: number | undefined;
let meridloCekaVyber = false, ladeni: Record<string, unknown> = { pripraveno: false };
let verzeStatiky = 0, klicVrstvyVyberu = '', uzlyPopiskuVyberu: Viditelny[] = [];

// --- data a odvozené struktury ---
let tagy: TagMapy[] = [], bodyTagu: BodTagu[] = [], zasahyTagu: TagNaPlatne[] = [];
let tagLinks = false, allTags = false, tagyRozlozeniMs = 0;
let zdrojovaData: DataMapy, ostatniZapnute = false, indexyZdroje: Int32Array = null!;
let pocet = 0, rodic: Int32Array, typ: Uint8Array, vaha: Float64Array, jmeno: string[], cesta: string[], hloubka: Int32Array, potomci: number[][], konecPodstromu: Int32Array, vetev: Int32Array;
let px: Float64Array, py: Float64Array, zet: Float32Array, smer: Float64Array, tloustka: Float64Array, barva: string[], barvaRgb: number[][], podCx: Float64Array, podCy: Float64Array, podR: Float64Array, podZmin: Float32Array, podZmax: Float32Array, rozestup: Float64Array, hledaciJmeno: string[], potomciKresleni: number[][];
let odchozi: number[][], prichozi: number[][], vazby: number[][] = [];
let paletaIdx = 0, sbalene = new Set<string>(), zavislostiZapnute = false, hustotaVazeb: HustotaVazeb = 0, hloubkaZapnuta = true;
let otoceno = false, natazeni = 1;   // rozložení otočené o 90° a protažené na výšku pro portrétní displej
let pxZakl: Float64Array, pyZakl: Float64Array, smerZakl: Float64Array;         // základní (neotočené) rozložení, z něhož se orientace odvozuje
let fitObrazovka: number[] | null = null;       // obdélník na obrazovce, který úvodní pohled vyplnil (promítnuté body i se září)
let pohled: Pohled = { x: 0, y: 0, k: 1 }, kFit = 1, dpr = 1, sirka = 0, vyska = 0;
// obnova po Zpět (P6): stav čekající na první plochu; plocha, při které platí pohled (skrytý list hlásí nulový rozměr)
let cekajiciPohled: StavPohledu | null = platnyStavPohledu(volby.stavPohledu), plochaPohledu = [0, 0];
const agregaceVazeb = vytvorCacheAgregace(), intervalKotev = vytvorCachePrahu();
let klicKotev = '', vazbyKotev: number[][] | null = null;
let paryZavislosti2d: ReturnType<typeof pripravPary2d> | null = null;
let podkladZavislosti2d: ReturnType<typeof spocitejZavislosti> | null = null, zaberZavislosti2d = '';
let silyZavislosti2d = new Float64Array(0), ohybyZavislosti2d = new Float64Array(0);
let viditelne: Viditelny[] = [], individualni: Uint8Array, kotva: Int32Array | null, verzeViditelnosti = 0, zavislostiCache: ReturnType<typeof spocitejZavislosti> | null = null;
let vybrany = -1, vyberVazby: ReturnType<typeof vazbyUzlu> = null!, zasahyPopisku = new Map<number, Obdelnik>(), zasahyPopiskuVyberu = new Map<number, Obdelnik>();
let statikaSpinava = true, smyckaBezi = false, let_: Let2d | null = null, posledniVykresleniMs = 0;
// 3D pohled (mozek3d.js): vlastní plátna a kamera, společný výběr, sbalení, paleta a panel; 2D stav se při přepnutí nemění
let pohled3d: ReturnType<typeof vytvorPohled3d> | null = null, pohled3dAktivni = false;
let kameraObnovy: Kamera3d | null = null;
let rezimObnovy = cekajiciPohled ? (cekajiciPohled.rezim ?? '2d') : null;
const sprity = new Map<string, HTMLCanvasElement>();
const ladeniPrepinace = { popisky: true, zavislostiKresli: true, ztlumeniPoznamky: true, vyhonky: true, vetve: true };
const sirkyTextu = new Map<string, number>();
const zalomeneNadpisy = new WeakMap<UzelPoznamky, {text: string; mez: number; radky: string[]; sirka: number}>();
// body a normály jedné větve se počítají do stále stejných polí instance (sdílený dendrit vaultu a Note map, poznamka/kresleni2d.ts)
const dendrit = vytvorBufferDendritu();
// Note map (B3): otevřená poznámka nad ztlumeným vaultem; null = zavřená. sPoz = světové jednotky vaultu na jednotku rozložení,
// kOtevreni = měřítko pohledu při otevření (sémantický zoom), stavPred = pohled a výběr k návratu při zavření
let poznamka: { uzel: number; cesta: string; strom: StromPoznamky; roz: RozlozeniNoteMap; sPoz: number; kOtevreni: number; stavPred: StavPohledu | null; letOtevreni: Let2d; letPonoru: Let2d | null; navrat: boolean; vybranyUzel: number; bodX: Float64Array; bodY: Float64Array; vysledek: VysledekNoteMap | null } | null = null;
let vyhonkyOd = 1, cilPonoru = -1;
let kostra: (number | null)[] = [], bezDetailu = new Set<number>(), maSeznamDetailu = false;
const cacheBarev = new Map<string, string[]>();
type RostouciStrom = { ridic: AbortController; hotovo: boolean; vybrany: boolean; strom?: StromPoznamky; roz?: ReturnType<typeof rozlozRust> };
const omezeneStromy = new WeakMap<StromPoznamky, StromPoznamky>();
type GeometrieRustu = {
	cesta: string; slotu: number; roz: ReturnType<typeof rozlozRust>;
	obal?: ReturnType<typeof obalStromu>;
	obrazky?: Map<number, Set<string>>;
	telefon?: {mez: number; vlevo: number; vpravo: number; dole: number};
};
const geometrieRustu = new WeakMap<StromPoznamky, GeometrieRustu>();
const rostouciStromy = new Map<number, RostouciStrom>();
let cekajiciKlik: AbortController | null = null;
const kresleneStromy = new Set<number>();
interface PanelRustu {
	uzel: number;
	strom: StromPoznamky | null;
	vetev: number;
	slot: number;
	stavPred: StavPohledu;
	letem: boolean;
	letOtevreni?: Let2d;
	letKVetvi?: Let2d;
	poLetuSrovnat?: boolean | 'karta';
	vyberOpusten?: boolean;
	posledniCast?: CastTelefonu;
	priOtevreni?: boolean;
	cilPred: number;
	roz?: ReturnType<typeof rozlozRust>;
	vrstva: CanvasRenderingContext2D;
}
let panelRustu: PanelRustu | null = null;
const popiskyStromu: (Obdelnik & {u: number; j: number})[] = [];
const kresleneSloty = new Map<number, number[]>();
type VrstvaVyhonku = { ctx: CanvasRenderingContext2D; zaber: string; prahy?: typeof prahyPlatna };
const vrstvaVyhonku: VrstvaVyhonku = { ctx: platnoVyhonku.getContext('2d')!, zaber: '' };
// Rozestupy se při otočení přepočítají. Po každé změně rozložení se znovu naplní
// jen položky pro poznámky, které skutečně přijdou do záběru.
let prahyPlatna: (ReturnType<typeof prahyRustu> | undefined)[] = [];
let stavPrahu = '';
let frontaZoomu: { ln: number; x: number; y: number }[] = [], cilSevreni: { k: number; mx: number; my: number; sk: number; sx: number; sy: number; px: number; py: number } | null = null;
// ladeni2: karta poznámky s otevřenou Note map sbalená do jednoho řádku (volba mozek.kartaPoznamky = 'sbalena', platí pro každou poznámku)
let kartaSbalena = false;
// --- pomocné ---
// hash32 a odchylka zůstávají deklarované tady, ne importem: harnessy (tests/harness-b3b/vypocty.cjs, b8, b10 …) spouštějí
// deklarace funkcí z těla vytvorMapu izolovaně ve vm bez importů. Totéž počítá odchylka v poznamka/kresleni2d.ts pro dendrit;
// shodu pro vault hlídá otisk kreslení D4 v tests/validace-nm-2d.sh.
function hash32(text: string) {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
	return h >>> 0;
}
function odchylka(text: string, sul: string) {
	return (hash32(text + '|' + sul) / 4294967295) * 2 - 1;
}
function hexNaRgb(hex: string) {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbNaHsl([r, g, b]: number[]) {
	r /= 255; g /= 255; b /= 255;
	const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
	if (max === min) return [0, 0, l];
	const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
	return [h / 6, s, l];
}
function hslNaRgb([h, s, l]: number[]) {
	if (s === 0) return [l * 255, l * 255, l * 255].map(Math.round);
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
	const kanal = (t: number) => { t = (t + 1) % 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
	return [kanal(h + 1 / 3), kanal(h), kanal(h - 1 / 3)].map((v) => Math.round(v * 255));
}
function rgbNaCss([r, g, b]: number[], a = 1) { return `rgba(${r},${g},${b},${a})`; }
function odstin(hex: string, posunH: number, posunL: number) {
	const hsl = rgbNaHsl(hexNaRgb(hex));
	hsl[0] = (hsl[0] + posunH / 360 + 1) % 1;
	hsl[2] = Math.min(0.82, Math.max(0.35, hsl[2] + posunL));
	const [r, g, b] = hslNaRgb(hsl);
	return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}
function hladce(t: number) { return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); }
function bezDiakritiky(text: string) { return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
// volby drží instance v hodnoty a hlásí je hostiteli (plugin: paměť pluginu, od B2 saveData); bez hostitele platí jen do zavření pohledu
function uloz(klic: string, hodnota: string | number) { hodnoty[klic] = String(hodnota); if (volby.uloz) volby.uloz(klic, String(hodnota)); }
function nacti(klic: string): string | null { return hodnoty[klic] ?? null; }
// Telefon řekne hostitel (plugin: Platform.isPhone); bez něj heuristika webu: dotyk a kratší strana obrazovky pod 600 CSS px.
function jeTelefon() {
	if (volby.jeTelefon) return Boolean(volby.jeTelefon());
	const dotyk = typeof okno !== 'undefined' && typeof okno.matchMedia === 'function' && okno.matchMedia('(pointer: coarse)').matches;
	return dotyk && Math.min(okno.screen.width, okno.screen.height) < 600;
}
function uzkaPlochaTelefonu() {
	return sirka <= SIRKA_TELEFONU && jeTelefon();
}

// --- sprity záře (předrenderované, kreslí se aditivně; tvrdé mají 4 úrovně rozostření podle hloubky z) ---
function sprit(klic: string, rgb: number[], tvrdy: boolean, uroven: number) {
	const cacheKlic = klic + (tvrdy ? 't' + uroven : 'm');
	if (sprity.has(cacheKlic)) return sprity.get(cacheKlic) as HTMLCanvasElement;
	const velikost = 96, plocha = vytvorPrvek(dokument, 'canvas');
	plocha.width = plocha.height = velikost;
	const c = plocha.getContext('2d') as CanvasRenderingContext2D;
	const g = c.createRadialGradient(velikost / 2, velikost / 2, 0, velikost / 2, velikost / 2, velikost / 2);
	const svetla = rgb.map((v) => Math.round(v + (255 - v) * 0.7));
	if (tvrdy) {
		const [j, m, f, sila] = JADRO_SPRITU[uroven];
		g.addColorStop(0, rgbNaCss(svetla, Math.min(1, sila + 0.2)));
		g.addColorStop(j, rgbNaCss(rgb, sila));
		g.addColorStop(m, rgbNaCss(rgb, 0.28));
		g.addColorStop(f, rgbNaCss(rgb, 0.07));
		g.addColorStop(1, rgbNaCss(rgb, 0));
	} else {
		g.addColorStop(0, rgbNaCss(rgb, 0.55));
		g.addColorStop(0.35, rgbNaCss(rgb, 0.22));
		g.addColorStop(0.7, rgbNaCss(rgb, 0.06));
		g.addColorStop(1, rgbNaCss(rgb, 0));
	}
	c.fillStyle = g;
	c.fillRect(0, 0, velikost, velikost);
	sprity.set(cacheKlic, plocha);
	return plocha;
}
function kresliZari(c: CanvasRenderingContext2D, x: number, y: number, polomer: number, rgb: number[], klic: string, tvrdy: boolean, alfa: number, uroven = 1) {
	if (alfa <= 0.004 || polomer <= 0) return;
	c.globalAlpha = alfa;
	c.drawImage(sprit(klic, rgb, tvrdy, uroven), x - polomer, y - polomer, polomer * 2, polomer * 2);
}

// --- data (hostitel je dává argumentem, žádný fetch) ---
function overData(vstup: DataMapy) {
	if (!vstup || !Array.isArray(vstup.nodes) || !Array.isArray(vstup.links)) throw new Error(texty.neplatnaData);
	if (vstup.bezDetailu !== undefined && !platneBezDetailu(vstup.bezDetailu, vstup.nodes.length)) return { ...vstup, bezDetailu: undefined };
	return vstup;
}
function pripravStruktury(data: DataMapy) {
	// Přeznačení indexů zachová při vypnuté volbě i pořadí a číselné vazby původní mapy.
	const indexy = new Int32Array(data.nodes.length).fill(-1), uzly: Uzel[] = [];
	for (let i = 0; i < data.nodes.length; i++) {
		const [r, n, t, w, p] = data.nodes[i];
		if (t === 2 && !ostatniZapnute) continue;
		indexy[i] = uzly.length;
		uzly.push([r === null ? null : indexy[r], n, t, w, p]);
	}
	indexyZdroje = indexy;
	kostra = data.kostra ? data.kostra.filter((_, i) => indexy[i] >= 0) : [];
	maSeznamDetailu = data.bezDetailu !== undefined;
	bezDetailu = new Set(data.bezDetailu ? data.bezDetailu.map(i => indexy[i]).filter(i => i >= 0)
		: uzly.flatMap((u, i) => u[2] === 1 ? [i] : []));
	cilPonoru = -1;
	pocet = uzly.length;
	rodic = new Int32Array(pocet); typ = new Uint8Array(pocet); vaha = new Float64Array(pocet); hloubka = new Int32Array(pocet);
	jmeno = new Array<string>(pocet); cesta = new Array<string>(pocet); potomci = new Array<number[]>(pocet); konecPodstromu = new Int32Array(pocet);
	hledaciJmeno = new Array<string>(pocet); vetev = new Int32Array(pocet);
	for (let i = 0; i < pocet; i++) {
		const [r, n, t, w, p] = uzly[i];
		rodic[i] = r === null ? -1 : r; jmeno[i] = n; typ[i] = t; vaha[i] = w; cesta[i] = p; potomci[i] = [];
		hloubka[i] = r === null ? 0 : hloubka[r] + 1;
		vetev[i] = hloubka[i] <= 1 ? i : vetev[r!];   // hlavní větev (uzel hloubky 1), do které uzel patří
		if (r !== null) potomci[r].push(i);
		hledaciJmeno[i] = bezDiakritiky(n);
	}
	// uzly jdou v preorder pořadí, podstrom je souvislý úsek
	for (let i = pocet - 1; i >= 0; i--) {
		let konec = i + 1;
		for (const d of potomci[i]) konec = Math.max(konec, konecPodstromu[d]);
		konecPodstromu[i] = konec;
	}
	pripravVazby(data);
	if (data.tags) pripravTagy(data.tags);
}
function pripravTagy(tags: TagMapy[]) {
 tagy = tags.map(tag => ({ ...tag, notes: tag.notes.map(i => indexyZdroje[i]).filter(i => i >= 0) })).filter(tag => tag.notes.length);
 jmeno.length = pocet; cesta.length = pocet;
 for (const tag of tagy) { jmeno.push(tag.name); cesta.push('\0tag:' + tag.key); }
}
function viditelneTagy(bezHistorie = false) { if (historie && !bezHistorie) return { uzly: [], cary: [] }; if (typeof tagy === 'undefined' || !tagy.length) return { uzly: [], cary: [] }; return viditelnostTagu(tagy, tagLinks, allTags, vybrany >= 0 && vybrany < pocet && typ[vybrany] === 1 ? vybrany : -1, vybrany >= pocet ? vybrany - pocet : -1); }
function prepocitejTagy() {
 if (typeof tagNaObrazovku === 'function') (tagNaObrazovku as ProjekceTagu).index = undefined;
 if (typeof tagy === 'undefined') return;
 if (!tagy.length) { bodyTagu = []; return; }
 // Obrys sleduje kreslené uzly; rezerva navíc kryje jen hloubkové zvětšení mezery.
 const zacatek = performance.now();
 bodyTagu = rozlozTagy2d(tagy, Array.from(px, (x, i) => x * meritkoZ(i)), Array.from(py, (y, i) => y * meritkoZ(i)), 1, hloubkaZapnuta ? 14 : 0);
 tagyRozlozeniMs = performance.now() - zacatek;
}
// Rozdíl měřítek vrstev posouvá uzly vůči středu prstence i při pouhém tažení.
function posunTagu(k: number) {
 return Math.max(0, 64 - 40 * k) / k;
}
function cilTagu(bod: BodTagu, k: number) {
 const r = Math.hypot(bod.x, bod.y), pred = pohled;
 if (!r) return { k, x: sirka / 2, y: vyska / 2 };
 let dole = 0, nahore = (r + posunTagu(k) + 100) * 8;
 for (let krok = 0; krok < 52; krok++) {
  const posun = (dole + nahore) / 2;
  pohled = { k, x: sirka / 2 - bod.x / r * posun * k, y: vyska / 2 - bod.y / r * posun * k };
  const xy = tagNaObrazovku(bod.x, bod.y);
  if ((xy[0] - sirka / 2) * bod.x + (xy[1] - vyska / 2) * bod.y > 0) dole = posun; else nahore = posun;
 }
 const cil = pohled; pohled = pred; return cil;
}
function tagNaObrazovku(wx: number, wy: number): number[] {
 const r = Math.hypot(wx, wy);
 const paralaxa = Math.max(meritko(1) - 1, 1 - meritko(-1));
 const navic = paralaxa * Math.hypot(pohled.x - sirka / 2, pohled.y - vyska / 2) / pohled.k + posunTagu(pohled.k);
 let polomer = r * pohled.k + navic * pohled.k;
 if (r && pohled.k < 1) {
  const ux = wx / r, uy = wy / r;
  // Index patří konkrétnímu pohledu: hloubková paralaxa při tažení mění i úhly uzlů.
  let index: IndexOchranyTagu | undefined = (tagNaObrazovku as ProjekceTagu).index;
  if (!index || index.px !== px || index.py !== py || index.zet !== zet || index.hloubka !== hloubkaZapnuta || index.k !== pohled.k || index.x !== pohled.x || index.y !== pohled.y || index.sirka !== sirka || index.vyska !== vyska) {
   const usece: UzelOchranyTagu[][] = index?.usece ?? Array.from({ length: 72 }, () => []);
   for (const usec of usece) usec.length = 0;
   const uzly = index?.uzly.length === pocet ? index.uzly : Array.from({ length: pocet }, () => ({ x: 0, y: 0, r: 0, mezera: 0, dosah: 0 }));
   const krok = 2 * Math.PI / usece.length;
   let maxMezera = 0, maxDosah = 0;
   for (let i = 0; i < pocet; i++) {
    const s = meritkoZ(i), x = px[i] * pohled.k * s + (pohled.x - sirka / 2) * (s - 1), y = py[i] * pohled.k * s + (pohled.y - vyska / 2) * (s - 1);
    const nr = Math.hypot(x, y), mezera = 30 * s + 18;
    maxMezera = Math.max(maxMezera, mezera); maxDosah = Math.max(maxDosah, nr + mezera);
    const usec = (Math.floor(Math.atan2(y, x) / krok) % 72 + 72) % 72;
    const bod = uzly[i]; bod.x = x; bod.y = y; bod.r = nr; bod.mezera = mezera; bod.dosah = nr + mezera;
    usece[usec].push(bod);
   }
   index = { px, py, zet, hloubka: hloubkaZapnuta, k: pohled.k, x: pohled.x, y: pohled.y, sirka, vyska, uzly, usece, maxMezera, maxDosah };
   (tagNaObrazovku as ProjekceTagu).index = index;
  }
  if (index.maxDosah > polomer) {
   // Uzel s r + mezera <= polomer nemůže nic posunout. Zbylé mají r > polomer - maxMezera,
   // takže jejich boční zásah leží nejvýš v tomto konzervativním úhlovém okně.
   const okno = polomer <= 2 * index.maxMezera ? Math.PI : Math.max(Math.PI / 36, Math.asin(index.maxMezera / (polomer - index.maxMezera)));
   const uhel = Math.atan2(wy, wx), krok = 2 * Math.PI / 72;
   const od = Math.floor((uhel - okno) / krok), do_ = Math.floor((uhel + okno) / krok);
   for (let usec = od; usec <= Math.min(do_, od + 71); usec++) {
    for (const bod of index.usece[(usec % 72 + 72) % 72]) {
     if (bod.dosah <= polomer) continue;
     const kolmo = bod.x * uy - bod.y * ux, prumet = bod.x * ux + bod.y * uy;
     if (Math.abs(kolmo) < bod.mezera) polomer = Math.max(polomer, prumet + Math.sqrt(bod.mezera ** 2 - kolmo ** 2));
     if (prumet > bod.r * Math.cos(Math.PI / 36)) polomer = Math.max(polomer, bod.dosah);
    }
   }
  }
 }
 const nasobek = r ? polomer / (r * pohled.k) : 1;
 return naObrazovku(wx * nasobek, wy * nasobek);
}
function kresliTagy2d(cas: number) {
 const viditelnost = viditelneTagy(), polohy: (number[] | undefined)[] = [];
 const poloha = (index: number) => {
  let xy = polohy[index];
  if (!xy) { const bod = bodyTagu[index]; xy = tagNaObrazovku(bod.x, bod.y); polohy[index] = xy; }
  return xy;
 };
 zasahyTagu = viditelnost.uzly.map(index => {
  const bod = bodyTagu[index], xy = poloha(index);
  return { index: pocet + index, x: xy[0], y: xy[1], r: Math.max(3, Math.min(18, bod.r * Math.sqrt(pohled.k))), key: tagy[index].key, name: tagy[index].name, velky: tagy[index].notes.length >= 10 || vybrany === pocet + index };
 });
 const cary = viditelnost.cary.map(([tag, note]) => {
  const pred = kotvaSbaleni(note), s = meritkoZ(pred);
  return { a: naObrazovku(px[pred], py[pred], s), b: poloha(tag) };
 });
 return kresliTagy(ctx, zasahyTagu, cary, barvaTagu(paletaIdx), cas, pohled.k / kFit, Math.max(0, rozpocetPopisku() - zasahyPopisku.size - zasahyPopiskuVyberu.size), svetlaBarvaTagu(paletaIdx));
}
function nastavTagy(tags: TagMapy[]) {
 if (zniceno || !zdrojovaData) return;
 const vybranaCesta = vybrany >= 0 ? cesta[vybrany] : null;
 zdrojovaData = { ...zdrojovaData, tags };
 pripravTagy(tags); prepocitejTagy();
 vyber(vybranaCesta === null ? -1 : cesta.indexOf(vybranaCesta));
 pohled3d?.zmenData(jadroPro3d(), { jenVazby: true });
 zneplatniStatiku();
}
// vazby zvlášť: událost resolved v Obsidianu přestaví jen je, strom a rozložení zůstanou
function pripravVazby(data: DataMapy) {
	const odkazy = (data.links as number[][]).filter(([a, b]) => indexyZdroje[a] >= 0 && indexyZdroje[b] >= 0).map(([a, b]) => [indexyZdroje[a], indexyZdroje[b]]);
	odchozi = new Array<number[]>(pocet); prichozi = new Array<number[]>(pocet);
	for (let i = 0; i < pocet; i++) { odchozi[i] = []; prichozi[i] = []; }
	vazby = odkazy.filter(([a, b]) => a >= 0 && b >= 0 && a < pocet && b < pocet && a !== b);
	for (const [a, b] of vazby) { odchozi[a].push(b); prichozi[b].push(a); }
}


// --- rozložení (deterministické, jednou po načtení) ---
// Za koncem tabulky poloměr roste dál posledním skokem: s nulovým skokem by se pás listů dělil nulou
// a NaN by přes požadavky prolezl do celé mapy .
function polomerUrovne(h: number) {
	const n = POLOMER_UROVNE.length - 1;
	return h <= n ? POLOMER_UROVNE[h] : POLOMER_UROVNE[n] + (h - n) * (POLOMER_UROVNE[n] - POLOMER_UROVNE[n - 1]);
}
function minObloukUrovne(h: number) { return MIN_OBLOUK[Math.min(h, MIN_OBLOUK.length - 1)]; }
function rozptylZ(h: number) { return ROZPTYL_Z[Math.min(h, ROZPTYL_Z.length - 1)]; }
function krokListu(h: number) { return KROK_LISTU[Math.min(h, KROK_LISTU.length - 1)]; }
function sevri(v: number, lo: number, hi: number) { return Math.min(hi, Math.max(lo, v)); }
function rozloz() {
	px = new Float64Array(pocet); py = new Float64Array(pocet); zet = new Float32Array(pocet); smer = new Float64Array(pocet); tloustka = new Float64Array(pocet);
	podCx = new Float64Array(pocet); podCy = new Float64Array(pocet); podR = new Float64Array(pocet); rozestup = new Float64Array(pocet);
	podZmin = new Float32Array(pocet); podZmax = new Float32Array(pocet);
	for (let i = 0; i < pocet; i++) tloustka[i] = typ[i] === 0 ? 0.9 + 0.22 * Math.sqrt(vaha[i]) : 0.55;
	// volné soubory rootu: shluk ve středu
	potomci[0].filter((d) => typ[d] !== 0).forEach((d, i) => {
		const r = 11 * Math.sqrt(i + 0.6), u = i * ZLATY_UHEL + odchylka(cesta[d], 'shluk') * 0.3;
		px[d] = r * Math.cos(u); py[d] = r * Math.sin(u); smer[d] = u; zet[d] = odchylka(cesta[d], 'z') * 0.15;
	});
	const { uhel, polomer, vlevo, vpravo } = rozlozUrovne();
	rozlozListy(uhel, polomer, vlevo, vpravo);
	// kreslí se odzadu dopředu: potomci seřazení podle z (vzdálení první)
	const prazdne: number[] = [];
	potomciKresleni = new Array<number[]>(pocet);
	for (let i = 0; i < pocet; i++) potomciKresleni[i] = potomci[i].length ? potomci[i].slice().sort((a, b) => zet[a] - zet[b] || a - b) : prazdne;
	pxZakl = px.slice(); pyZakl = py.slice(); smerZakl = smer.slice();
	otoceno = false; natazeni = 1;
	spocitejObalky();
	prepocitejTagy();
}
// Požadavek složky na obvod (rad): oblouk, který potřebuje pás vlastních listů mezi její úrovní a další,
// nejméně však součet požadavků podsložek (ty sedí na další úrovni ve stejných úhlech).
function spocitejPozadavky() {
	const pozadavek = new Float64Array(pocet);
	for (let i = pocet - 1; i >= 1; i--) {
		if (typ[i] !== 0) continue;
		const h = hloubka[i], delta = polomerUrovne(h + 1) - polomerUrovne(h), rStred = polomerUrovne(h) + 0.475 * delta;
		let listu = 0, podslozek = 0;
		for (const d of potomci[i]) { if (typ[d] !== 0) listu++; else podslozek += pozadavek[d]; }
		pozadavek[i] = Math.max(minObloukUrovne(h), 0.02 + listu * krokListu(h) ** 2 / (rStred * 0.55 * delta), podslozek);
	}
	return pozadavek;
}
// Složky po úrovních: úroveň h je kruh o poloměru POLOMER_UROVNE[h]. Složka chce sedět ve směru rodiče (sourozenci
// vedle sebe, šířka podle požadavku), pak se všechny složky úrovně relaxují po celém obvodu: kde je úzko, odstrčí se
// do volného místa i za výseč rodiče, kde je volno, zůstanou u rodiče. Pořadí po obvodu se nemění, větve se nekříží.
function rozlozUrovne() {
	const uhel = new Float64Array(pocet), polomer = new Float64Array(pocet);
	const vlevo = new Float64Array(pocet), vpravo = new Float64Array(pocet);   // volný obvod ke každé straně složky (rad)
	const pozadavek = spocitejPozadavky();
	const urovne: number[][] = [];
	for (let i = 1; i < pocet; i++) if (typ[i] === 0) (urovne[hloubka[i]] ??= []).push(i);
	uhel[0] = -Math.PI / 2 + odchylka('root', 'start') * 0.4;
	vlevo[0] = vpravo[0] = Math.PI;
	const chteny = new Float64Array(pocet), oblouk = new Float64Array(pocet);
	for (let h = 1; h < urovne.length; h++) {
		const slozky = urovne[h];
		if (!slozky || !slozky.length) continue;
		const r = polomerUrovne(h), rPred = polomerUrovne(h - 1);
		let soucet = 0;
		for (const s of slozky) soucet += pozadavek[s];
		const skala = Math.min(1, Math.PI * 2 * OBSAZENI_OBVODU / Math.max(1e-9, soucet));
		for (const s of slozky) oblouk[s] = pozadavek[s] * skala;
		// chtěný úhel: skupina sourozenců vedle sebe kolem rodiče; když se vejde do volného místa rodiče, zůstane v něm
		for (let k = 0; k < slozky.length;) {
			const p = rodic[slozky[k]], skupina = [];
			while (k < slozky.length && rodic[slozky[k]] === p) skupina.push(slozky[k++]);
			let sirkaSkupiny = 0;
			for (const s of skupina) sirkaSkupiny += oblouk[s];
			let zacatek = uhel[p] - sirkaSkupiny / 2;
			if (sirkaSkupiny < vlevo[p] + vpravo[p]) zacatek = Math.max(uhel[p] - vlevo[p], Math.min(zacatek, uhel[p] + vpravo[p] - sirkaSkupiny));
			let u = zacatek;
			for (const s of skupina) { chteny[s] = u + oblouk[s] / 2 + odchylka(cesta[s], 'uhel') * oblouk[s] * 0.15; u += oblouk[s]; }
		}
		const poradi = slozky.slice().sort((a, b) => chteny[a] - chteny[b] || a - b);
		const m = poradi.length, th = poradi.map((s) => chteny[s]), ar = poradi.map((s) => oblouk[s]);
		if (m > 1) {
			for (let it = 0; it < ITERACI_RELAXACE; it++) {
				for (let q = 0; q < m; q++) {
					const j = (q + 1) % m;
					const mezera = th[j] - th[q] + (j === 0 ? Math.PI * 2 : 0), potreba = (ar[q] + ar[j]) / 2;
					if (mezera < potreba) { const d = (potreba - mezera) / 4; th[q] -= d; th[j] += d; }
				}
				for (let q = 0; q < m; q++) th[q] += (chteny[poradi[q]] - th[q]) * TAH_K_RODICI;
			}
		}
		for (let q = 0; q < m; q++) {
			const s = poradi[q];
			uhel[s] = th[q];
			polomer[s] = r + (r - rPred) * (h === 1 ? 0.2 : 0.3) * odchylka(cesta[s], 'polomer');
			if (m > 1) {
				const pred = th[(q + m - 1) % m] - (q === 0 ? Math.PI * 2 : 0), dalsi = th[(q + 1) % m] + (q === m - 1 ? Math.PI * 2 : 0);
				vlevo[s] = (th[q] - pred) / 2; vpravo[s] = (dalsi - th[q]) / 2;
			} else { vlevo[s] = vpravo[s] = Math.PI; }
			px[s] = polomer[s] * Math.cos(uhel[s]); py[s] = polomer[s] * Math.sin(uhel[s]);
			// tečna na konci větve: mezi směrem od rodiče a paprskem od středu, s odchylkou
			const p = rodic[s], odRodice = Math.atan2(py[s] - py[p], px[s] - px[p]);
			smer[s] = Math.atan2(Math.sin(odRodice) * 0.6 + Math.sin(uhel[s]) * 0.4, Math.cos(odRodice) * 0.6 + Math.cos(uhel[s]) * 0.4) + odchylka(cesta[s], 'tecna') * 0.2;
			// hloubka z: podstrom drží u rodiče, sourozenci se liší; rozptyl s hloubkou klesá
			zet[s] = sevri(zet[p] * 0.7 + odchylka(cesta[s], 'z') * rozptylZ(h), -1, 1);
		}
	}
	return { uhel, polomer, vlevo, vpravo };
}
// Listy složky: pás mezi její úrovní a další, široký podle počtu listů (stálá hustota), nejvýš po volné místo složky.
// Rozmístění slunečnicovou spirálou protaženou do pásu, s drobnou odchylkou, ať nevzniká mřížka.
function rozlozListy(uhel: Float64Array, polomer: Float64Array, vlevo: Float64Array, vpravo: Float64Array) {
	for (let i = 1; i < pocet; i++) {
		if (typ[i] !== 0) continue;
		const listy = potomci[i].filter((d) => typ[d] !== 0);
		if (!listy.length) continue;
		const h = hloubka[i], delta = polomerUrovne(h + 1) - polomerUrovne(h);
		const r0 = polomer[i] + 0.2 * delta, r1 = polomer[i] + 0.75 * delta, rStred = (r0 + r1) / 2;
		const sirkaPasu = sevri(listy.length * krokListu(h) ** 2 / (rStred * (r1 - r0)), 0.012, 1.8 * Math.min(vlevo[i], vpravo[i]));
		const natoceni = odchylka(cesta[i], 'kvet') * Math.PI;
		listy.forEach((d, k) => {
			const ro = Math.sqrt((k + 0.5) / listy.length), fi = k * ZLATY_UHEL + natoceni;
			const u = 0.5 + 0.5 * ro * Math.cos(fi) + odchylka(cesta[d], 'pas-r') * 0.04;
			const v = 0.5 + 0.5 * ro * Math.sin(fi) + odchylka(cesta[d], 'pas-u') * 0.04;
			const r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * sevri(u, 0, 1)), t = uhel[i] + sirkaPasu * (v - 0.5);
			px[d] = r * Math.cos(t); py[d] = r * Math.sin(t);
			smer[d] = Math.atan2(py[d] - py[i], px[d] - px[i]);
			zet[d] = sevri(zet[i] + odchylka(cesta[d], 'z') * 0.12, -1, 1);
		});
	}
}
// Základní rozložení je zhruba kruhové. Protáhne se podél delší strany plochy pod lištou (nejvýš STROP_NATAZENI),
// aby úvodní pohled vyplnil obrazovku; na výšku se navíc otočí o 90° (stejné pořadí větví jako na šířku, jen otočené).
// Obojí je deterministické; při změně velikosti okna se přepočítá ze základu.
const STROP_NATAZENI = 2.2;
function srovnejOrientaci() {
	const naVysku = vyska > sirka;
	let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
	for (let i = 0; i < pocet; i++) { minX = Math.min(minX, pxZakl[i]); maxX = Math.max(maxX, pxZakl[i]); minY = Math.min(minY, pyZakl[i]); maxY = Math.max(maxY, pyZakl[i]); }
	const okraj = Math.min(70, Math.round(Math.min(sirka, vyska) * 0.06)), lista = 56;
	const plochaW = Math.max(1, sirka - okraj * 2), plochaH = Math.max(1, vyska - lista - okraj * 2);
	const sirkaZakl = Math.max(1e-6, maxX - minX), vyskaZakl = Math.max(1e-6, maxY - minY);
	// poměr delší / kratší strana plochy proti témuž poměru rozložení (po otočení na výšku je delší stranou původní šířka)
	const pomerPlochy = naVysku ? plochaH / plochaW : plochaW / plochaH;
	const pomerRozlozeni = naVysku ? sirkaZakl / vyskaZakl : sirkaZakl / vyskaZakl;
	let f = Math.min(STROP_NATAZENI, Math.max(1, pomerPlochy / pomerRozlozeni));
	f = Math.round(f * 1000) / 1000;
	if (naVysku === otoceno && f === natazeni) return false;
	for (let i = 0; i < pocet; i++) {
		if (naVysku) {
			px[i] = -pyZakl[i]; py[i] = pxZakl[i] * f;
			const u = smerZakl[i] + Math.PI / 2;
			smer[i] = Math.atan2(Math.sin(u) * f, Math.cos(u));
		} else {
			px[i] = pxZakl[i] * f; py[i] = pyZakl[i];
			smer[i] = Math.atan2(Math.sin(smerZakl[i]), Math.cos(smerZakl[i]) * f);
		}
	}
	otoceno = naVysku; natazeni = f;
	spocitejObalky();
	prepocitejTagy();
	return true;
}
function spocitejObalky() {
	prahyPlatna = [];
	const sumX = new Float64Array(pocet), sumY = new Float64Array(pocet), poc = new Int32Array(pocet);
	for (let i = pocet - 1; i >= 0; i--) {
		sumX[i] += px[i]; sumY[i] += py[i]; poc[i] += 1;
		if (i > 0) { const r = rodic[i]; sumX[r] += sumX[i]; sumY[r] += sumY[i]; poc[r] += poc[i]; }
	}
	for (let i = 0; i < pocet; i++) { podCx[i] = sumX[i] / poc[i]; podCy[i] = sumY[i] / poc[i]; podR[i] = 0; podZmin[i] = zet[i]; podZmax[i] = zet[i]; }
	for (let i = pocet - 1; i >= 1; i--) {
		const r = rodic[i];
		if (podZmin[i] < podZmin[r]) podZmin[r] = podZmin[i];
		if (podZmax[i] > podZmax[r]) podZmax[r] = podZmax[i];
	}
	for (let i = 0; i < pocet; i++) {
		for (let a = i; a >= 0; a = rodic[a]) {
			const d = Math.hypot(px[i] - podCx[a], py[i] - podCy[a]);
			if (d > podR[a]) podR[a] = d;
		}
	}
	for (let i = 0; i < pocet; i++) {
		if (typ[i] !== 0) continue;
		const deti = potomci[i];
		if (deti.length === 0) { rozestup[i] = 0; continue; }
		if (deti.length === 1) { rozestup[i] = Math.hypot(px[deti[0]] - px[i], py[deti[0]] - py[i]); continue; }
		if (deti.length <= 300) {
			let soucet = 0;
			for (const a of deti) {
				let nej = Infinity;
				for (const b of deti) { if (a === b) continue; const d = Math.hypot(px[a] - px[b], py[a] - py[b]); if (d < nej) nej = d; }
				soucet += nej;
			}
			rozestup[i] = soucet / deti.length;
		} else {
			let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
			for (const a of deti) { minX = Math.min(minX, px[a]); maxX = Math.max(maxX, px[a]); minY = Math.min(minY, py[a]); maxY = Math.max(maxY, py[a]); }
			rozestup[i] = Math.sqrt(((maxX - minX) + 1) * ((maxY - minY) + 1) / deti.length);
		}
	}
}
// --- barvy ---
function obarvi() {
	const paleta = PALETY[paletaIdx];
	barva = new Array<string>(pocet); barvaRgb = new Array<number[]>(pocet);
	barva[0] = '#ffffff';
	const slozkyRootu = potomci[0].filter((d) => typ[d] === 0);
	slozkyRootu.forEach((s, i) => { barva[s] = paleta.barvy[i % paleta.barvy.length]; });
	for (const d of potomci[0]) if (typ[d] !== 0) barva[d] = paleta.soubor;
	for (let i = 1; i < pocet; i++) {
		if (barva[i]) continue;
		const r = rodic[i];
		if (typ[i] !== 0 || hloubka[i] > 3) { barva[i] = barva[r]; continue; }
		const sourozenci = potomci[r].filter((d) => typ[d] === 0).sort((a, b) => vaha[b] - vaha[a] || a - b);
		const poradi = sourozenci.indexOf(i);
		if (poradi === 0) { barva[i] = barva[r]; continue; }
		const krok = hloubka[i] === 2 ? 13 : 8, znamenko = poradi % 2 ? 1 : -1, stupen = Math.ceil(poradi / 2);
		barva[i] = odstin(barva[r], znamenko * krok * stupen, (poradi % 3 - 1) * 0.06);
	}
	for (let i = 0; i < pocet; i++) {
		if (typ[i] === 2) {
			const rgb = hexNaRgb(barva[i]).map((v) => Math.round(v * 0.58));
			barva[i] = '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
		}
		barvaRgb[i] = hexNaRgb(barva[i]);
	}
	sprity.clear();
}


// --- pohled a perspektiva ---
// Hloubka: každý bod má z v [-1, 1]; promítá se kolem středu plátna s měřítkem 1/(1 - z*P), takže blízké body jsou
// větší a při posunu mapy se vrstvy posouvají různě rychle (paralaxa). S vypnutou hloubkou je měřítko 1.
function meritko(z: number) { return hloubkaZapnuta ? 1 / (1 - z * PERSPEKTIVA) : 1; }
function meritkoZ(i: number) { return meritko(zet[i]); }
function jasZ(i: number) { return hloubkaZapnuta ? 0.55 + 0.225 * (zet[i] + 1) : 1; }
function urovenRozmazani(i: number) {
	if (!hloubkaZapnuta) return 1;
	const z = zet[i];
	return z < -0.45 ? 3 : z < -0.1 ? 2 : z < 0.35 ? 1 : 0;
}
function naObrazovku(wx: number, wy: number, s = 1) {
	const cx = sirka / 2, cy = vyska / 2;
	return [cx + (wx * pohled.k + pohled.x - cx) * s, cy + (wy * pohled.k + pohled.y - cy) * s];
}
// Úvodní pohled: promítnuté body (s viditelnou částí záře) vyplní plochu pod lištou s okrajem. Měřítko se hledá iterací:
// zvětšení kolem středu perspektivy je přesné, posun na střed plochy se v perspektivě dolaďuje (vrstvy se posouvají různě).
// Popisky se do ohraničení nepočítají: popisek hlavní větve míří dovnitř a žádný se nekreslí useknutý (kresliPopisky).
function prizpusobPohled() {
	const okraj = Math.min(70, Math.round(Math.min(sirka, vyska) * 0.06)), lista = 56;
	const plochaW = Math.max(1, sirka - okraj * 2), plochaH = Math.max(1, vyska - lista - okraj * 2);
	const cilX = okraj + plochaW / 2, cilY = lista + okraj + plochaH / 2, cx = sirka / 2, cy = vyska / 2;
	pohled = { k: 1, x: cx, y: cy };
	// Prázdný vault (jen kořen): rozměr je jen záře bodu v pixelech, která na měřítku nezávisí, takže by iterace
	// zvětšovala donekonečna . Kořen se jen vystředí v ploše s měřítkem 1.
	if (pocet <= 1 && !viditelneTagy().uzly.length) {
		pohled = { k: 1, x: cilX, y: cilY };
		kFit = 1;
		fitObrazovka = [cilX - 1, cilY - 1, cilX + 1, cilY + 1];
		return;
	}
	let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
	// Počítá se jen to, co se při daném měřítku opravdu nakreslí: body rozkreslených podstromů a chomáče těch ostatních
	// (sémantický zoom nechá hluboké podstromy jako chomáč u těžiště, takže jejich krajní body by jen držely prázdný okraj).
	// Průhlednost se skládá po větvi stejně jako při kreslení; co je pod ~0,3, na obrazovce skoro není vidět a okraj nedrží.
	const alfaFitu = new Float32Array(pocet), prechod = new Float32Array(pocet);
	const VIDITELNE_OD = 0.3;
	for (let krok = 0; krok < 24; krok++) {
		minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity;
		const zahrn = (x: number, y: number, r: number) => { if (x - r < minX) minX = x - r; if (x + r > maxX) maxX = x + r; if (y - r < minY) minY = y - r; if (y + r > maxY) maxY = y + r; };
		for (let i = 0; i < pocet; i++) {
			const s = meritkoZ(i);
			if (i > 0) {
				const r = rodic[i];
				alfaFitu[i] = r !== 0 && sbalene.has(cesta[r]) ? 0 : alfaFitu[r] * prechod[r];
				if (alfaFitu[i] < VIDITELNE_OD) continue;
			} else alfaFitu[0] = 1;
			const [sx, sy] = naObrazovku(px[i], py[i], s);
			zahrn(sx, sy, polomerBodu(i, 1) * 1.3 * s);
			if (typ[i] !== 0) continue;
			prechod[i] = hladce((rozestup[i] * pohled.k * s - PRAH_ROZESTUPU * 0.55) / (PRAH_ROZESTUPU * 0.9));
			if (potomci[i].length && alfaFitu[i] * (1 - prechod[i]) >= VIDITELNE_OD) {
				const [cx, cy] = naObrazovku(podCx[i], podCy[i], s);
				zahrn(cx, cy, Math.min(70, Math.max(5, podR[i] * pohled.k * s * 1.15 + 3)) * 0.45);  // měkký sprit je vidět jen zhruba do poloviny poloměru
			}
		}
        for (const index of viditelneTagy().uzly) { const bod = bodyTagu[index], xy = tagNaObrazovku(bod.x, bod.y); zahrn(xy[0], xy[1], Math.max(3, bod.r * Math.sqrt(pohled.k))); }
		const f = Math.min(plochaW / Math.max(1e-6, maxX - minX), plochaH / Math.max(1e-6, maxY - minY));
		const posunX = cilX - (minX + maxX) / 2, posunY = cilY - (minY + maxY) / 2;
		const hotovo = Math.abs(f - 1) <= 1e-4 && Math.abs(posunX) < 0.25 && Math.abs(posunY) < 0.25;
		pohled = { k: pohled.k * f, x: cx + (pohled.x - cx) * f + posunX, y: cy + (pohled.y - cy) * f + posunY };
		if (hotovo) break;
	}
	kFit = pohled.k;
	fitObrazovka = [minX, minY, maxX, maxY];
}
// dolní mez zoomu vaultu je kFit * 0.4; při otevřené Note map smí pohled až k měřítku jejího záběru (kOtevreni), které je pod mezí
// vaultu, když je volný pás vedle panelu hostitele malý - jinak by mez vrátila obal Note map pod panel. Zavřená Note map = mez vaultu (D4).
// typeof: testy vyřezávají omezK ze zdroje bez stavu Note map
function omezK(k: number, kandidat = -1, jenVault = false) {
	const minimum = kFit * 0.4, maximum = kFit * 6000;
	if (jenVault) return Math.min(maximum, Math.max(minimum, k));
	const dolni = typeof poznamka !== 'undefined' && poznamka ? Math.min(minimum, poznamka.kOtevreni) : minimum;
	// horní mez s otevřenou Note map (B5): aspoň na věty (220 % = 5,2 × záběr) s rezervou, i když je poznámka v mapě vaultu drobná
	const horni = typeof poznamka !== 'undefined' && poznamka ? Math.max(maximum, poznamka.kOtevreni * MAX_PRIBLIZENI_POZNAMKY) : maximum;
	let strop = Math.max(horni, pohled.k);
	if (typeof cilPonoru !== 'undefined' && cilPonoru >= 0) {
		strop = Math.max(strop, 1.2 * prahyRustu(cilPonoru).vety / jednotkaRustu(cilPonoru));
	}
	if (kandidat >= 0) strop = Math.max(strop, prahyRustu(kandidat).vetveOd / jednotkaRustu(kandidat));
	return Math.min(strop, Math.max(dolni, k));
}
function uvolniCilPonoru() {
	if (typeof cilPonoru !== 'undefined' && cilPonoru >= 0 &&
		(kotvaSbaleni(cilPonoru) !== cilPonoru || pohled.k * jednotkaRustu(cilPonoru) < prahyRustu(cilPonoru).odhlaseni)) cilPonoru = -1;
}
function referenceRustu(u: number) {
	for (let a = rodic[u]; a >= 0; a = rodic[a]) if (rozestup[a] > 0) return rozestup[a];
	return 1.01 * ROZESTUP_POPISKU_LISTU / kDetail(u);
}
function jednotkaRustu(u: number) { return referenceRustu(u) * meritkoZ(u); }
function prahyRustu(u: number, p = vyhonkyOd) {
	return ucinnePrahy(kDetail(u), jednotkaRustu(u), p);
}
function nejblizsiPoznamka(x: number, y: number) {
	let uzel = -1, nej = Infinity;
	for (let i = 0; i < pocet; i++) {
		if (typ[i] !== 1) continue;
		const [sx, sy] = naObrazovku(px[i], py[i], meritkoZ(i));
		const d = (sx - x) ** 2 + (sy - y) ** 2;
		if (d < nej && kotvaSbaleni(i) === i) { uzel = i; nej = d; }
	}
	return uzel;
}
function krokPonoru(k: number, kandidat: number) {
	const nove = omezK(k, kandidat);
	if (nove > pohled.k && kandidat >= 0 && nove >= prahyRustu(kandidat).vetveOd / jednotkaRustu(kandidat)) cilPonoru = kandidat;
	if (cilPonoru >= 0 && nove * jednotkaRustu(cilPonoru) < prahyRustu(cilPonoru).odhlaseni) cilPonoru = -1;
	return nove;
}
// B6c zavolá až na výslovný let tlačítka. Cíl má vlastní strop už při plánování letu.
function kProTlacitko(u: number) {
	cilPonoru = u;
	return omezK(prahyRustu(u).cil / jednotkaRustu(u));
}
function meritkoGesta(k: number, x: number, y: number) {
	if (!kostra.length) return omezK(k);
	const kandidat = k > pohled.k ? nejblizsiPoznamka(x, y) : -1;
	return krokPonoru(k, kandidat);
}
function priblizK(bodX: number, bodY: number, faktor: number) {
 if (typeof rucniHistorie === 'function') rucniHistorie();
	const pozadovane = pohled.k * faktor;
	const k = typeof meritkoGesta === 'function' ? meritkoGesta(pozadovane, bodX, bodY) : omezK(pozadovane);
	const skutecny = k / pohled.k;
	pohled.x = bodX - (bodX - pohled.x) * skutecny;
	pohled.y = bodY - (bodY - pohled.y) * skutecny;
	pohled.k = k;
	zneplatniStatiku();
}
function zmenVelikost() {
	const novyDpr = Math.min(okno.devicePixelRatio || 1, MAX_DPR), novaSirka = platno.clientWidth, novaVyska = platno.clientHeight;
	// kontejner bez plochy: nic nekreslit a nic neplánovat, žádný fallback na rozměr okna (mapa omezení ř. 215)
	bezPlochy = novaSirka === 0 || novaVyska === 0;
	prepocitejPauzu();
	if (bezPlochy) { sirka = novaSirka; vyska = novaVyska; return; }
	if (pozastaveno) return;   // list skrytý podle hostitele: rozměr se převezme až při zviditelnění (nastavViditelnost)
	if (novyDpr === dpr && novaSirka === sirka && novaVyska === vyska) return;   // ResizeObserver hlásí i stejný rozměr; nastavení width by smazalo plátno
	dpr = novyDpr; sirka = novaSirka; vyska = novaVyska; plochaPohledu = [sirka, vyska];
	if (typeof panelRustu !== 'undefined' && panelRustu) rozmisteniTelefonu();
	if (!plochaPredKlavesnici) zapamatujOkno();   // plocha bez klávesnice: k ní se měří pokles okna 
	for (const c of [platno, statika, vrstvaHierarchie]) { c.width = Math.round(sirka * dpr); c.height = Math.round(vyska * dpr); }
	zneplatniStatiku();
}
// společná pauza pro nulovou plochu i skrytí listu hlášené hostitelem (layout-change, active-leaf-change): zruší čekající snímek,
// časovač podržení a rozpracované gesto, takže callback podržení ani dokončení letu po skrytí nic neudělají (mapa omezení ř. 213)
function prepocitejPauzu() {
	const nova = bezPlochy || skrytoHostitelem;
	if (nova === pozastaveno) return;
	pozastaveno = nova;
 if (historie) historie.posledni = performance.now();
	if (pozastaveno) pozastav();
}
function zrusSnimek() {
	if (idSnimku) { okno.cancelAnimationFrame(idSnimku); idSnimku = 0; }
	smyckaBezi = false;
}
function pozastav() {
	if (typeof rostouciStromy !== 'undefined') uvolniStromy();
	pohled3d?.pozastav();
	zrusSnimek();
	let_ = null;   // let po skrytí nedoletí: jeho dokončení by vybralo uzel ve skryté mapě
	zrusDrzeni();   // podržení po skrytí nesmí otevřít poznámku ani sbalit složku
	zrusGesto();
	zastavKontroluDrzeni();   // skrytý list: kontrola držení až po zobrazení (nastavViditelnost)
}
function nastavViditelnost(viditelny: boolean) {
	if (zniceno) return;
	if (historie) historie.posledni = performance.now();
	skrytoHostitelem = !viditelny;
	prepocitejPauzu();
	if (pozastaveno) return;
	// klávesnice se mohla během skrytí zavřít (nebo list otočit) bez události, kterou jádro vidí: držení plochy se ověří znovu 
	prepocitejViditelnouCast();
	const poNavratu = sledujKlavesnici();
	spustKontroluDrzeni();   // držení trvá i po zobrazení: kontrola pauzou zastavená běží dál 
	if (poNavratu === 'konec' || poNavratu === 'drzena') { prevezmiRozmer(); posunPlatna(); pozadujSnimek(); return; }
	posunPlatna();
	if (fitHotov) prevezmiRozmer(); else zmenVelikost();   // skrytý list se mohl i otočit; první fit dál obnoví čekající stav P6
	if (bezPlochy) return;
	if (!fitHotov) prvniFit(); else pozadujSnimek();
}

// --- statická vrstva: větve, body, chomáče, závislosti, popisky ---
function zneplatniStatiku() { statikaSpinava = true; if (pohled3dAktivni) pohled3d!.zneplatni(); pozadujSnimek(); }
function kresliStatiku() {
	const zacatek = performance.now();
	const c = sctx;
	c.setTransform(dpr, 0, 0, dpr, 0, 0);
	c.globalCompositeOperation = 'source-over';
	c.globalAlpha = 1;
	c.clearRect(0, 0, sirka, vyska);
	viditelne = [];
	individualni = new Uint8Array(pocet);
	c.lineCap = 'round'; c.lineJoin = 'round';
	c.globalCompositeOperation = 'lighter';
	projdiPodstrom(0, 1);
	let podpis = 0;
	for (let i = 0; i < pocet; i++) if (individualni[i]) podpis = (podpis * 31 + i) >>> 0;
	if (podpis !== verzeViditelnosti) { verzeViditelnosti = podpis; kotva = null; }
	if (zavislostiZapnute) kresliZavislosti(c);
	if (typeof panelRustu !== 'undefined' && panelRustu) {
		const v = panelRustu.vrstva;
		if (v.canvas.width !== statika.width) v.canvas.width = statika.width;
		if (v.canvas.height !== statika.height) v.canvas.height = statika.height;
		v.setTransform(dpr, 0, 0, dpr, 0, 0);
		v.clearRect(0, 0, sirka, vyska);
		v.globalCompositeOperation = 'lighter';
		v.lineCap = 'round'; v.lineJoin = 'round';
	}
	if (typeof kresleneSloty !== 'undefined') kresliVrstuVyhonku(c, vrstvaVyhonku);
	if (ladeniPrepinace.popisky) kresliPopisky(c);
	c.globalCompositeOperation = 'source-over';
	c.globalAlpha = 1;
	posledniVykresleniMs = performance.now() - zacatek;
	statikaSpinava = false;
	verzeStatiky++;
}
function zvyrazniStromPanelu(c: CanvasRenderingContext2D, panel: PanelRustu) {
	c.save();
	c.globalAlpha = 1;
	c.globalCompositeOperation = 'source-over';
	if (ladeniPrepinace.ztlumeniPoznamky) {
		c.fillStyle = 'rgba(4,6,16,0.8)';
		c.fillRect(0, 0, sirka, vyska);
	}
	const u = panel.uzel;
	const [x, y] = naObrazovku(px[u], py[u], meritkoZ(u));
	c.drawImage(panel.vrstva.canvas, 0, 0, sirka, vyska);
	if (kotvaSbaleni(u) === u) kresliZari(c, x, y, polomerBodu(u) * meritkoZ(u) * 2.6, barvaRgb[u], barva[u], true, 1);
	const uzel = panel.strom?.uzly[panel.vetev], roz = rostouciStromy.get(u)?.roz;
	if (uzel && roz?.hloubka[uzel.id] && kresleneStromy.has(u)) {
		const bod = polohaVetvePanelu(u, uzel, roz, prahyPlatna[u]!, pohled.k);
		if (bod) {
			c.strokeStyle = '#ffffff'; c.lineWidth = 2;
			c.beginPath(); c.arc(bod.x, bod.y, 5.5, 0, Math.PI * 2); c.stroke();
		}
	}
	c.globalAlpha = 1;
	c.restore();
}
function kresliVrstuVyhonku(c: CanvasRenderingContext2D, vrstva?: VrstvaVyhonku) {
	if (!let_) uvolniCilPonoru();
	if (!ladeniPrepinace.vyhonky || !kostra.length || pohled.k <= meritkoCelku * TOLERANCE_PRAHU) {
		kresleneSloty.clear();
		if (vrstva) vrstva.zaber = '';
		if (volby.pozadujStrom || (typeof rostouciStromy !== 'undefined' && rostouciStromy.size)) uvolniStromy();
		return;
	}
	const stav = [kFit, meritkoCelku, hloubkaZapnuta, vyhonkyOd].join('|');
	if (stav !== stavPrahu) { prahyPlatna = []; stavPrahu = stav; }
	const zaber = vrstva ? JSON.stringify([pohled.x, pohled.y, pohled.k, sirka, vyska, dpr, paletaIdx,
		historie ? odhaleno(historie.osa, historie.cas) : -1, ...sbalene]) : '';
	// Pole prahů se nahrazuje i při změně dat nebo rozložení se stejnou kamerou.
	if (!vrstva || vrstva.zaber !== zaber || vrstva.prahy !== prahyPlatna) {
		kresleneSloty.clear();
		for (let u = 1; u < pocet; u++) {
			if (typ[u] !== 1 || (historie && !uzelVHistorii(u))) continue;
			const [x, y] = naObrazovku(px[u], py[u], meritkoZ(u));
			if (x < 0 || y < 0 || x > sirka || y > vyska) continue;
			const prahy = prahyPlatna[u] ??= prahyRustu(u);
			kresliVyhonky(vrstva?.ctx ?? c, u, x, y, kresleneSloty, prahy, vrstva ? c : undefined);
		}
		if (vrstva) { vrstva.zaber = zaber; vrstva.prahy = prahyPlatna; }
	}
	if (vrstva && kresleneSloty.size) {
		c.save();
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.globalAlpha = 1;
		c.drawImage(vrstva.ctx.canvas, 0, 0);
		c.restore();
	}
	if (typeof panelRustu !== 'undefined' && panelRustu) {
		const u = panelRustu.uzel, [x, y] = naObrazovku(px[u], py[u], meritkoZ(u));
		kresliVyhonky(panelRustu.vrstva, u, x, y, null, prahyPlatna[u] ??= prahyRustu(u));
	}
	if (volby.pozadujStrom || (typeof panelRustu !== 'undefined' && panelRustu) || (typeof rostouciStromy !== 'undefined' && rostouciStromy.size)) {
		if (ladeniPrepinace.vetve !== false) kresliStromy(c);
		else if (typeof rostouciStromy !== 'undefined' && rostouciStromy.size) uvolniStromy();
	}
}
function uhelSlotu(cestaUzlu: string, slot: number, slotu: number) {
	const krok = 2 * Math.PI / slotu;
	return hash32(cestaUzlu) / 4294967295 * 2 * Math.PI + slot * krok
		+ (hash32(cestaUzlu + '#' + slot) / 4294967295 - 0.5) * 0.35 * krok;
}
function kmenVyhonku(cestaUzlu: string, slot: number, slotu: number, delka: number) {
	const uhel = uhelSlotu(cestaUzlu, slot, slotu);
	const ohyb = odchylka(cestaUzlu, String(slot)) * 0.18;
	const d = delka * (0.75 + 0.5 * hash32(cestaUzlu + '/' + slot) / 4294967295);
	const dx = d * Math.cos(uhel), dy = d * Math.sin(uhel);
	return { uhel, dx, dy, cx: dx * 0.35, cy: dy * 0.35, cx2: dx * 0.7 - ohyb * dy, cy2: dy * 0.7 + ohyb * dx };
}
function delkaKmene(v: number, prahy: ReturnType<typeof prahyRustu>, rust: number) {
	return 0.22 * Math.min(v, prahy.vetveOd) * rust;
}
// Bézierův kmen leží uvnitř obálky řídicích bodů. Vidlička pokračuje za jeho konec.
function kmenVZaberu(x: number, y: number, k: ReturnType<typeof kmenVyhonku>, vidlicka: number) {
	const okraj = 1.25; // polovina největší šířky tahu kmene
	return x + Math.max(0, k.cx, k.cx2, k.dx + vidlicka) >= -okraj
		&& x + Math.min(0, k.cx, k.cx2, k.dx - vidlicka) <= sirka + okraj
		&& y + Math.max(0, k.cy, k.cy2, k.dy + vidlicka) >= -okraj
		&& y + Math.min(0, k.cy, k.cy2, k.dy - vidlicka) <= vyska + okraj;
}
function kresliVyhonky(c: CanvasRenderingContext2D, u: number, x: number, y: number, sloty: Map<number, number[]> | null, prahy = prahyRustu(u), podklad?: CanvasRenderingContext2D) {
	if (kotvaSbaleni(u) !== u) return;
	const v = pohled.k * prahy.jednotka;
	const t = hladce((v / prahy.vOd - 1) / 0.5);
	if (v <= prahy.vOd * TOLERANCE_PRAHU || t <= 0) return;
	const k1 = kostra[u];
	if (k1 == null) return;
	const n = pocetSlotu(k1), barvy = barvyPoznamky(u), ids = [];
	const delka = delkaKmene(v, prahy, t);
	// Prázdný záběr se plátna nedotkne. První viditelná poznámka připraví vrstvu
	// ve fyzických pixelech podkladu; překryvy se sčítají v obou plátnech stejně.
	if (podklad && !sloty?.size) {
		if (c.canvas.width !== podklad.canvas.width) c.canvas.width = podklad.canvas.width;
		if (c.canvas.height !== podklad.canvas.height) c.canvas.height = podklad.canvas.height;
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.clearRect(0, 0, c.canvas.width, c.canvas.height);
		c.setTransform(dpr, 0, 0, dpr, 0, 0);
		c.globalCompositeOperation = podklad.globalCompositeOperation;
		c.lineCap = podklad.lineCap; c.lineJoin = podklad.lineJoin;
	}
	c.save();
	c.globalAlpha = 1;
	c.lineWidth = Math.max(0.7, Math.min(2.5, delka * 0.045));
	for (let slot = 0; slot < n; slot++) {
		const kmen = kmenVyhonku(cesta[u], slot, n, delka);
		if (!sloty && !kmenVZaberu(x, y, kmen, slot === 16 ? PODIL_VIDLICKY * delka : 0)) continue;
		const bx = x + kmen.dx, by = y + kmen.dy;
		c.beginPath(); c.moveTo(x, y);
		c.bezierCurveTo(x + kmen.cx, y + kmen.cy, x + kmen.cx2, y + kmen.cy2, bx, by);
		if (slot === 16) for (const strana of [-1, 1]) {
			c.moveTo(bx, by);
			c.lineTo(bx + PODIL_VIDLICKY * delka * Math.cos(kmen.uhel + strana * 0.42), by + PODIL_VIDLICKY * delka * Math.sin(kmen.uhel + strana * 0.42));
		}
		c.strokeStyle = barvy[slot];
		c.stroke();
		ids.push(slot);
	}
	c.restore();
	sloty?.set(u, ids);
}
function stromProMapu(u: number, strom: StromPoznamky) {
	if (!bezDetailu.has(u)) return strom;
	const ulozeny = omezeneStromy.get(strom);
	if (ulozeny) return ulozeny;
	if (strom.jenNadpisy && strom.uzly.every(n => n.druh === 'koren' || n.druh === 'nadpis')) {
		omezeneStromy.set(strom, strom);
		return strom;
	}
	// ID je indexem v poli a používá ho kresba, zásah i výběr sekce v panelu.
	const id = new Map<number, number>();
	const uzly: UzelPoznamky[] = [];
	for (const n of strom.uzly) {
		if (n.druh !== 'koren' && n.druh !== 'nadpis') continue;
		id.set(n.id, uzly.length);
		uzly.push({...n, id: uzly.length, rodic: n.rodic < 0 ? -1 : id.get(n.rodic) ?? 0});
	}
	const omezeny = {...strom, jenNadpisy: true, uzly};
	omezeneStromy.set(strom, omezeny);
	return omezeny;
}
async function pozadujStrom(u: number, duvod: 'rust' | 'klik', signal: AbortSignal) {
	const strom = await (volby.pozadujStrom ? volby.pozadujStrom(cesta[u], duvod, signal) : volby.nactiStrom!(cesta[u]));
	return maSeznamDetailu ? stromProMapu(u, strom) : strom;
}
function odhlasKlik() {
	cekajiciKlik?.abort();
	cekajiciKlik = null;
}
function uvolniStromy() {
	for (const r of rostouciStromy.values()) r.ridic.abort();
	rostouciStromy.clear(); kresleneStromy.clear(); popiskyStromu.length = 0;
	volby.pripniStromy?.(poznamka ? [poznamka.cesta] : []);
}
function kresliStromy(c: CanvasRenderingContext2D) {
	kresleneStromy.clear(); popiskyStromu.length = 0;
	if (!maSeznamDetailu) return; // starý export nebo neplatný seznam: obsah jen na výslovný klik
	const kandidati: {u: number; x: number; y: number; vzdalenost: number}[] = [];
	const drzet = new Set<number>();
	const panel = typeof panelRustu !== 'undefined' ? panelRustu : null;
	const cil = panel?.uzel ?? poznamka?.uzel;
	if (volby.platiStrom) for (const [u, r] of rostouciStromy) {
		if (r.strom && u !== cil && !volby.platiStrom(r.strom)) {
			r.ridic.abort();
			rostouciStromy.delete(u);
		}
	}
	for (const u of kresleneSloty.keys()) {
		if (!volby.pozadujStrom && (u !== cil || !panel?.strom)) continue;
		const prahy = prahyPlatna[u]!, v = pohled.k * prahy.jednotka;
		if (v >= prahy.odhlaseni) drzet.add(u);
		if (v < prahy.vetveOd) {
			continue;
		}
		const [x,y] = naObrazovku(px[u], py[u], meritkoZ(u));
		kandidati.push({u, x, y, vzdalenost: u === cil ? -1 : (x - sirka/2)**2 + (y - vyska/2)**2});
	}
	// Mimo kořen neznáme tvar studeného stromu. Zkoumáme jen dostupnou geometrii,
	// včetně stromů, které předchozí záběr uvolnil zpět do LRU.
	const proverene = new Set<number>();
	function pridejMimoPlatno(u: number, nacteny: StromPoznamky) {
		if (kresleneSloty.has(u) || proverene.has(u) || kostra[u] == null) return;
		proverene.add(u);
		if ((historie && !uzelVHistorii(u)) || kotvaSbaleni(u) !== u) return;
		const t = prahyPlatna[u] ??= prahyRustu(u);
		if (pohled.k * t.jednotka <= t.vetveOd) return;
		const [x,y] = naObrazovku(px[u], py[u], meritkoZ(u));
		const strom = stromProMapu(u, nacteny), geometrie = geometrieProRust(u, strom);
		if (panel?.uzel === u) panel.roz = geometrie.roz;
		const prunik = protinaPlatno(c, u, x, y, strom, geometrie, t);
		if (!prunik) return;
		kandidati.push({u, x, y, vzdalenost: u === cil ? -1 : (x - sirka/2)**2 + (y - vyska/2)**2});
		drzet.add(u);
	}
	if (panel?.strom) pridejMimoPlatno(panel.uzel, panel.strom);
	for (const [u,r] of rostouciStromy) if (r.strom) pridejMimoPlatno(u, r.strom);
	if (volby.stromyVPameti) for (const [i,strom] of volby.stromyVPameti()) {
		const u = indexyZdroje[i];
		if (u >= 0) pridejMimoPlatno(u, strom);
	}
	kandidati.sort((a,b) => a.vzdalenost - b.vzdalenost || a.u - b.u);
	const vybrane = kandidati.slice(0, 6);
	const cesty = vybrane.map(b => cesta[b.u]);
	if (poznamka) cesty.push(poznamka.cesta);
	volby.pripniStromy?.(cesty);
	for (const [u, r] of rostouciStromy) {
		r.vybrany = vybrane.some(b => b.u === u);
		if (drzet.has(u) && (!r.hotovo || r.vybrany)) continue;
		r.ridic.abort(); rostouciStromy.delete(u);
	}
	for (const {u,x,y} of vybrane) {
		if (!kresleneSloty.has(u) && panel?.uzel !== u) kresliVyhonky(c, u, x, y, null, prahyPlatna[u]);
		const r = rostouciStromy.get(u);
		if (!r) {
			const novy: RostouciStrom = {ridic: new AbortController(), hotovo: false, vybrany: true};
			rostouciStromy.set(u, novy);
			if (panel?.uzel === u && panel.strom) {
				pouzijStromProRust(u, novy, panel.strom);
				if (kresliVetveStromu(panel.vrstva, u, x, y, panel.strom, novy.roz!)) kresleneStromy.add(u);
				continue;
			}
			void pozadujStrom(u, 'rust', novy.ridic.signal).then(strom => {
				if (novy.ridic.signal.aborted) return;
				if (novy.vybrany) pouzijStromProRust(u, novy, strom);
				else rostouciStromy.delete(u);
			}, () => { novy.hotovo = true; });
		} else if (r.strom && r.roz && kresliVetveStromu(panel?.uzel === u ? panel.vrstva : c, u, x, y, r.strom, r.roz)) kresleneStromy.add(u);
	}
}
function geometrieProRust(u: number, strom: StromPoznamky): GeometrieRustu {
	const slotu = pocetSlotu(kostra[u]!);
	const ulozena = geometrieRustu.get(strom);
	if (ulozena?.cesta === cesta[u] && ulozena.slotu === slotu) return ulozena;
	const roz = rozlozRust(strom, Array.from({length: slotu}, (_, j) => uhelSlotu(cesta[u], j, slotu)));
	const nova = {cesta: cesta[u], slotu, roz};
	geometrieRustu.set(strom, nova);
	return nova;
}
// Kmen má nad prahem pevnou délku. Pokračování roste od jeho konce a text má rozměry v CSS pixelech.
function obalStromu(c: CanvasRenderingContext2D, u: number, strom: StromPoznamky, {slotu, roz}: GeometrieRustu) {
	const kmene = Array.from({length: slotu}, (_, j) => kmenVyhonku(cesta[u], j, slotu, 1));
	let kx0 = 0, kx1 = 0, ky0 = 0, ky1 = 0, nejkratsi = Infinity;
	for (const [j,k] of kmene.entries()) {
		const vidlicka = j === 16 ? PODIL_VIDLICKY : 0;
		kx0 = Math.min(kx0,k.cx,k.cx2,k.dx-vidlicka); kx1 = Math.max(kx1,k.cx,k.cx2,k.dx+vidlicka);
		ky0 = Math.min(ky0,k.cy,k.cy2,k.dy-vidlicka); ky1 = Math.max(ky1,k.cy,k.cy2,k.dy+vidlicka);
		nejkratsi = Math.min(nejkratsi, Math.hypot(k.dx,k.dy));
	}
	let x0 = 0, x1 = 0, y0 = 0, y1 = 0, vlevo = 1.25, vpravo = 1.25, maVetve = false;
	const hlavni: {uzel: UzelPoznamky; text: string; sirka: number; vlevo: boolean}[] = [];
	c.save();
	for (const uzel of strom.uzly) {
		const j = uzel.id;
		if (!roz.hloubka[j]) continue;
		maVetve = true;
		const rodic = roz.rodice[j], slot = Math.min(slotu-1, Math.max(0, uzel.vetev));
		const v = rozsahDendritu(rodic < 0 ? 0 : roz.x[rodic], rodic < 0 ? 0 : roz.y[rodic],
			rodic < 0 ? kmene[slot].uhel : roz.uhel[rodic], roz.x[j], roz.y[j], roz.uhel[j], strom.cesta+'#'+j);
		x0 = Math.min(x0,v.x0); x1 = Math.max(x1,v.x1); y0 = Math.min(y0,v.y0); y1 = Math.max(y1,v.y1);
		const nadpis = uzel.druh === 'nadpis';
		c.font = nadpis ? '600 18px system-ui, sans-serif' : (uzel.druh === 'veta' ? 11.4 : 13.5) + 'px system-ui, sans-serif';
		const text = nadpis && strom.jenNadpisy ? volby.textNadpisu?.(cesta[u], uzel) ?? uzel.text : textPopisku(uzel);
		const w = Math.max(c.measureText(text).width, volby.nahled && uzel.obrazek ? SIRKA_NAHLEDU : 0), doleva = Math.cos(roz.uhel[j]) < 0;
		if (nadpis && roz.hloubka[j] === 1) {
			const cely = strom.jenNadpisy ? text : uzel.text;
			hlavni.push({uzel, text: cely, sirka: cely === text ? w : c.measureText(cely).width, vlevo: doleva});
		}
		if (doleva) vlevo = Math.max(vlevo,w+3);
		else vpravo = Math.max(vpravo,w+3);
	}
	c.restore();
	return {kx0,kx1,ky0,ky1,nejkratsi,x0,x1,y0,y1,vlevo,vpravo,hlavni,maVetve};
}
// Jen zalomení hlavních nadpisů závisí na šířce telefonu. Při posunu a zoomu se nemění.
function okrajeNaTelefonu(c: CanvasRenderingContext2D, obal: ReturnType<typeof obalStromu>, mez: number) {
	let {vlevo, vpravo} = obal, dole = 2;
	c.save();
	c.font = '600 13px system-ui, sans-serif';
	for (const h of obal.hlavni) {
		let w = h.sirka;
		if (w > mez) {
			if (c.measureText(h.text).width > mez) {
				const z = zalomNadpis(c, h.uzel, h.text, mez);
				dole = Math.max(dole, 2 + (z.radky.length-1)*15);
				w = z.sirka;
			} else w = mez;
		}
		if (h.vlevo) vlevo = Math.max(vlevo,w+3);
		else vpravo = Math.max(vpravo,w+3);
	}
	c.restore();
	return {mez, vlevo, vpravo, dole};
}
function protinaPlatno(c: CanvasRenderingContext2D, u: number, x: number, y: number, strom: StromPoznamky,
	geometrie: GeometrieRustu, prahy: ReturnType<typeof prahyRustu>) {
	const o = geometrie.obal ??= obalStromu(c, u, strom, geometrie);
	if (!o.maVetve) return false;
	const v = pohled.k * prahy.jednotka, d = delkaKmene(v, prahy, 1);
	const rust = hladce((v - prahy.vetveOd) / (prahy.vetvePlne - prahy.vetveOd));
	const r = rust * (DOSAH_VETVI * v - d * o.nejkratsi), text = ladeniPrepinace.popisky;
	let vlevo = text ? o.vlevo : 1.25, vpravo = text ? o.vpravo : 1.25, dole = 2;
	if (text && uzkaPlochaTelefonu()) {
		const mez = sirka - 8;
		if (geometrie.telefon?.mez !== mez) geometrie.telefon = okrajeNaTelefonu(c, o, mez);
		({vlevo, vpravo, dole} = geometrie.telefon);
	}
	const nahore = volby.nahled ? VYSKA_NAHLEDU : 18;
	return x + d*o.kx1 + r*o.x1 + vpravo >= 0
		&& x + d*o.kx0 + r*o.x0 - vlevo <= sirka
		&& y + d*o.ky1 + r*o.y1 + dole >= 0
		&& y + d*o.ky0 + r*o.y0 - (text ? nahore : 1.25) <= vyska;
}
function pouzijStromProRust(u: number, r: RostouciStrom, strom: StromPoznamky) {
	r.roz = geometrieProRust(u, strom).roz;
	r.strom = strom;
	r.hotovo = true;
	zneplatniStatiku();
}
// Segmenty téže polylinie, kterou právě vydal kresliDendrit. ID v D16
// vyžaduje průnik s plátnem i u stromu, jehož uzel leží na okraji.
function viditelnyDendrit(kusu: number) {
	for (let j = 1; j <= kusu; j++) {
		const x = dendrit.x[j-1], y = dendrit.y[j-1];
		const dx = dendrit.x[j]-x, dy = dendrit.y[j]-y;
		if (x >= 0 && x <= sirka && y >= 0 && y <= vyska) return true;
		if ((dx === 0 && (x < 0 || x > sirka)) || (dy === 0 && (y < 0 || y > vyska))) continue;
		const tx0 = dx ? -x / dx : -Infinity, tx1 = dx ? (sirka-x) / dx : Infinity;
		const ty0 = dy ? -y / dy : -Infinity, ty1 = dy ? (vyska-y) / dy : Infinity;
		if (Math.max(0, Math.min(tx0,tx1), Math.min(ty0,ty1)) <= Math.min(1, Math.max(tx0,tx1), Math.max(ty0,ty1))) return true;
	}
	return false;
}
type DotazVetve = {x: number; y: number; vzdalenost2: number; uzel: number; vetev: number};
function vzdalenostUsecky2(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
	const dx = bx - ax, dy = by - ay;
	const t = Math.max(0, Math.min(1, ((x-ax)*dx + (y-ay)*dy) / (dx*dx + dy*dy || 1)));
	return (x-ax-t*dx)**2 + (y-ay-t*dy)**2;
}
// Zalomení při 13 px přepočítáme jen při změně textu nebo šířky.
function zalomNadpis(c: CanvasRenderingContext2D, uzel: UzelPoznamky, text: string, mez: number) {
	const ulozeny = zalomeneNadpisy.get(uzel);
	if (ulozeny && ulozeny.mez === mez && ulozeny.text === text) return ulozeny;
	const radky: string[] = [];
	let radek = '';
	for (const znak of text) {
		while (radek && c.measureText(radek + znak).width > mez) {
			const mezera = radek.lastIndexOf(' ');
			const konec = mezera < 0 ? radek.length : mezera + 1;
			radky.push(radek.slice(0, konec));
			radek = radek.slice(konec);
		}
		radek += znak;
	}
	radky.push(radek);
	const zalomeni = {text, mez, radky, sirka: radky.reduce((max, r) => Math.max(max, c.measureText(r).width), 0)};
	zalomeneNadpisy.set(uzel, zalomeni);
	return zalomeni;
}
function meritkoVetve(v: number, kmen: {dx: number; dy: number}, rust: number) {
	return rust * (DOSAH_VETVI * v - Math.hypot(kmen.dx, kmen.dy));
}
function polohaVetvePanelu(u: number, uzel: UzelPoznamky, roz: ReturnType<typeof rozlozRust>, prahy: ReturnType<typeof prahyRustu>, k: number) {
	const [x, y] = naObrazovku(px[u], py[u], meritkoZ(u));
	if (!roz.hloubka[uzel.id]) return { x, y, dx: 0, dy: 0 };
	const v = k * prahy.jednotka;
	if (v <= prahy.vetveOd || (uzel.druh === 'veta' && v < prahy.vety)) return null;
	const n = pocetSlotu(kostra[u]!);
	const kmen = kmenVyhonku(cesta[u], sevri(uzel.vetev, 0, n - 1), n, delkaKmene(v, prahy, 1));
	const rust = hladce((v - prahy.vetveOd) / (prahy.vetvePlne - prahy.vetveOd));
	const r = meritkoVetve(v, kmen, rust), dx = kmen.dx + r * roz.x[uzel.id], dy = kmen.dy + r * roz.y[uzel.id];
	return { x: x + dx, y: y + dy, dx, dy };
}
function kresliVetveStromu(c: CanvasRenderingContext2D, u: number, x: number, y: number, strom: StromPoznamky, roz: ReturnType<typeof rozlozRust>, dotaz?: DotazVetve) {
	const prahy = prahyPlatna[u]!, v = pohled.k * prahy.jednotka;
	const rust = hladce((v - prahy.vetveOd) / (prahy.vetvePlne - prahy.vetveOd));
	if (rust <= 0) return false;
	const n = pocetSlotu(kostra[u]!), delka = delkaKmene(v, prahy, 1);
	const kmene = Array.from({length:n}, (_,s) => kmenVyhonku(cesta[u], s, n, delka));
	const barvy = barvyPoznamky(u);
	let kresleno = false;
	const telefon = uzkaPlochaTelefonu();
	// Příloha má vlastní bod s náhledem nebo ikonou. V popisku rodiče ponech okolní text.
	const geometrie = volby.nahled && panelRustu?.uzel === u && !dotaz ? geometrieProRust(u, strom) : null;
	if (geometrie && !geometrie.obrazky) {
		const obrazky = new Map<number, Set<string>>();
		for (const b of strom.uzly) if (b.obrazek) {
			if (!obrazky.has(b.rodic)) obrazky.set(b.rodic, new Set());
			obrazky.get(b.rodic)!.add(b.obrazek);
		}
		geometrie.obrazky = obrazky;
	}
	if (!dotaz) c.save();
	for (const uzel of strom.uzly) {
		const j = uzel.id, rodic = roz.rodice[j];
		if (!roz.hloubka[j] || (uzel.druh === 'veta' && v < prahy.vety)) continue;
		const slot = Math.min(n - 1, Math.max(0, uzel.vetev)), kmen = kmene[slot];
		const r = meritkoVetve(v, kmen, rust);
		const kx = x + kmen.dx, ky = y + kmen.dy;
		const ax = kx + (rodic < 0 ? 0 : r * roz.x[rodic]), ay = ky + (rodic < 0 ? 0 : r * roz.y[rodic]);
		const bx = kx + r * roz.x[j], by = ky + r * roz.y[j];
		const smer = rodic < 0 ? kmen.uhel : roz.uhel[rodic];
		const barva = barvy[slot];
		if (dotaz) {
			const kusu = bodyDendritu(dendrit, ax, ay, smer, bx, by, roz.uhel[j], strom.cesta+'#'+j);
			for (let i = 1; i <= kusu; i++) {
				const d2 = vzdalenostUsecky2(dotaz.x, dotaz.y, dendrit.x[i-1], dendrit.y[i-1], dendrit.x[i], dendrit.y[i]);
				if (d2 < dotaz.vzdalenost2) { dotaz.vzdalenost2 = d2; dotaz.uzel = u; dotaz.vetev = j; }
			}
			continue;
		} else {
			const kusu = kresliDendrit(c, dendrit, ax, ay, smer, bx, by, roz.uhel[j], 2.2, 1.8 / Math.sqrt(roz.hloubka[j]), barva, rust, 1, strom.cesta+'#'+j);
			kresleno ||= viditelnyDendrit(kusu);
		}
		if (!ladeniPrepinace.popisky) continue;
		const nadpis = uzel.druh === 'nadpis', veta = uzel.druh === 'veta';
		const alfa = nadpis ? hladce((v-prahy.nadpisyOd)/(prahy.nadpisyPlne-prahy.nadpisyOd)) : Number(v >= (veta ? prahy.vety : prahy.odrazky));
		if (!alfa || popiskyStromu.length >= rozpocetPopisku()) continue;
		let velikost = nadpis ? 18 : veta ? 11.4 : 13.5;
		c.font = (nadpis ? '600 ' : '') + velikost + 'px system-ui, sans-serif';
		const hlavniNaTelefonu = telefon && nadpis && roz.hloubka[j] === 1;
		const vlevo = Math.cos(roz.uhel[j]) < 0;
		const obrazek = uzel.druh === 'priloha' && uzel.ikona === 'obrazek' && volby.nahled;
		if ((vlevo ? bx < 0 : bx > sirka) || by - (obrazek ? VYSKA_NAHLEDU : velikost) > vyska || (!hlavniNaTelefonu && by + 2 < 0)) continue;
		const nahled = obrazek && obrazek(strom, uzel, zneplatniStatiku);
		let popisek = uzel;
		const obrazky = geometrie?.obrazky?.get(veta ? uzel.rodic : j);
		if (obrazky && uzel.text.includes('![[')) {
			const mimoKod = nahradKod(uzel.text, ' ');
			const bezVlozeni = uzel.text.replace(VLOZENI_WIKI, (zapis, cil: string, i: number) =>
				mimoKod[i] === '!' && obrazky.has(cil.trim()) ? '' : zapis).trim();
			popisek = {...uzel, text: bezVlozeni};
		}
		const text = nadpis && strom.jenNadpisy ? volby.textNadpisu?.(cesta[u], uzel) ?? uzel.text
			: hlavniNaTelefonu ? popisek.text : textPopisku(popisek);
		if (!text && !nahled) continue;
		let w = nahled ? SIRKA_NAHLEDU : c.measureText(text).width;
		let radky: string[] | undefined;
		if (hlavniNaTelefonu && w > sirka - 8) {
			do {
				velikost = Math.max(13, Math.min(velikost - 1, Math.floor(velikost * (sirka - 8) / w)));
				c.font = '600 ' + velikost + 'px system-ui, sans-serif';
				w = c.measureText(text).width;
			} while (w > sirka - 8 && velikost > 13);
			if (w > sirka - 8) {
				const zalomeni = zalomNadpis(c, uzel, text, sirka - 8);
				radky = zalomeni.radky;
				w = zalomeni.sirka;
			}
		}
		const x0 = vlevo ? bx-w-3 : bx+3, x1 = x0+w;
		const krokRadku = velikost + 2;
		const y1 = by+2 + (radky ? (radky.length - 1) * krokRadku : 0);
		const y0 = nahled ? y1 - VYSKA_NAHLEDU : by - velikost;
		if (x1 < 0 || x0 > sirka || y1 < 0 || y0 > vyska) continue;
		if (popiskyStromu.some(b => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0)) continue;
		kresleno = true;
		popiskyStromu.push({x0,x1,y0,y1,u,j});
		c.globalAlpha = alfa; c.fillStyle = barva; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
		if (nahled) {
			const k = Math.min(w / nahled.width, (y1-y0) / nahled.height);
			const sw = k * nahled.width, sh = k * nahled.height;
			c.drawImage(nahled, x0+(w-sw)/2, y0+(y1-y0-sh)/2, sw, sh);
		}
		else if (radky) radky.forEach((radek, i) => c.fillText(radek, x0, by + i * krokRadku));
		else c.fillText(text,x0,by);
	}
	if (!dotaz) c.restore();
	return kresleno;
}
function klikNaRostouciVetev(x: number, y: number, zasazenyUzel: number) {
	for (const b of popiskyStromu) {
		if ((zasazenyUzel < 0 || b.u === zasazenyUzel) && x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) {
			otevriPanelPoznamky(b.u, b.j);
			return true;
		}
	}
	const dotaz: DotazVetve = {x, y, vzdalenost2: 8**2, uzel: -1, vetev: -1};
	for (const u of kresleneStromy) {
		if (zasazenyUzel >= 0 && u !== zasazenyUzel) continue;
		const r = rostouciStromy.get(u);
		if (!r?.strom || !r.roz) continue;
		const [sx, sy] = naObrazovku(px[u], py[u], meritkoZ(u));
		kresliVetveStromu(ctx, u, sx, sy, r.strom, r.roz, dotaz);
	}
	if (dotaz.uzel >= 0) {
		otevriPanelPoznamky(dotaz.uzel, dotaz.vetev);
		return true;
	}
	// Kmen je vidět i před stažením stromu. Konkrétní ID jeho nadpisu zná až odpověď na klik.
	let trefa: {u: number; slot: number} | null = null;
	const slotyProZasah = new Map(kresleneSloty);
	for (const [u, r] of rostouciStromy) {
		if (r.vybrany && !slotyProZasah.has(u)) slotyProZasah.set(u, Array.from({length: pocetSlotu(kostra[u]!)}, (_, i) => i));
	}
	for (const [u, sloty] of slotyProZasah) {
		if (zasazenyUzel >= 0 && u !== zasazenyUzel) continue;
		const [sx, sy] = naObrazovku(px[u], py[u], meritkoZ(u));
		const t = prahyPlatna[u]!, v = pohled.k * t.jednotka;
		const delka = delkaKmene(v, t, hladce((v / t.vOd - 1) / 0.5));
		const vzdalenost = Math.hypot(x-sx, y-sy);
		if (vzdalenost < 14 || vzdalenost > 1.6*delka + 8) continue;
		for (const slot of sloty) {
			const b = kmenVyhonku(cesta[u], slot, sloty.length, delka);
			const kroku = Math.max(6, Math.ceil(Math.sqrt(delka)));
			let ax = sx, ay = sy;
			for (let i = 1; i <= kroku; i++) {
				const f = i/kroku, g = 1-f;
				const bx = sx + 3*g*g*f*b.cx + 3*g*f*f*b.cx2 + f*f*f*b.dx;
				const by = sy + 3*g*g*f*b.cy + 3*g*f*f*b.cy2 + f*f*f*b.dy;
				const d2 = vzdalenostUsecky2(x,y,ax,ay,bx,by);
				if (d2 < dotaz.vzdalenost2) { dotaz.vzdalenost2 = d2; trefa = {u,slot}; }
				ax = bx; ay = by;
			}
		}
	}
	if (!trefa) return false;
	otevriPanelPoznamky(trefa.u, -1, trefa.slot);
	return true;
}
function mimoObrazovku(i: number) {
	// podstrom leží mezi průměty svého těžiště pro krajní z; pryč je, až když jsou obě koule s rezervou mimo plátno
	const sMin = meritko(podZmin[i]), sMax = meritko(podZmax[i]);
	const [x1, y1] = naObrazovku(podCx[i], podCy[i], sMin), [x2, y2] = naObrazovku(podCx[i], podCy[i], sMax);
	const r = podR[i] * pohled.k * sMax + 80;
	return Math.max(x1, x2) + r < 0 || Math.max(y1, y2) + r < 0 || Math.min(x1, x2) - r > sirka || Math.min(y1, y2) - r > vyska;
}
function polomerBodu(i: number, zoomPevny?: number) {
	const zoom = zoomPevny || Math.pow(pohled.k / kFit, 0.22);
	if (typ[i] !== 0) return Math.min(7, Math.max(1.6, 2.1 * zoom)) * (typ[i] === 2 ? 0.72 : 1);
	return Math.min(30, Math.max(3.2, (2.4 + Math.sqrt(vaha[i]) * 0.42) * zoom));
}
function projdiPodstrom(i: number, alfa: number) {
	if (typeof historie !== 'undefined' && historie && !uzelVHistorii(i) || alfa < 0.01 || mimoObrazovku(i)) return;
	const s = meritkoZ(i), jas = jasZ(i), rozmazani = urovenRozmazani(i);
	const [sx, sy] = naObrazovku(px[i], py[i], s);
	const r = polomerBodu(i) * s;
	const c = sctx;
	if (alfa > 0.5) individualni[i] = 1;
	viditelne.push({ id: i, x: sx, y: sy, r, alfa });
	if (typ[i] !== 0) { kresliZari(c, sx, sy, r * 2.6, barvaRgb[i], barva[i], true, alfa * 0.85 * jas, rozmazani); return; }
	kresliZari(c, sx, sy, r * 2.2, barvaRgb[i], barva[i], true, alfa * jas, rozmazani);
	if (i !== 0 && sbalene.has(cesta[i])) { kresliSbalenou(c, sx, sy, r, i, alfa * jas); return; }
	const t = hladce((rozestup[i] * pohled.k * s - PRAH_ROZESTUPU * 0.55) / (PRAH_ROZESTUPU * 0.9));
	if (t < 1) kresliChomac(c, i, alfa * (1 - t));
	if (t <= 0) return;
	const listy = [];
	for (const d of potomciKresleni[i]) {
		if (typeof historie !== 'undefined' && historie && !uzelVHistorii(d)) continue;
		if (typ[d] !== 0) { listy.push(d); continue; }
		if (!mimoObrazovku(d)) kresliVetev(c, i, d, alfa * t);
		projdiPodstrom(d, alfa * t);
	}
	if (listy.length) kresliListy(c, i, listy, alfa * t);
}
// Listy jedné složky mají stejnou barvu, šířku i průhlednost, takže stopky i body jdou do jedné cesty:
// tisíce samostatných tahů byly to, co v přehledu stálo stovky milisekund. Hloubku (měřítko, jas, rozostření) berou po složce.
function kresliListy(c: CanvasRenderingContext2D, slozka: number, listy: number[], alfa: number) {
	const sSlozky = meritkoZ(slozka), jas = jasZ(slozka), rozmazani = urovenRozmazani(slozka);
	const [ax, ay] = naObrazovku(px[slozka], py[slozka], sSlozky);
	const rZakl = polomerBodu(listy[0]);
	const okraj = 20;
	const ua = slozka === 0 ? null : smer[slozka];
	const stopky = new Path2D(), body = new Path2D();
	let naPlatne = 0, rSoucet = 0;
	for (const d of listy) {
		const s = meritkoZ(d), [bx, by] = naObrazovku(px[d], py[d], s), r = rZakl * s;
		if (bx < -okraj || by < -okraj || bx > sirka + okraj || by > vyska + okraj) continue;
		naPlatne++; rSoucet += r;
		if (alfa > 0.5) individualni[d] = 1;
		viditelne.push({ id: d, x: bx, y: by, r, alfa });
		pridejStopku(stopky, ax, ay, ua, bx, by, smer[d]);
		body.moveTo(bx + r * 0.75, by);
		body.arc(bx, by, r * 0.75, 0, Math.PI * 2);
	}
	if (!naPlatne) return;
	const r = rSoucet / naPlatne, rgb = barvaRgb[listy[0]];
	// stopka listu slábne s velikostí svazku, jinak 300 stopek v aditivním režimu splyne do bílého klínu
	c.globalAlpha = alfa * jas * 0.3 * Math.min(1, 5 / Math.sqrt(listy.length));
	c.strokeStyle = barva[listy[0]];
	c.lineWidth = Math.min(28, Math.max(0.5, tloustka[listy[0]] * pohled.k * sSlozky));
	c.stroke(stopky);
	if (r * 2.6 < 7) {
		// malé body: jádro jako jedna výplň, měkká záře dvěma širšími tahy místo spritu na každý list; daleko širší a slabší
		const rozptyl = 1 + (1 - jas) * 1.2;
		c.strokeStyle = barva[listy[0]];
		c.globalAlpha = alfa * jas * 0.05; c.lineWidth = r * 3.2 * rozptyl; c.stroke(body);
		c.globalAlpha = alfa * jas * 0.14; c.lineWidth = r * 1.3 * rozptyl; c.stroke(body);
		c.globalAlpha = alfa * jas * (rozmazani >= 2 ? 0.55 : 0.75);
		c.fillStyle = rgbNaCss(rgb.map((v) => Math.round(v + (255 - v) * 0.5)), 1);
		c.fill(body);
		return;
	}
	for (const d of listy) {
		const s = meritkoZ(d), [bx, by] = naObrazovku(px[d], py[d], s);
		if (bx < -okraj || by < -okraj || bx > sirka + okraj || by > vyska + okraj) continue;
		kresliZari(c, bx, by, rZakl * s * 2.6, rgb, barva[d], true, alfa * 0.85 * jas, rozmazani);
	}
}
// stopka listu od bodu složky; cil = Path2D (svazek listů) nebo kontext (jedna podsvícená stopka ve výběru)
function pridejStopku(cil: CanvasPath, ax: number, ay: number, ua: number | null, bx: number, by: number, ub: number) {
	const delka = Math.hypot(bx - ax, by - ay);
	const u0 = ua === null ? Math.atan2(by - ay, bx - ax) : ua;
	cil.moveTo(ax, ay);
	cil.bezierCurveTo(ax + Math.cos(u0) * delka * 0.38, ay + Math.sin(u0) * delka * 0.38, bx - Math.cos(ub) * delka * 0.3, by - Math.sin(ub) * delka * 0.3, bx, by);
}
function kresliChomac(c: CanvasRenderingContext2D, i: number, alfa: number) {
	if (potomci[i].length === 0) return;
	const s = meritkoZ(i), jas = jasZ(i);
	const [cx, cy] = naObrazovku(podCx[i], podCy[i], s);
	const r = Math.min(70, Math.max(5, podR[i] * pohled.k * s * 1.15 + 3));
	const sila = Math.min(0.9, 0.3 + Math.log2(vaha[i] + 1) / 11) * jas;
	kresliZari(c, cx, cy, r, barvaRgb[i], barva[i], false, alfa * sila);
	// tah od bodu složky k těžišti podstromu, ať je vidět směr růstu
	const [sx, sy] = naObrazovku(px[i], py[i], s);
	const d = Math.hypot(cx - sx, cy - sy);
	if (d > 4) {
		c.globalAlpha = alfa * sila * 0.45;
		c.strokeStyle = barva[i];
		c.lineWidth = Math.max(1, Math.min(r * 0.6, tloustka[i] * pohled.k * s * 0.8));
		c.beginPath(); c.moveTo(sx, sy); c.lineTo(cx, cy); c.stroke();
	}
}
function kresliSbalenou(c: CanvasRenderingContext2D, sx: number, sy: number, r: number, i: number, alfa: number) {
	kresliChomac(c, i, alfa * 0.35);
	c.globalAlpha = alfa * 0.9;
	c.strokeStyle = barva[i];
	c.lineWidth = 1.5;
	const rr = r + 4;
	c.beginPath(); c.arc(sx, sy, rr, 0, Math.PI * 2); c.stroke();
	c.beginPath(); c.moveTo(sx - rr * 0.5, sy); c.lineTo(sx + rr * 0.5, sy); c.moveTo(sx, sy - rr * 0.5); c.lineTo(sx, sy + rr * 0.5); c.stroke();
}
// Větev jako dendrit: zúžený tah podél bezierovy křivky, která se po délce zvlní (amplituda roste s délkou, na koncích
// mizí; tvar drží hash cesty, takže se mezi načteními nemění). Vzdálené větve jsou slabší a s širším, měkčím okrajem.
// Kreslení dendritu je sdílené s Note map (kresliDendrit v poznamka/kresleni2d.ts); tady jen body, směry a tloušťky uzlů vaultu.
function kresliVetev(c: CanvasRenderingContext2D, a: number, b: number, alfa: number) {
	const sa = meritkoZ(a), sb = meritkoZ(b), jas = jasZ(b);
	const [ax, ay] = naObrazovku(px[a], py[a], sa);
	const [bx, by] = naObrazovku(px[b], py[b], sb);
	kresliDendrit(c, dendrit, ax, ay, a === 0 ? null : smer[a], bx, by, smer[b], tloustka[a] * pohled.k * sa, tloustka[b] * pohled.k * sb, barva[b], alfa, jas, cesta[b]);
}

// --- závislosti mezi viditelnými uzly ---
function viditelnyPredek(i: number) {
	if (!kotva) {
		kotva = new Int32Array(pocet).fill(-1);
		for (let n = 0; n < pocet; n++) {
			if (kotva[n] >= 0) continue;
			const retez = [];
			let a = n;
			while (a >= 0 && !individualni[a] && kotva[a] < 0) { retez.push(a); a = rodic[a]; }
			const cil = a < 0 ? 0 : (individualni[a] ? a : kotva[a]);
			for (const z of retez) kotva[z] = cil;
			if (kotva[n] < 0) kotva[n] = cil;
		}
	}
	return kotva[i];
}
function spocitejZavislosti(): { krivky: [number, number][]; maxPocet: number } {
 const stav = [hloubkaZapnuta, natazeni, otoceno, ...sbalene].join('|');
 const interval = intervalKotev(stav, potomciKresleni, pohled.k, () => {
  const vetve: number[][] = [];
  function projdi(i: number, faktory: number[]) {
   if (!potomciKresleni[i].length) return;
   const dalsi = [...faktory, sbalene.has(cesta[i]) && i !== 0 ? 0 : rozestup[i] * meritkoZ(i) / PRAH_ROZESTUPU];
   vetve.push(dalsi);
   for (const d of potomciKresleni[i]) projdi(d, dalsi);
  }
  projdi(0, []); return vetve;
 });
 const klic = stav + '|' + interval + '|' + (historie ? odhaleno(historie.osa, historie.cas) : -1);
 if (zavislostiCache && klicKotev === klic && vazbyKotev === vazby) return zavislostiCache;
 klicKotev = klic; vazbyKotev = vazby;
 // Sémantické kotvy jsou nezávislé na ořezu stromu pro kreslení. Posun nesmí přesměrovat vazbu na jiného předka.
 const predci = new Int32Array(pocet), odhalene = new Uint8Array(pocet);
 function projdi(i: number, alfa: number, predek: number) {
  odhalene[i] = uzelVHistorii(i) ? 1 : 0;
  const kotva = odhalene[i] && alfa > 0.5 ? i : predek;
  predci[i] = kotva;
  const t = sbalene.has(cesta[i]) && i !== 0 ? 0 : hladce((rozestup[i] * pohled.k * meritkoZ(i) - PRAH_ROZESTUPU * 0.55) / (PRAH_ROZESTUPU * 0.9));
  for (const d of potomciKresleni[i]) projdi(d, alfa * t, kotva);
 }
 projdi(0, 1, 0);
 const krivky = agregaceVazeb.nacti(vazby, predci, odhalene);
 return zavislostiCache = { krivky, maxPocet: krivky.length ? krivky[0][1] : 1 };
}
function krivkaMezi(ax: number, ay: number, bx: number, by: number, sul: number | string) {
	const mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay;
	const vychylka = 0.18 * odchylka(String(sul), 'oblouk') + (odchylka(String(sul), 'strana') > 0 ? 0.12 : -0.12);
	return [mx - dy * vychylka, my + dx * vychylka];
}
function kresliZavislosti(c: CanvasRenderingContext2D) {
 zavislostiCache = spocitejZavislosti();
 const { krivky, maxPocet } = zavislostiCache;
 if (podkladZavislosti2d !== zavislostiCache) {
  podkladZavislosti2d = zavislostiCache;
  paryZavislosti2d = pripravPary2d(krivky, pocet);
  silyZavislosti2d = new Float64Array(krivky.length); ohybyZavislosti2d = new Float64Array(krivky.length);
  for (let i = 0; i < krivky.length; i++) {
   silyZavislosti2d[i] = Math.log2(paryZavislosti2d.pocty[i] + 1) / Math.log2(maxPocet + 1);
   const sul = String(krivky[i][0]);
   ohybyZavislosti2d[i] = 0.18 * odchylka(sul, 'oblouk') + (odchylka(sul, 'strana') > 0 ? 0.12 : -0.12);
  }
  zaberZavislosti2d = '';
 }
 const pary = paryZavislosti2d!;
 const zaber = [pohled.x, pohled.y, pohled.k, sirka, vyska, hustotaVazeb].join('|');
 if (zaberZavislosti2d !== zaber) {
  const cx = sirka / 2, cy = vyska / 2;
  for (let i = 0; i < pary.konce.length; i++) {
   const uzel = pary.konce[i], s = meritkoZ(uzel);
   pary.x[i] = cx + (px[uzel] * pohled.k + pohled.x - cx) * s;
   pary.y[i] = cy + (py[uzel] * pohled.k + pohled.y - cy) * s;
  }
  pary.vyber(hustotaVazeb, sirka, vyska);
  zaberZavislosti2d = zaber;
 }
 c.strokeStyle = PALETY[paletaIdx].vazba;
 c.lineCap = 'round';
 for (let poradi = 0; poradi < pary.n; poradi++) {
  const i = pary.vybrane[poradi], a = pary.a[i], b = pary.b[i];
  const ax = pary.x[a], ay = pary.y[a], bx = pary.x[b], by = pary.y[b];
  const sila = silyZavislosti2d[i], ohyb = ohybyZavislosti2d[i];
  c.globalAlpha = 0.05 + 0.3 * sila;
  c.lineWidth = 0.6 + 2.4 * sila;
  const cx = (ax + bx) / 2 - (by - ay) * ohyb, cy = (ay + by) / 2 + (bx - ax) * ohyb;
  c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(cx, cy, bx, by); c.stroke();
  if (sila > 0.5) {
   c.globalAlpha = 0.06 * sila;
   c.lineWidth = (0.6 + 2.4 * sila) * 3;
   c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(cx, cy, bx, by); c.stroke();
  }
 }
 prvek('zavislosti-info').textContent = texty.vazbyPocet(pary.n, pary.celkem);
}

// --- popisky s kolizní mřížkou a rozpočtem ---
// Přehled: nanejvýš ~70 popisků na desktopu 1440×900 a ~30 na telefonu 390×844 (úměrně ploše), s přiblížením rozpočet roste
// až ke stropu MAX_POPISKU, kde zbývá jen kolizní mřížka (detail = chování k4).
const ROZPOCET_POPISKU = { zaklad: 16, naPx: 1 / 24000, min: 30, max: 80, rustSZoomem: 1.5 };
const PREHLED_DO = 2.5;                        // násobek kFit, do kterého platí přehledová pravidla (stejný název jen jednou na hlavní větev)
const POPISEK_OD = 0.7, POPISEK_PLNY = 0.8;    // alfa uzlu, od které se popisek objeví (hned aspoň na 70 %) a od které je v plné barvě: krátké prolnutí, žádné šedé popisky
const ODSTUP_POPISKU_VETVE = 1.5, ODSTUP_POPISKU_NOUZE = 4;  // popisek hlavní větve nejdál tolikrát svou výšku od uzlu; když to nejde, dál podél kmene větve ven (nikdy napříč)
// list je kandidát na popisek, až když se sourozenci na obrazovce rozestoupí o víc než ROZESTUP_POPISKU_LISTU px; volné soubory
// v kořeni navíc až nad POPISKY_LISTU_KORENE_OD × kFit. Totéž pravidlo čte let po hledání (kPopiskuListu), ať cíl popisek dostane.
const ROZESTUP_POPISKU_LISTU = 34, POPISKY_LISTU_KORENE_OD = 2.5;
function popisekListuPri(i: number, k: number) {
	const r = rodic[i];
	return rozestup[r] * k > ROZESTUP_POPISKU_LISTU && (r !== 0 || k > kFit * POPISKY_LISTU_KORENE_OD);
}
// nejmenší měřítko, při kterém popisekListuPri list pustí; 1 % nad hranou, protože pravidlo je ostrá nerovnost
function kPopiskuListu(i: number) {
	const r = rodic[i];
	return Math.max(ROZESTUP_POPISKU_LISTU / rozestup[r], r === 0 ? kFit * POPISKY_LISTU_KORENE_OD : 0) * 1.01;
}
function rozpocetPopisku() {
	const zaklad = sevri(Math.round(ROZPOCET_POPISKU.zaklad + sirka * vyska * ROZPOCET_POPISKU.naPx), ROZPOCET_POPISKU.min, ROZPOCET_POPISKU.max);
	const priblizeni = Math.max(1, pohled.k / kFit);
	return Math.min(MAX_POPISKU, Math.round(zaklad * Math.pow(priblizeni, ROZPOCET_POPISKU.rustSZoomem)));
}
function sirkaTextu(c: CanvasRenderingContext2D, text: string, pismo: string) {
	const klic = pismo + '|' + text;
	let w = sirkyTextu.get(klic);
	if (w === undefined) { c.font = pismo; w = c.measureText(text).width; sirkyTextu.set(klic, w); }
	return w;
}
// na úzkém displeji (telefon na výšku) je strop písma složek 14 px místo 17, ať popisky hlavních větví nesežerou šířku
function velikostPopisku(i: number) { return typ[i] === 0 ? Math.min(sirka < 500 ? 14 : 17, Math.max(11, 9 + Math.log2(vaha[i] + 1) * 0.9)) : 11; }
function pismoPopisku(i: number, velikost = velikostPopisku(i)) { return `${typ[i] === 0 ? 600 : 400} ${velikost}px system-ui, sans-serif`; }
// Popisek hlavní větve sedí u svého bodu: kotva P leží na prodloužení větve za uzlem (od středu ven), text k ní přiléhá
// (zarovnání po směru větve má přednost), a když je místo zabrané, kotva se posouvá dál ven, nikdy napříč k jinému uzlu.
// Vrací umístění, nebo null, když se popisek nevejde ani zmenšený.
function umistiPopisekVetve(c: CanvasRenderingContext2D, v: Viditelny, volno: (x0: number, y0: number, x1: number, y1: number) => boolean) {
	// směr „ven" = od uzlu k těžišti jeho podstromu (tam pokračuje kmen větve); bez podstromu od středu mapy
	const [kx, ky] = naObrazovku(px[0], py[0], meritkoZ(0)), [tx, ty] = naObrazovku(podCx[v.id], podCy[v.id], meritkoZ(v.id));
	let ux = tx - v.x, uy = ty - v.y;
	if (Math.hypot(ux, uy) < v.r + 4) { ux = v.x - kx; uy = v.y - ky; }
	const d = Math.hypot(ux, uy) || 1; ux /= d; uy /= d;
	const vodorovne = ux > 0.3 ? [0, 0.5, 1] : ux < -0.3 ? [1, 0.5, 0] : [0.5, 0, 1];   // podíl šířky textu před kotvou
	const svisle = uy > 0.3 ? [-1, 0, 1] : uy < -0.3 ? [1, 0, -1] : [0, 1, -1];         // 1 = text nad kotvou, -1 = pod ní
	for (const [odstupOd, odstupDo] of [[0, ODSTUP_POPISKU_VETVE], [ODSTUP_POPISKU_VETVE, ODSTUP_POPISKU_NOUZE]]) for (let velikost = velikostPopisku(v.id); velikost >= 11; velikost -= 1.5) {
		const pismo = pismoPopisku(v.id, velikost), w = sirkaTextu(c, jmeno[v.id], pismo), h = velikost * 0.65;
		for (let odstup = 4 + velikost * odstupOd; odstup <= velikost * odstupDo; odstup += 4) {
			const pX = v.x + ux * (v.r + odstup), pY = v.y + uy * (v.r + odstup);
			for (const sv of svisle) for (const vo of vodorovne) {
				const x = pX - w * vo, y = pY - sv * h;
				if ((x + w / 2 - v.x) * ux + (y - v.y) * uy < 0) continue;   // střed popisku by ležel směrem ke středu mapy
				if (volno(x - 3, y - h, x + w + 3, y + h)) return { x, y, velikost, pismo, w };
			}
		}
	}
	return null;
}
function kresliPopisky(c: CanvasRenderingContext2D) {
	c.globalCompositeOperation = 'source-over';
	c.textBaseline = 'middle';
	const bunka = 64, obsazene = new Map<number, number[][]>();
	const volno = (x0: number, y0: number, x1: number, y1: number) => {
		// popisek se nikdy neusekne: co se nevejde celé na plátno, se nekreslí (zkusí se ještě levá strana)
		if (x0 < 0 || y0 < 0 || x1 > sirka || y1 > vyska) return false;
		const bx0 = Math.floor(x0 / bunka), bx1 = Math.floor(x1 / bunka), by0 = Math.floor(y0 / bunka), by1 = Math.floor(y1 / bunka);
		for (let gx = bx0; gx <= bx1; gx++) for (let gy = by0; gy <= by1; gy++) {
			const seznam = obsazene.get(gx * 100003 + gy);
			if (!seznam) continue;
			for (const o of seznam) if (x0 < o[2] && x1 > o[0] && y0 < o[3] && y1 > o[1]) return false;
		}
		const obdelnik = [x0, y0, x1, y1];
		for (let gx = bx0; gx <= bx1; gx++) for (let gy = by0; gy <= by1; gy++) {
			const klic = gx * 100003 + gy;
			if (!obsazene.has(klic)) obsazene.set(klic, []);
			obsazene.get(klic)!.push(obdelnik);
		}
		return true;
	};
	const kandidati = [];
	if (typeof volby !== 'undefined' && volby.nahled) for (const b of popiskyStromu) {
		volno(Math.max(0,b.x0), Math.max(0,b.y0), Math.min(sirka,b.x1), Math.min(vyska,b.y1));
	}
	for (const v of viditelne) {
		if (v.id === 0 || v.alfa < POPISEK_OD) continue;
		if (typ[v.id] === 0) { kandidati.push(v); continue; }
		if (popisekListuPri(v.id, pohled.k)) kandidati.push(v);
	}
	// přednost: složky před listy, hlavní větve první, pak těžší a mělčí dřív
	kandidati.sort((p, q) => (typ[p.id] - typ[q.id])
		|| ((hloubka[p.id] === 1) !== (hloubka[q.id] === 1) ? hloubka[p.id] - hloubka[q.id] : 0)
		|| (vaha[q.id] - vaha[p.id]) || (hloubka[p.id] - hloubka[q.id]));
	const rozpocet = rozpocetPopisku() - (typeof popiskyStromu === 'undefined' ? 0 : popiskyStromu.length), prehled = pohled.k < kFit * PREHLED_DO, pouzitaJmena = new Set();
	// body hlavních větví a středu jsou v mřížce obsazené: popisek jedné hlavní větve nesmí zakrýt bod druhé
	for (const v of viditelne) if (hloubka[v.id] <= 1 && typ[v.id] === 0) volno(v.x - v.r - 2, v.y - v.r - 2, v.x + v.r + 2, v.y + v.r + 2);
	zasahyPopisku = new Map<number, Obdelnik>();
	let nakresleno = 0;
	for (const v of kandidati) {
		if (nakresleno >= rozpocet) break;
		const slozka = typ[v.id] === 0, hlavni = hloubka[v.id] === 1;
		if (prehled && !hlavni) {
			// v přehledu se opakující název  ukáže na podstrom hlavní větve jen jednou
			const klicJmena = vetev[v.id] + '|' + jmeno[v.id];
			if (pouzitaJmena.has(klicJmena)) continue;
			pouzitaJmena.add(klicJmena);
		}
		let velikost = velikostPopisku(v.id), pismo = pismoPopisku(v.id), w = sirkaTextu(c, jmeno[v.id], pismo);
		let x: number, y: number;
		if (hlavni) {
			const misto = umistiPopisekVetve(c, v, volno);
			if (!misto) continue;
			({ x, y, velikost, pismo, w } = misto);
		} else {
			y = v.y + 1;
			const vpravo = v.x + v.r + 5, vlevo = v.x - v.r - 5 - w;
			x = vpravo;
			if (!volno(x - 3, y - velikost * 0.65, x + w + 3, y + velikost * 0.65)) {
				x = vlevo;
				if (!volno(x - 3, y - velikost * 0.65, x + w + 3, y + velikost * 0.65)) continue;
			}
		}
		c.font = pismo;
		// krátké prolnutí mezi POPISEK_OD a POPISEK_PLNY, dál plná barva; vzdálený popisek jen o málo slabší, ať zůstane čitelný
		c.globalAlpha = (0.7 + 0.3 * hladce((v.alfa - POPISEK_OD) / (POPISEK_PLNY - POPISEK_OD))) * (slozka ? 0.95 : 0.85) * (0.9 + 0.1 * jasZ(v.id));
		c.lineWidth = 3;
		c.strokeStyle = 'rgba(4,6,16,0.85)';
		c.strokeText(jmeno[v.id], x, y);
		const rgb = barvaRgb[v.id].map((ch) => Math.round(ch + (255 - ch) * (slozka ? 0.55 : 0.7)));
		c.fillStyle = rgbNaCss(rgb, 1);
		c.fillText(jmeno[v.id], x, y);
		zasahyPopisku.set(v.id, { x0: x, y0: y - velikost * 0.6, x1: x + w, y1: y + velikost * 0.6 });
		nakresleno++;
	}
	c.globalAlpha = 1;
}
// --- výběr a zvýraznění vazeb ---
function vazbyUzlu(i: number) {
	const zacatek = i, konec = konecPodstromu[i];
	const uvnitr = (n: number) => n >= zacatek && n < konec;
	const ven = new Map<number, number>(), dovnitr = new Map<number, number>();
	let venCelkem = 0, dovnitrCelkem = 0;
	for (let n = zacatek; n < konec; n++) {
		if (typ[n] === 0) continue;
		for (const cil of odchozi[n]) if (!uvnitr(cil)) { venCelkem++; ven.set(cil, (ven.get(cil) || 0) + 1); }
		for (const zdroj of prichozi[n]) if (!uvnitr(zdroj)) { dovnitrCelkem++; dovnitr.set(zdroj, (dovnitr.get(zdroj) || 0) + 1); }
	}
	return { ven, dovnitr, venCelkem, dovnitrCelkem };
}
function seskupPodleKotvy(mapa: Map<number, number>) {
	const skupiny = new Map<number, number>();
	for (const [uzel, n] of mapa) { if (typeof uzelVHistorii === 'function' && !uzelVHistorii(uzel)) continue; const k = viditelnyPredek(uzel); skupiny.set(k, (skupiny.get(k) || 0) + n); }
	return [...skupiny.entries()].sort((p, q) => q[1] - p[1]);
}
const historiePanelu: string[] = [];
function zavriMenuPanelu() {
 prvek('panel-menu').hidden = true;
 for (const tlacitko of prvek('panel-cisla').querySelectorAll('button')) tlacitko.setAttribute('aria-expanded', 'false');
}
function zmerMenuPanelu() {
 const vrch = prvek('panel').getBoundingClientRect().top;
 const viditelnyVrch = Math.max(koren.getBoundingClientRect().top, okno.visualViewport?.offsetTop ?? 0);
 koren.style.setProperty('--mozek-menu-vyska', `${Math.max(0, Math.floor(vrch - viditelnyVrch - 12))}px`);
}
function otevriMenuPanelu(druh: string) {
 const seznam = prvek('panel-menu');
 const stejne = !seznam.hidden && seznam.dataset.druh === druh;
 zavriMenuPanelu();
 if (stejne || vybrany < 0) return;
 const podleJmena = (a: number, b: number) => jmeno[a].localeCompare(jmeno[b], 'en', { sensitivity: 'base' }) || cesta[a].localeCompare(cesta[b], 'en');
 const uzly: [number, number][] = druh === 'tags' ? tagy.flatMap((tag, index): [number, number][] => tag.notes.includes(vybrany) ? [[pocet + index, 1]] : [])
  : druh === 'notes' ? tagy[vybrany - pocet].notes.map((i): [number, number] => [i, 1]).sort((a, b) => podleJmena(a[0], b[0]))
  : druh === 'files'
  ? potomci[vybrany].slice().sort((a, b) => Number(typ[a] !== 0) - Number(typ[b] !== 0) || podleJmena(a, b)).map(i => [i, 1])
  : [...(druh === 'outgoing' ? vyberVazby.ven : vyberVazby.dovnitr) ].sort((a, b) => b[1] - a[1] || podleJmena(a[0], b[0]));
 seznam.replaceChildren();
 seznam.dataset.druh = druh;
 seznam.setAttribute('aria-label', druh === 'tags' ? texty.tags : druh === 'notes' ? texty.notes : druh === 'files' ? texty.souboru(2) : druh === 'outgoing' ? texty.odchozich : texty.prichozich);
 for (const [i, pocetOdkazu] of uzly.slice(0, 500)) {
  const radek = vytvorPrvek(dokument, 'li'), tlacitko = vytvorPrvek(dokument, 'button');
  tlacitko.type = 'button'; tlacitko.dataset.uzel = String(i);
  const nazev = vytvorPrvek(dokument, 'span'); nazev.className = 'mozek-menu-nazev'; nazev.textContent = jmeno[i];
  const pocet = vytvorPrvek(dokument, 'span'); pocet.className = 'mozek-menu-pocet'; pocet.textContent = druh !== 'files' && pocetOdkazu > 1 ? String(pocetOdkazu) : '';
  const rodicCesta = vytvorPrvek(dokument, 'span'); rodicCesta.className = 'mozek-menu-cesta'; rodicCesta.textContent = typ[i] === undefined ? '' : rodic[i] > 0 ? cesta[rodic[i]] : texty.korenVaultu;
  tlacitko.append(nazev, pocet, rodicCesta); radek.append(tlacitko); seznam.append(radek);
 }
 if (uzly.length > 500) { const zbytek = vytvorPrvek(dokument, 'li'); zbytek.className = 'mozek-menu-dalsi'; zbytek.textContent = texty.dalsich(uzly.length - 500); seznam.append(zbytek); }
 zmerMenuPanelu(); seznam.hidden = false; seznam.scrollTop = 0;
 prvek('panel-cisla').querySelector(`[data-seznam="${druh}"]`)?.setAttribute('aria-expanded', 'true');
}
function letZPanelu(i: number, zpet = false) {
 if (!zpet && vybrany >= 0) historiePanelu.push(cesta[vybrany]);
 zavriMenuPanelu();
 letNa(i, true);
}
function vyber(i: number) {
 if (typeof panelRustu !== 'undefined' && panelRustu && panelRustu.uzel !== i) zavriPanelRustu(false);
 if (typeof cekajiciKlik !== 'undefined' && cekajiciKlik && i !== vybrany) odhlasKlik();
 // výběr jiného uzlu (hledání, panel) Note map zavře bez návratu pohledu
 if (typeof poznamka !== 'undefined' && poznamka && i !== poznamka.uzel) zavriPoznamku(false);
 zavriMenuPanelu();
 if (i < 0) historiePanelu.length = 0;
	vybrany = i;
	vyberVazby = i >= 0 && (typeof pocet === 'undefined' || i < pocet) ? vazbyUzlu(i) : null!;
	naplnPanel();
	meridloCekaVyber = i >= 0;
	pozadujSnimek();
}
function naplnPanel() {
	const panel = prvek('panel');
	if (vybrany < 0) { panel.hidden = true; return; }
	const i = vybrany, slozka = typ[i] === 0;
	panel.hidden = false;
	const navic = typeof kostra !== 'undefined' ? (kostra[i] ?? 0) - 16 : 0;
	prvek('panel-nazev').textContent = jmeno[i];
	const souhrn = prvek('panel-navic');
	if (souhrn) {
		souhrn.hidden = navic <= 0;
		souhrn.textContent = navic > 0 ? '+' + navic : '';
	}
	prvek('panel-cesta').textContent = typ[i] === undefined ? '' : i === 0 ? texty.korenVaultu : cesta[i];
	const cisla = prvek('panel-cisla');
	cisla.replaceChildren();
 const polozka = (hodnota: number, popis: string, druh: string) => {
  const tlacitko = vytvorPrvek(dokument, 'button'); tlacitko.type = 'button'; tlacitko.dataset.seznam = druh;
  tlacitko.disabled = hodnota === 0; tlacitko.setAttribute('aria-expanded', 'false');
  const b = vytvorPrvek(dokument, 'b'); b.textContent = String(hodnota); tlacitko.append(b, ` ${popis}`); cisla.append(tlacitko);
 };
 if (typeof tagy !== 'undefined' && i >= pocet) polozka(tagy[i - pocet].notes.length, texty.notes, 'notes');
 else {
 if (typ[i] === 1 && typeof tagy !== 'undefined') polozka(tagy.filter(tag => tag.notes.includes(i)).length, texty.tags, 'tags');
 if (slozka) polozka(potomci[i].length, texty.souboru(potomci[i].length), 'files');
 polozka(vyberVazby.venCelkem, texty.odchozich, 'outgoing');
 polozka(vyberVazby.dovnitrCelkem, texty.prichozich, 'incoming');
 }
 prvek('panel-zpet').hidden = historiePanelu.length === 0;
	const sbalit = prvek('panel-sbalit');
	sbalit.hidden = !slozka || i === 0;
	sbalit.textContent = sbalene.has(cesta[i]) ? texty.rozbalit : texty.sbalit;
	prvek('panel-obsidian').hidden = slozka || (typeof tagy !== 'undefined' && i >= pocet);
	if (typeof naplnPanelPoznamky === 'function') naplnPanelPoznamky(i);
}
function prepniSbaleni(i: number) {
	if (typ[i] !== 0 || i === 0) return;
	if (sbalene.has(cesta[i])) sbalene.delete(cesta[i]); else sbalene.add(cesta[i]);
	ulozSbalene();
	if (vybrany === i) naplnPanel();
	zneplatniStatiku();
}
function ulozSbalene() { uloz(KLIC.sbalene, JSON.stringify([...sbalene])); }
// otevření poznámky dělá hostitel z původní cesty (plugin: vault.getAbstractFileByPath + openFile), žádné URI
function otevriVObsidianu(i: number) { if (i < pocet && volby.otevri) volby.otevri(cesta[i]); }

// --- Note map (B3): poznámka rozbalená na místě nad ztlumeným vaultem ---
// Rozložení je v jednotkách (poznamka/rozlozeni.ts); do světa vaultu je převádí sPoz tak, aby nejvzdálenější uzel ležel
// POLOMER_POZNAMKY světových jednotek od bodu poznámky. Vault zůstává v původních souřadnicích, jen ztlumený; zavření vrátí
// pohled a výběr z doby otevření, takže souřadnice vaultu jsou zase jako bez Note map (D4).
const POLOMER_POZNAMKY = 60, ZABER_POZNAMKY = 0.6;
// Plynulý ponor (B5, D3b): lety Note map (otevření, přepínače úrovní, návrat) mění měřítko nejvýš MAX_POMER_SNIMKU za snímek a jejich
// kotva se po plátně posouvá lineárně; harness měří poměr sousedních snímků proti 1,2 (rezerva na zaokrouhlení času snímku).
const MAX_POMER_SNIMKU = 1.12, TRVANI_PONORU = 750;
// úrovně sémantického zoomu pro přepínače Headings / Bullets / Sentences (z jako v kresleni2d: 0,42 = otevření; maketa D 42/90/220 %)
const UROVNE_ZOOMU = [0.42, 0.9, 2.2] as const;
// strop přiblížení s otevřenou Note map vůči záběru (2,2 / 0,42 ≈ 5,2 × pro věty, dvojnásobná rezerva)
const MAX_PRIBLIZENI_POZNAMKY = 12;
// záběr: obal Note map (s rezervou na popisky) do ZABER_POZNAMKY volné plochy, střed obalu do jejího středu. Volná plocha = plátno
// bez okrajů, které zakrývá hostitel (zakrytoNoteMap), i když je úzká: místo pro ni uvolňuje hostitel (web omezí výšku panelu), malý pás
// jádro vyplní i pod dolní mezí zoomu vaultu (omezK).
// Jen když okraje v ose nenechají ani 1 px, pás v ní není a záběr bere celou osu.
// volná plocha Note map [x0, y0, x1, y1] (px): plátno bez okrajů zakrytých hostitelem; záběr do ní míří a popisky se drží v ní
function volnaPlochaPoznamky(vyberZTextu?: boolean): [number, number, number, number] {
	const zakryto = volby.zakrytoNoteMap?.(vyberZTextu) ?? null, okraj = (h: unknown) => (typeof h === 'number' && Number.isFinite(h) && h > 0 ? h : 0);
	let vlevo = okraj(zakryto?.vlevo), nahore = okraj(zakryto?.nahore), vpravo = okraj(zakryto?.vpravo), dole = okraj(zakryto?.dole);
	if (sirka - vlevo - vpravo < 1) vlevo = vpravo = 0;
	if (vyska - nahore - dole < 1) nahore = dole = 0;
	return [vlevo, nahore, sirka - vpravo, vyska - dole];
}
function zaberPoznamky(u: number, roz: RozlozeniNoteMap, sPoz: number): Pohled {
	const [vlevo, nahore, px1, py1] = volnaPlochaPoznamky();
	const w = px1 - vlevo, h = py1 - nahore, sU = meritkoZ(u), [x0, y0, x1, y1] = roz.obal;
	// jen horní mez: záběr smí pod dolní mez vaultu (malý pás), jinak by obal přesáhl pás pod panel; omezK ho pak drží přes kOtevreni
	const k = Math.min(kFit * 6000, w * ZABER_POZNAMKY / ((x1 - x0) * sPoz * sU), h * ZABER_POZNAMKY / ((y1 - y0) * sPoz * sU));
	return { k, x: vlevo + w / 2 - (px[u] + (x0 + x1) / 2 * sPoz) * k, y: nahore + h / 2 - (py[u] + (y0 + y1) / 2 * sPoz) * k };
}
function otevriPoznamku(cestaPoznamky: string, strom: StromPoznamky): boolean {
	if (zniceno || !ladeni.pripraveno || !fitHotov || pozastaveno || (pohled3dAktivni && !(pohled3d && pohled3d.aktivni))) return false;
	const u = cesta.indexOf(cestaPoznamky);
	if (u < 0 || u >= pocet || typ[u] !== 1 || !strom || !Array.isArray(strom.uzly) || !strom.uzly.length) return false;
	if (maSeznamDetailu) strom = stromProMapu(u, strom);
	ukonciHistorii();   // přehrávání historie skryje body; Note map ho ukončí jako ruční navigace
	const stavPred = poznamka ? poznamka.stavPred : stavPohledu();
	if (vybrany !== u) vyber(u);
	prerusLet();
	const roz = rozlozNoteMap(strom), n = strom.uzly.length;
	const sPoz = POLOMER_POZNAMKY / Math.max(1, roz.polomer);
	const letOtevreni: Let2d = { od: { ...pohled }, cil: { ...pohled }, start: performance.now(), trvani: TRVANI_PONORU, poTe: () => aktualizujCelek(), maxLn: Math.log(MAX_POMER_SNIMKU) };
	poznamka = { uzel: u, cesta: cestaPoznamky, strom, roz, sPoz, kOtevreni: pohled.k, stavPred, letOtevreni, letPonoru: null, navrat: false, vybranyUzel: -1, bodX: new Float64Array(n), bodY: new Float64Array(n), vysledek: null };
	if (strom.hlaska) volby.upozorni?.(textyNoteMap.stropUzlu(strom.hlaska.uzlu, strom.hlaska.strop));
	naplnPanel();
	// ovládání úrovní je v panelu: ukázat ho před hostitelem, ať záběr počítá s výškou panelu (z do prvního snímku přibližně)
	aktualizujOvladaniPoznamky(prahyZoomu().otevreni);
	volby.otevrenaPoznamka?.(strom);
	// Note map ve 3D (C1): let, kreslení a popisky dělá mozek3d.ts nad týmž rozložením; sdílený zůstává stav poznámky, panel
	// a ovládání úrovní. Volná plocha se čte až při záběru, panel hostitele už leží nad mapou.
	if (pohled3dAktivni) {
		if (pohled3d!.otevriPoznamku({ uzel: u, strom, roz, barvy: () => barvyPoznamky(poznamka ? poznamka.uzel : u),
			plocha: volnaPlochaPoznamky, editorVedle: !!volby.vzhledObsidian && !volby.castTelefonu })) return true;
		zavriPoznamku(false);
		return false;
	}
	// záběr až po hostiteli: jeho panel s textem poznámky už leží nad mapou a zakrytá plocha se do záběru nepočítá
	letOtevreni.cil = zaberPoznamky(u, roz, sPoz);
	poznamka.kOtevreni = letOtevreni.cil.k;
	// kotva = střed obalu Note map: z listu ve vaultu plynule do středu volné plochy
	letOtevreni.kotva = [px[u] + (roz.obal[0] + roz.obal[2]) / 2 * sPoz, py[u] + (roz.obal[1] + roz.obal[3]) / 2 * sPoz];
	let_ = letOtevreni;
	zneplatniStatiku();
	return true;
}
// Ponor na úroveň sémantického zoomu (přepínače Headings / Bullets / Sentences): let s kotvou na vybraný uzel Note map (jinak bod
// ve středu volné plochy), který skončí ve středu volné plochy při z = UROVNE_ZOOMU[uroven]
function ponorNaUroven(uroven: number) {
	const p = poznamka;
	if (!p || p.navrat || pozastaveno || !(uroven >= 0 && uroven < UROVNE_ZOOMU.length)) return;
	if (typeof rucniHistorie === 'function') rucniHistorie();
	prerusLet();
	if (poznamka !== p) return;
	if (pohled3dAktivni) { pohled3d?.ponorPoznamky(UROVNE_ZOOMU[uroven], p.vybranyUzel); return; }
	const sU = meritkoZ(p.uzel), cx = sirka / 2, cy = vyska / 2, [x0, y0, x1, y1] = volnaPlochaPoznamky(), fx = (x0 + x1) / 2, fy = (y0 + y1) / 2;
	const k = omezK(p.kOtevreni * UROVNE_ZOOMU[uroven] / prahyZoomu().otevreni);
	// bod plátna (fx, fy) před perspektivou (naObrazovku): L = c + (f - c) / s, svět = (L - posun) / k
	const lx = cx + (fx - cx) / sU, ly = cy + (fy - cy) / sU;
	const j = p.vybranyUzel;
	const kotva: [number, number] = j >= 0 ? [px[p.uzel] + p.roz.x[j] * p.sPoz, py[p.uzel] + p.roz.y[j] * p.sPoz] : [(lx - pohled.x) / pohled.k, (ly - pohled.y) / pohled.k];
	const cil = { k, x: lx - kotva[0] * k, y: ly - kotva[1] * k };
	p.letPonoru = let_ = { od: { ...pohled }, cil, start: performance.now(), trvani: TRVANI_PONORU, poTe: () => aktualizujCelek(), kotva, maxLn: Math.log(MAX_POMER_SNIMKU) };
	pozadujSnimek();
}
// Esc, Back to vault a tlačítko Zavřít Note map: plynulý let zpět na pohled z doby otevření, pak zavření s obnovou pohledu i výběru.
// Přerušený návrat (kolečko, gesto) Note map zavře na místě a vrátí jen výběr. Druhé Esc během návratu ho dokončí hned.
function navratDoVaultu() {
	const p = poznamka;
	if (!p) return;
	const stav = p.stavPred, i = stav && stav.vybrany !== null ? cesta.indexOf(stav.vybrany) : -1;
	if (p.navrat || !stav || (stav.vybrany !== null && i < 0) || pozastaveno) { zavriPoznamku(); return; }
	if (typeof rucniHistorie === 'function') rucniHistorie();
	prerusLet();
	if (poznamka !== p) return;
	// 3D: let kamery zpět na kameru z doby otevření; přerušený návrat zavře Note map na místě a vrátí jen výběr (jako 2D)
	if (pohled3dAktivni) {
		p.navrat = true;
		const leti = pohled3d?.navratPoznamky(stav.kamera3d, (dokonceno: boolean) => {
			if (poznamka !== p) return;
			if (dokonceno) { zavriPoznamku(); return; }
			zavriPoznamku(false);
			vyber(i);
		});
		if (!leti) zavriPoznamku();
		return;
	}
	const cil = pohledZeStavu(stav, i);
	p.navrat = true;
	const navrat: Let2d = { od: { ...pohled }, cil, start: performance.now(), trvani: TRVANI_PONORU, kotva: [px[p.uzel], py[p.uzel]], maxLn: Math.log(MAX_POMER_SNIMKU),
		poTe: () => {
			if (poznamka !== p) return;
			if (pohled.k === cil.k && pohled.x === cil.x && pohled.y === cil.y) { zavriPoznamku(); return; }
			zavriPoznamku(false);
			vyber(i);
		} };
	p.letPonoru = let_ = navrat;
	pozadujSnimek();
}
// přepínače úrovní a ukazatel přiblížení podle z právě kreslené Note map (DOM se mění jen při změně)
function aktualizujOvladaniPoznamky(z: number | null) {
	const ovladani = prvky.get('notemap-ovladani');
	if (!ovladani) return;
	// třída panelu výběru s otevřenou Note map: kompaktní rozvržení v úzkém kontejneru (styles.css), se zavřenou Note map žádná (D4)
	const panel = prvky.get('panel');
	if (z === null) { ovladani.hidden = true; panel?.classList.remove('s-notemap'); aktualizujKartu(); return; }
	if (ovladani.hidden) { ovladani.hidden = false; panel?.classList.add('s-notemap'); aktualizujKartu(); }
	// prahy jako popisky v kresleni2d (popisekViditelny, tolerance plovoucí čárky na úrovni přepínače)
	const p = prahyZoomu(), zapnuto = [true, z >= p.text - 1e-9, z >= p.vety - 1e-9];
	zapnuto.forEach((on, uroven) => { const b = prvky.get(`notemap-uroven-${uroven}`); if (b && b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on)); });
	const zoom = prvky.get('notemap-zoom'), text = `${Math.round(z * 100)} %`;
	if (zoom && zoom.textContent !== text) zoom.textContent = text;
}

// karta poznámky (ladeni2): přepínač sbalení a třída sbalena jen v režimu Note map (třída s-notemap), jinak karta vaultu beze změny
// (D4); cesta v kompaktní kartě zkrácená výpustkou, plná v title. DOM se mění jen při změně.
function aktualizujKartu() {
	const panel = prvky.get('panel'), prepinac = prvky.get('panel-karta');
	if (!panel || !prepinac) return;
	const rezim = panel.classList.contains('s-notemap'), sbalena = rezim && kartaSbalena, popis = sbalena ? textyNoteMap.rozbalitKartu : textyNoteMap.sbalitKartu;
	if (prepinac.hidden === rezim) prepinac.hidden = !rezim;
	if (panel.classList.contains('sbalena') !== sbalena) panel.classList.toggle('sbalena', sbalena);
	if (prepinac.getAttribute('aria-expanded') !== String(!sbalena)) prepinac.setAttribute('aria-expanded', String(!sbalena));
	if (prepinac.getAttribute('aria-label') !== popis) { prepinac.setAttribute('aria-label', popis); prepinac.title = popis; }
	if (prepinac.textContent !== (sbalena ? '▴' : '▾')) prepinac.textContent = sbalena ? '▴' : '▾';
	const cesta = prvky.get('panel-cesta');
	if (cesta) { if (rezim) cesta.title = cesta.textContent ?? ''; else cesta.removeAttribute('title'); }
}
function prepniKartu() {
	const panel = typeof panelRustu !== 'undefined' && panelRustu;
	const rozbaleni = kartaSbalena && panel && !panel.vyberOpusten && volby.vzhledObsidian && !volby.castTelefonu &&
		!pohled3dAktivni && !probihaGesto();
	const bod = rozbaleni && !let_ && bodVyberu(panel);
	const videt = bod && viditelnyBod(bod.x, bod.y, plochaVyberu(bod.x), volby.kartaVyberuNoteMap?.() ?? null);
	kartaSbalena = !kartaSbalena;
	uloz(KLIC.kartaPoznamky, kartaSbalena ? 'sbalena' : 'rozbalena');
	zavriMenuPanelu();
	aktualizujKartu();
	if (rozbaleni && (let_ || videt)) srovnejVyber(true);
	if (typeof panelRustu !== 'undefined' && panelRustu?.vyberOpusten) zachytPosunMapy();
}

function nactiVolbyPoznamky() {
	vyhonkyOd = omezNasobek(Number(nacti(KLIC.vyhonkyOd) ?? volby.vyhonkyOd ?? 1));
	kartaSbalena = nacti(KLIC.kartaPoznamky) === 'sbalena';
}
// obnovit = false: výběr jiného uzlu nebo poznámka zmizela z dat - pohled zůstane, jak je. Úvodní let Note map se zastaví
// vždy (jiný let, třeba letNa z hledání, zůstane): jinak by po zavření dál přibližoval vault k poznámce.
function zavriPoznamku(obnovit = true) {
	if (typeof panelRustu !== 'undefined' && panelRustu) { zavriPanelRustu(obnovit); return; }
	odhlasKlik();
	if (!poznamka) return;
	const stav = poznamka.stavPred;
	if (let_ === poznamka.letOtevreni) let_ = null;
	if (let_ && let_ === poznamka.letPonoru) let_ = null;
	poznamka = null;
	vyberZTextu = null;
	// Note map ve 3D: buffery pryč a při obnově kamera z doby otevření (bez letu); ve 2D bez Note map 3D nic nedělá
	if (typeof pohled3d !== 'undefined' && pohled3d) pohled3d.zavriPoznamku(obnovit && pohled3dAktivni && stav ? stav.kamera3d ?? null : null);
	aktualizujOvladaniPoznamky(null);
	volby.otevrenaPoznamka?.(null);
	// uložený výběr, který mezitím zmizel z dat, pohled neobnoví: panel se aspoň přepne do stavu bez Note map
	if (!(obnovit && stav && pouzijStavPohledu(stav, false))) naplnPanel();
	zneplatniStatiku();
}
function vyberPoEditaci(pred: StromPoznamky | null, strom: StromPoznamky, id: number) {
	const uzel = pred?.uzly[id];
	if (!pred || !uzel) return -1;
	// Číslo uzlu může po smazání patřit sousedovi. Shodné nadpisy rozliší pořadí.
	const shoda = (u: UzelPoznamky) => u.druh === uzel.druh && u.text === uzel.text;
	let poradi = 0;
	for (let i = 0; i < id; i++) if (shoda(pred.uzly[i])) poradi++;
	for (const u of strom.uzly) if (shoda(u) && poradi-- === 0) return u.id;
	// U externího přejmenování nemáme transakci editoru. Stejnou pozici
	// podržíme jen pro nový text, nikoli pro souseda posunutého po smazání.
	const novy = strom.uzly[id];
	if (volby.vzhledObsidian && volby.castTelefonu && novy?.druh === uzel.druh &&
		novy.radekOd === uzel.radekOd && novy.rodic === uzel.rodic &&
		!pred.uzly.some(u => u.druh === uzel.druh && u.text === novy.text)) return id;
	return -1;
}
function nastavStromPoznamky(strom: StromPoznamky, k1?: number) {
	// Živý text pluginu. Neměníme rozložení vaultu ani rozběhnutý let.
	if (k1 !== undefined) {
		if (zniceno || !strom?.uzly?.length || !Number.isInteger(k1) || k1 < 0) return;
		// Při zavření panelu hostitel dokončí i odloženou změnu poslední klávesy.
		const aktivni = panelRustu?.uzel ?? poznamka?.uzel;
		const u = aktivni !== undefined && cesta[aktivni] === strom.cesta ? aktivni : cesta.indexOf(strom.cesta);
		if (u < 0 || typ[u] !== 1 || bezDetailu.has(u)) return;
		if (kostra[u] !== k1) vrstvaVyhonku.zaber = '';
		kostra[u] = k1;
		zneplatniStatiku();
		const rust = rostouciStromy.get(u);
		if (rust) {
			rust.ridic.abort();
			pouzijStromProRust(u, rust, strom);
		}
		if (panelRustu?.uzel === u) {
			const id = panelRustu.vetev;
			// changed může doběhnout i mezi klikem a návratem staršího čtení.
			const prvni = !panelRustu.strom;
			if (prvni) {
				odhlasKlik();
				if (panelRustu.slot >= 0) panelRustu.vetev = uzelSlotu(strom, panelRustu.slot);
			} else panelRustu.vetev = vyberPoEditaci(panelRustu.strom, strom, id);
			panelRustu.strom = strom;
			panelRustu.roz = geometrieProRust(u, strom).roz;
			if (prvni || (volby.castTelefonu && volby.vzhledObsidian)) volby.otevrenaPoznamka?.(strom);
			if (id >= 0 || panelRustu.vetev >= 0) volby.vybranUzelPoznamky?.(strom.uzly[panelRustu.vetev] ?? null, prvni ? undefined : 'text');
			naplnPanel();
			return;
		}
	}
	if (!poznamka || !strom || strom.cesta !== poznamka.cesta || !Array.isArray(strom.uzly) || !strom.uzly.length) return;
	if (maSeznamDetailu) strom = stromProMapu(poznamka.uzel, strom);
	const n = strom.uzly.length;
	if (k1 !== undefined && poznamka.vybranyUzel >= 0) {
		poznamka.vybranyUzel = vyberPoEditaci(poznamka.strom, strom, poznamka.vybranyUzel);
	}
	poznamka.strom = strom; poznamka.roz = rozlozNoteMap(strom);
	poznamka.bodX = new Float64Array(n); poznamka.bodY = new Float64Array(n);
	if (poznamka.vybranyUzel >= n) poznamka.vybranyUzel = -1;
	if (pohled3dAktivni) {
		pohled3d?.nastavStromPoznamky(strom, poznamka.roz);
		if (k1 !== undefined) pohled3d?.vyberUzelPoznamky(poznamka.vybranyUzel);
	}
	naplnPanel();
	volby.otevrenaPoznamka?.(strom);
	if (k1 !== undefined) volby.vybranUzelPoznamky?.(strom.uzly[poznamka.vybranyUzel] ?? null, 'text');
	pozadujSnimek();
}
function poznamkaPoPrestavbe() {
	const p = poznamka!, i = cesta.indexOf(p.cesta);
	if (i >= 0 && i < pocet && typ[i] === 1) {
		p.uzel = i;
		pohled3d?.obnovUzelPoznamky(i);
		if (maSeznamDetailu && bezDetailu.has(i)) {
			const omezeny = stromProMapu(i, p.strom);
			if (omezeny !== p.strom) nastavStromPoznamky(omezeny);
		}
		return;
	}
	zavriPoznamku(false);
	volby.upozorni?.(textyNoteMap.zmizela);
}
function vyberUzelPoznamky(j: number, hlasit = true, zdroj?: 'text') {
	if (!poznamka) return;
	if (!zdroj) vyberZTextu = null;
	poznamka.vybranyUzel = j >= 0 && j < poznamka.strom.uzly.length ? j : -1;
	if (pohled3dAktivni) pohled3d?.vyberUzelPoznamky(poznamka.vybranyUzel);
	naplnPanel();
	if (hlasit) volby.vybranUzelPoznamky?.(poznamka.vybranyUzel >= 0 ? poznamka.strom.uzly[poznamka.vybranyUzel] : null, zdroj);
	pozadujSnimek();
}
function uzelNaRadku(strom: StromPoznamky, radek: number, znak?: number) {
	let nalez = -1;
	const hloubky = new Uint16Array(strom.uzly.length);
	for (const { id, rodic, radekOd, radekDo, vlastniDo, znakOd, znakDo, druh, samostatnaPriloha } of strom.uzly) {
		if (!id) continue;
		hloubky[id] = hloubky[rodic] + 1;
		if (radek < radekOd || radek > vlastniDo) continue;
		if (znak !== undefined) {
			// Příloha má ve stromu jen číslo řádku. Nesmí zastínit všechny znaky vlastního textu rodiče.
			if (druh === 'priloha' && !samostatnaPriloha) continue;
			if ((radek === radekOd && znakOd !== undefined && znak < znakOd) ||
				(radek === radekDo && znakDo !== undefined && znak >= znakDo)) continue;
			if (nalez >= 0 && hloubky[id] < hloubky[nalez]) continue;
		}
		nalez = id;
	}
	return nalez;
}
function vyberRadek(radek: number, znak?: number, predPsanim?: UzelPoznamky | null) {
	const p = poznamka, panel = panelRustu, strom = p?.strom ?? panel?.strom;
	if (zniceno || pozastaveno || p?.navrat || !strom || !Number.isInteger(radek) || radek < 0 ||
		(znak !== undefined && (!Number.isInteger(znak) || znak < 0))) return;
	const nalez = uzelNaRadku(strom, radek, znak);
	// Původní volání nad samostatnou mapou zůstává tichým výběrem celého řádku.
	if (p && znak === undefined) { vyberUzelPoznamky(nalez, false); return; }
	if (nalez < 0) return;
	if (p) vyberUzelPoznamky(nalez, true, 'text');
	else {
		if (!panel?.strom) return;
		// Přejmenování při psaní může zrušit shodu podle textu. Výběr obnov, ruční posun ponech.
		const u = strom.uzly[nalez];
		const stejny = volby.vzhledObsidian && !volby.castTelefonu && (predPsanim === undefined
			? panel.vetev === nalez : predPsanim?.id === nalez && predPsanim.druh === u.druh &&
				predPsanim.radekOd === u.radekOd && predPsanim.rodic === u.rodic);
		const opusten = panel.vyberOpusten;
		vyberVetevPanelu(panel, nalez, -1, 'text');
		if (stejny) { panel.vyberOpusten = opusten; return; }
	}
	// Psaní mění výběr i při příletu, ale nesmí převzít řízení kamery.
	if (probihaGesto()) return;
	// Snímek po doletu čte aktuální větev, i když se mezitím změnil strom.
	if (panel && let_ && volby.vzhledObsidian && !volby.castTelefonu) panel.poLetuSrovnat = true;
	if (volby.vzhledObsidian && (let_ || pohled3dAktivni && pohled3d!.ladeni.leti)) return;
	vyberZTextu = { strom, uzel: nalez };
	ukazVyberZTextu();
}
// Let míří dovnitř volné plochy pod lištu a mimo kartu. Viditelnost používá celý záběr volné plochy mimo kartu.
function plochaVyberu(x?: number): ObdelnikPlatna {
	const [x0, y0, x1, y1] = volnaPlochaPoznamky(true);
	const lista = koren.querySelector<HTMLElement>('.lista');
	let vrch = lista && okno.getComputedStyle?.(lista).visibility === 'visible'
		? sevri(lista.getBoundingClientRect().bottom - koren.getBoundingClientRect().top, y0, y1) : y0;
	if (volby.vzhledObsidian && panelRustu && !volby.castTelefonu) {
		const seznam = prvek('vysledky');
		if (!seznam.hidden) {
			const r = seznam.getBoundingClientRect(), p = koren.getBoundingClientRect();
			if (x === undefined || (x >= r.left - p.left && x <= r.right - p.left))
				vrch = sevri(r.bottom - p.top + 8, vrch, y1);
		}
	}
	return [x0, vrch, x1, y1];
}
function plochaCileZTextu(): [number, number, number, number] {
	const [x0, vrch, x1, y1] = plochaVyberu();
	const ox = Math.min(24, (x1 - x0) / 2), oy = Math.min(24, (y1 - vrch) / 2);
	return [x0 + ox, vrch + oy, x1 - ox, y1 - oy];
}
function viditelnyBod(x: number, y: number, plocha: ObdelnikPlatna, karta: ObdelnikPlatna | null) {
	return bodVObdelniku(x, y, plocha) && (!karta || !bodVObdelniku(x, y, karta));
}
function zastavPohyb2d() {
	prerusLet();
	zrusPlynulyZoom();
}
let vyberZTextu: { strom: StromPoznamky; uzel: number } | null = null;
let probihaGesto = () => false;
function srovnejVyber(poRozbaleni = false) {
	const panel = panelRustu;
	if (!panel?.strom || panel.vetev < 0 || castTelefonu === 'text' || probihaGesto() || pozastaveno) return;
	// Klik během příletu změní výběr, ale nedostane vlastní let. Použij aktuální větev i po kliku v mapě.
	if (let_) {
		// Rozbalení nesmí přepsat čekající změnu řádku, ta platí i mimo kartu.
		panel.poLetuSrovnat = poRozbaleni ? panel.poLetuSrovnat || 'karta' : true;
		return;
	}
	panel.poLetuSrovnat = false;
	if (poRozbaleni) {
		const bod = bodVyberu(panel), karta = volby.kartaVyberuNoteMap?.();
		if (!bod || !karta || !bodVObdelniku(bod.x, bod.y, karta)) return;
	}
	ukazVyberZTextu({strom: panel.strom, uzel: panel.vetev}, poRozbaleni);
}
function ukazVyberZTextu(v = vyberZTextu, poRozbaleni = false) {
	const p = poznamka, panel = panelRustu;
	if (!v || v.strom !== (p?.strom ?? panel?.strom) || v.uzel !== (p?.vybranyUzel ?? panel?.vetev)) return;
	const j = v.uzel, veta = v.strom.uzly[j].druh === 'veta';
	const karta = volby.kartaVyberuNoteMap?.() ?? null;
	if (pohled3dAktivni) { pohled3d?.ukazUzelPoznamky(j, plochaVyberu(), plochaCileZTextu, karta); return; }

	const bodVeVolnePlose = (x: number, y: number) => viditelnyBod(x, y, plochaVyberu(x), karta);

	let u: number, k: number, wx: number, wy: number, dx = 0, dy = 0;
	if (p) {
		u = p.uzel;
		wx = px[u] + p.roz.x[j] * p.sPoz; wy = py[u] + p.roz.y[j] * p.sPoz;
		const prahy = prahyZoomu(), z = pohled.k / p.kOtevreni * prahy.otevreni;
		const [x, y] = naObrazovku(wx, wy, meritkoZ(u));
		const kresliSe = viditelneUzlyNoteMap(p.strom, p.roz, z)[j];
		if (kresliSe && bodVeVolnePlose(x, y)) { zastavPohyb2d(); return; }
		// Převod měřítka tam a zpět se na hranici může zaokrouhlit pod práh.
		k = veta && !kresliSe ? Math.max(pohled.k, p.kOtevreni * prahy.text / prahy.otevreni * (1 + 1e-9)) : pohled.k;
	} else if (panel) {
		u = panel.uzel;
		wx = px[u]; wy = py[u];
		if (!maSeznamDetailu || kostra[u] == null || kotvaSbaleni(u) !== u || !ladeniPrepinace.vyhonky) return;
		const roz = geometrieProRust(u, v.strom).roz, t = prahyRustu(u);
		const pred = polohaVetvePanelu(u, v.strom.uzly[j], roz, t, pohled.k);
		if (pred && (!roz.hloubka[j] || kresleneStromy.has(u)) && bodVeVolnePlose(pred.x, pred.y)) { zastavPohyb2d(); return; }
		const minimum = pred ? pohled.k : (veta ? t.vety : t.vetveOd) / t.jednotka * (1 + 1e-9);
		k = Math.max(pohled.k, minimum);
		const cil = polohaVetvePanelu(u, v.strom.uzly[j], roz, t, k);
		if (!cil) return;
		({ dx, dy } = cil);
	} else return;

	const s = meritkoZ(u), cx = sirka / 2, cy = vyska / 2;
	const x = cx + (wx * k + pohled.x - cx) * s + dx, y = cy + (wy * k + pohled.y - cy) * s + dy;
	const [xCile, yCile] = cilMimoKartu(x, y, poRozbaleni ? plochaVyberu(x) : plochaCileZTextu(), karta);
	const cil = { k, x: pohled.x + (xCile - x) / s, y: pohled.y + (yCile - y) / s };
	zastavPohyb2d();
	const letVetve: Let2d = { od: { ...pohled }, cil, start: performance.now(), trvani: TRVANI_PONORU,
		kotva: [wx, wy], maxLn: Math.log(MAX_POMER_SNIMKU), poTe: aktualizujCelek };
	if (p) p.letPonoru = letVetve;
	else if (panel) {
		panel.letKVetvi = letVetve;
		panel.letem = true;
		cilPonoru = panel.uzel;
	}
	let_ = letVetve;
	pozadujSnimek();
}
function zasahPoznamky(x: number, y: number) { return poznamka && poznamka.vysledek ? zasahNoteMap(poznamka.vysledek, x, y) : -1; }
function kresliPoznamku() {
	const p = poznamka!, u = p.uzel, sU = meritkoZ(u), n = p.strom.uzly.length;
	for (let j = 0; j < n; j++) { const xy = naObrazovku(px[u] + p.roz.x[j] * p.sPoz, py[u] + p.roz.y[j] * p.sPoz, sU); p.bodX[j] = xy[0]; p.bodY[j] = xy[1]; }
	// ztlumené okolí: stejné závoj jako u výběru (kresliVyber), vault zůstává pod ním vidět
	ctx.globalCompositeOperation = 'source-over';
	ctx.globalAlpha = 1;
	if (ladeniPrepinace.ztlumeniPoznamky) { ctx.fillStyle = 'rgba(4,6,16,0.8)'; ctx.fillRect(0, 0, sirka, vyska); }
	p.vysledek = kresliNoteMapu(ctx, { strom: p.strom, roz: p.roz, bodX: p.bodX, bodY: p.bodY, m: p.sPoz * pohled.k * sU, priblizeni: pohled.k / p.kOtevreni,
		barvy: barvyPoznamky(u), sirka, vyska, plochaPopisku: volnaPlochaPoznamky(), vybrany: p.vybranyUzel, buf: dendrit, sirkaTextu });
	aktualizujOvladaniPoznamky(p.vysledek.z);
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = 'source-over';
}
// První hlavní větev navazuje na barvu poznámky ve vaultu podle pravidla
// PRAVIDLO_BARVY_POZNAMKY: poznámka přímo v kořeni vaultu má ve vaultu barvu PALETY[].soubor, takže ji bere i první větev;
// poznámka ve složce bere základní barvu své kořenové složky (barva palety, ze které vault barvu poznámky odvozuje). 'presna' by
// u podsložky vzala posunutý odstín podsložky (mimo 8 barev palety) - otevřená volba Jaroslava (ladeni1b k2), přepíná se jen tady.
const PRAVIDLO_BARVY_POZNAMKY = 'zakladni' as 'zakladni' | 'presna';
function barvaVazbyPoznamky(u: number) {
	const paleta = PALETY[paletaIdx];
	if (u <= 0 || rodic[u] <= 0) return paleta.soubor;
	if (PRAVIDLO_BARVY_POZNAMKY === 'presna') return barva[u];
	let a = u;
	while (rodic[a] > 0) a = rodic[a];
	return barva[a];
}
function barvaVetve(zaklad: string, j: number) {
	return j <= 0 || j >= 16 ? zaklad : odstin(zaklad, (j % 2 ? 1 : -1) * 8 * Math.ceil(j / 2), (j % 3 - 1) * 0.06);
}
function barvyPoznamky(u: number) {
	const zaklad = barvaVazbyPoznamky(u);
	let barvy = cacheBarev.get(zaklad);
	if (!barvy) {
		barvy = Array.from({ length: 17 }, (_, j) => barvaVetve(zaklad, j));
		cacheBarev.set(zaklad, barvy);
	}
	return barvy;
}
// tlačítko jen u poznámky (typ 1) s hostitelem, který strom dodá (2D i 3D, C1); text vybraného uzlu jen přes textContent
function naplnPanelPoznamky(i: number) {
	const tlacitko = prvky.get('panel-notemap'), uzelEl = prvky.get('panel-uzel');
	if (!tlacitko || !uzelEl) return;
	const panel = typeof panelRustu !== 'undefined' ? panelRustu : null;
	const otevrena = poznamka?.uzel === i || panel?.uzel === i;
	tlacitko.hidden = !(i < pocet && typ[i] === 1) || !(otevrena || volby.pozadujStrom || volby.nactiStrom);
	tlacitko.textContent = otevrena ? textyNoteMap.zavritNoteMap : textyNoteMap.noteMap;
	tlacitko.setAttribute('aria-pressed', String(otevrena));
	const uzel = panel?.strom ? panel.strom.uzly[panel.vetev] : poznamka && poznamka.vybranyUzel >= 0 ? poznamka.strom.uzly[poznamka.vybranyUzel] : null;
	uzelEl.hidden = !uzel;
	uzelEl.textContent = uzel ? uzel.text : '';
	aktualizujKartu();
}
// × a Zrušit výběr s otevřenou Note map: nejdřív vrátí pohled a výběr z doby otevření, pak výběr zruší
function zrusVyber() {
	if (typeof panelRustu !== 'undefined' && panelRustu) { zavriPanelRustu(); return; }
	if (poznamka) zavriPoznamku();
	vyber(-1);
}
// Přepínač spravuje pouze rozložení. Panel, načtený strom, gesto i kamera zůstávají ve stejné instanci.
let listaCasti: HTMLElement | null = null;
let castTelefonu: CastTelefonu | null = null;
function nastavCastTelefonu(cast: CastTelefonu | null) {
	if (cast === castTelefonu) return;
	if (panelRustu) panelRustu.vyberOpusten = false;
	if (cast) {
		if (!listaCasti) {
			listaCasti = vytvorPrvek(dokument, 'div');
			listaCasti.className = 'notemap-casti';
			listaCasti.setAttribute('role', 'group');
			listaCasti.setAttribute('aria-label', textyNoteMap.noteMap);
			for (const [hodnota, nazev] of [['text', 'Text'], ['map', 'Map'], ['split', 'Split']] as const) {
				const b = vytvorPrvek(dokument, 'button');
				b.className = 'tlacitko';
				b.type = 'button';
				b.textContent = nazev;
				b.dataset.cast = hodnota;
				naslouchej(b, 'click', () => nastavCastTelefonu(hodnota));
				listaCasti.append(b);
			}
		}
		if (!castTelefonu) koren.append(listaCasti);
		koren.dataset.castTelefonu = cast;
		for (const el of Array.from(listaCasti.children)) {
			const b = el as HTMLButtonElement;
			b.setAttribute('aria-pressed', String(b.dataset.cast === cast));
		}
	} else {
		delete koren.dataset.castTelefonu;
		listaCasti?.remove();
	}
	castTelefonu = cast;
	volby.castTelefonu?.(cast);
	if (cast === 'map' || cast === 'split') srovnejVyber();
}
function rozmisteniTelefonu() {
	if (volby.castTelefonu && panelRustu && uzkaPlochaTelefonu()) nastavCastTelefonu(castTelefonu ?? panelRustu.posledniCast ?? 'text');
	else {
		if (volby.vzhledObsidian && panelRustu && castTelefonu) panelRustu.posledniCast = castTelefonu;
		nastavCastTelefonu(null);
	}
}
function zavriPanelRustu(obnovit = true) {
	const panel = panelRustu;
	if (!panel) return;
	panelRustu = null;
	vyberZTextu = null;
	nastavCastTelefonu(null);
	odhlasKlik();
	if (let_ && (let_ === panel.letOtevreni || let_ === panel.letKVetvi)) let_ = null;
	volby.otevrenaPoznamka?.(null);
	prvek('panel').classList.remove('s-notemap');
	if (obnovit && panel.letem) {
		cilPonoru = panel.cilPred;
		pouzijStavPohledu(panel.stavPred, false);
	} else if (obnovit) {
		vyber(panel.stavPred.vybrany === null ? -1 : cesta.indexOf(panel.stavPred.vybrany));
	} else naplnPanel();
	zneplatniStatiku();
}
function uzelSlotu(strom: StromPoznamky, slot: number) {
	if (slot === 16) return -1; // souhrn zastupuje několik sekcí
	const hlavni = strom.uzly.find(uzel => uzel.id > 0 && uzel.vetev === slot);
	if (hlavni) return hlavni.id;
	return slot === 0 ? strom.uzly.find(u => u.id > 0 && !(u.druh === 'nadpis' && u.uroven === 1))?.id ?? -1 : -1;
}
function vyberVetevPanelu(panel: PanelRustu, vetev: number, slot: number, zdroj?: 'text') {
	panel.vyberOpusten = false;
	panel.slot = slot;
	panel.vetev = slot >= 0 && panel.strom ? uzelSlotu(panel.strom, slot) : vetev;
	if (!zdroj) vyberZTextu = null;
	naplnPanel();
	if (panel.strom) volby.vybranUzelPoznamky?.(panel.strom.uzly[panel.vetev] ?? null, zdroj);
	pozadujSnimek();
}
function cilPanelu(u: number, prahy = prahyRustu(u)) {
	const k = kProTlacitko(u), [x0,y0,x1,y1] = volnaPlochaPoznamky(), s = meritkoZ(u);
	let fx = (x0+x1)/2, fy = (y0+y1)/2;
	// Při velkém f leží všechny začátky větví za okrajem. Přesuň první rozvětvení do volné plochy.
	if (kostra[u] != null) {
		const n = pocetSlotu(kostra[u]), delka = delkaKmene(prahy.cil, prahy, 1);
		const kmene = Array.from({length: n}, (_, j) => kmenVyhonku(cesta[u], j, n, delka));
		if (!kmene.some(b => Math.abs(b.dx) < (x1-x0)/2 && Math.abs(b.dy) < (y1-y0)/2)) {
			fx -= kmene[0].dx; fy -= kmene[0].dy;
		}
	}
	const x = sirka / 2 + (fx - sirka / 2) / s - px[u] * k;
	const y = vyska / 2 + (fy - vyska / 2) / s - py[u] * k;
	return { k, x, y };
}
// Až po příletu známe skutečné rozměry vykreslených nadpisů. Posun stačí jen tam,
// kde se do záběru vejdou společně. Měřítko a rozložení větví zůstanou stejné.
function srovnejPopisky(panel: PanelRustu) {
	panel.priOtevreni = false;
	if (!panel.letem || panel.vetev >= 0 || jeTelefon() || probihaGesto()) return;
	const boxy = popiskyStromu.filter(b => b.u === panel.uzel);
	if (!boxy.length) return;
	const [x0,y0,x1,y1] = volnaPlochaPoznamky();
	const posun = (od: number, po: number) => od <= po ? sevri(0, od, po) : 0;
	const dx = posun(x0 - Math.min(...boxy.map(b => b.x0)), x1 - Math.max(...boxy.map(b => b.x1)));
	const dy = posun(y0 - Math.min(...boxy.map(b => b.y0)), y1 - Math.max(...boxy.map(b => b.y1)));
	if (!dx && !dy) return;
	const s = meritkoZ(panel.uzel);
	pohled.x += dx / s; pohled.y += dy / s;
	kresliStatiku();
}
function otevriPanelPoznamky(u: number, vetev = -1, slot = -1) {
	if (u < 0 || typ[u] !== 1 || pozastaveno || (!volby.pozadujStrom && !volby.nactiStrom)) return;
	if (panelRustu?.uzel === u) {
		if (castTelefonu === 'map') nastavCastTelefonu('text');
		vyberVetevPanelu(panelRustu, vetev, slot);
		return;
	}
	const zacatek = performance.now();
	ukonciHistorii();
	const stavPred = panelRustu?.stavPred ?? stavPohledu();
	if (!stavPred) return;
	const cilPred = panelRustu?.cilPred ?? cilPonoru;
	const predchoziLet = panelRustu?.letem ?? false;
	if (panelRustu) zavriPanelRustu(false);
	prerusLet();
	zrusPlynulyZoom();
	odhlasKlik();
	if (vybrany !== u) vyber(u);
	const prahy = prahyRustu(u);
	const letet = slot < 0 && vetev < 0 && pohled.k * prahy.jednotka < prahy.vetveOd;
	const panel: PanelRustu = {
		uzel: u, vetev, slot, stavPred, cilPred, letem: letet || predchoziLet, strom: null,
		vrstva: vytvorPrvek(dokument, 'canvas').getContext('2d')!,
	};
	panelRustu = panel;
	if (volby.textyNoteMap?.casOtevreni) zacatekNoteMap = zacatek;
	rozmisteniTelefonu();
	prvek('panel').classList.add('s-notemap');
	naplnPanel();
	volby.nacitaPoznamku?.(cesta[u]);
	if (letet) {
		panel.priOtevreni = true;
		panel.letOtevreni = let_ = {od: {...pohled}, cil: cilPanelu(u, prahy), start: performance.now(), trvani: TRVANI_PONORU,
			kotva: [px[u],py[u]], maxLn: Math.log(MAX_POMER_SNIMKU), poTe: aktualizujCelek};
	}
	const ridic = new AbortController();
	cekajiciKlik = ridic;
	void pozadujStrom(u, 'klik', ridic.signal).then(strom => {
		if (ridic.signal.aborted || panelRustu !== panel) return;
		panel.strom = strom;
		if (panel.slot >= 0) panel.vetev = uzelSlotu(strom, panel.slot);
		const rust = rostouciStromy.get(u);
		if (rust?.vybrany && rust.hotovo && !rust.strom) pouzijStromProRust(u, rust, strom);
		naplnPanel();
		volby.otevrenaPoznamka?.(strom);
		if (panel.vetev >= 0) volby.vybranUzelPoznamky?.(strom.uzly[panel.vetev] ?? null);
		zneplatniStatiku();
	}, (chyba: unknown) => {
		if (ridic.signal.aborted || panelRustu !== panel) return;
		zavriPanelRustu();
		const objekt = chyba !== null && (typeof chyba === 'object' || typeof chyba === 'function');
		if (objekt && 'name' in chyba && chyba.name === 'AbortError') return;
		volby.upozorni?.(String(objekt && 'message' in chyba ? chyba.message ?? chyba : chyba));
	}).finally(() => { if (cekajiciKlik === ridic) cekajiciKlik = null; });
	zneplatniStatiku();
}
function prepniPoznamku() {
	if (vybrany < 0 || vybrany >= pocet || typ[vybrany] !== 1) return;
	if (poznamka && poznamka.uzel === vybrany) { navratDoVaultu(); return; }
	if (cekajiciKlik || (!volby.pozadujStrom && !volby.nactiStrom)) return;
	const u = vybrany, cil = cesta[u];
	const zacatek = performance.now();
	const ridic = new AbortController();
	cekajiciKlik = ridic;
	pozadujStrom(u,'klik',ridic.signal).then(strom => {
		if (ridic.signal.aborted || zniceno || cesta[vybrany] !== cil) return;
		const rust = rostouciStromy.get(u);
		if (rust?.vybrany && rust.hotovo && !rust.strom) pouzijStromProRust(u, rust, strom);
		if (otevriPoznamku(cil, strom) && volby.textyNoteMap?.casOtevreni) zacatekNoteMap = zacatek;
	}, (chyba: unknown) => {
		if (!ridic.signal.aborted && (chyba as Error)?.name !== 'AbortError') volby.upozorni?.(String((chyba as Error)?.message ?? chyba));
	}).finally(() => { if (cekajiciKlik === ridic) cekajiciKlik = null; });
}
function napojPoznamku() {
	aktualizujNastaveniPoznamky();
	const tlacitko = prvky.get('panel-notemap');
	if (tlacitko) naslouchej(tlacitko, 'click', () => {
		if (pohled3dAktivni || poznamka) prepniPoznamku();
		else if (panelRustu) zavriPanelRustu();
		else otevriPanelPoznamky(vybrany);
	});
	const zpet = prvky.get('notemap-zpet');
	if (zpet) naslouchej(zpet, 'click', () => navratDoVaultu());
	const karta = prvky.get('panel-karta');
	if (karta) naslouchej(karta, 'click', () => prepniKartu());
	for (let uroven = 0; uroven < UROVNE_ZOOMU.length; uroven++) {
		const b = prvky.get(`notemap-uroven-${uroven}`);
		if (b) naslouchej(b, 'click', () => ponorNaUroven(uroven));
	}
	const pole = prvky.get('vyhonky-od') as HTMLInputElement | undefined;
	if (pole) naslouchej(pole, 'change', () => {
		vyhonkyOd = omezNasobek(pole.valueAsNumber);
		uloz(KLIC.vyhonkyOd, vyhonkyOd);
		aktualizujNastaveniPoznamky();
		zneplatniStatiku();
	});
}
function aktualizujNastaveniPoznamky() {
	const pole = prvky.get('vyhonky-od') as HTMLInputElement | undefined;
	if (pole) { pole.max = String(P_MAX); pole.value = String(vyhonkyOd); }
	aktualizujKartu();
}
function ladeniPoznamky() {
	if (typeof panelRustu !== 'undefined' && panelRustu) {
		const p = panelRustu;
		const uzly = p.strom?.uzly ?? [];
		const roz = p.roz ?? rostouciStromy.get(p.uzel)?.roz;
		// Samostatná Note map má vlastní body a sémantické měřítko. Panel ve vaultu kreslí tahy a popisky.
		return {
			otevrena: true, panelRustu: true, cesta: cesta[p.uzel], uzel: p.uzel, uzlu: uzly.length, vybranyUzel: p.vetev,
			z: null, sPoz: null, kOtevreni: null, pozice: roz ? [Array.from(roz.x), Array.from(roz.y)] : [[], []],
			body: [], popisky: popiskyStromu.filter(b => b.u === p.uzel).map(({j: id, x0, y0, x1, y1}) => ({id, x0, y0, x1, y1})),
			vynechano: null, obalPlatna: null, druhy: uzly.map(u => u.druh), texty: uzly.map(u => u.text),
			bodyVsech: [[], []], rodicVetve: p.strom ? Array.from(rozlozNoteMap(p.strom).rodicVetve) : [], stavPred: { ...p.stavPred },
		};
	}
	if (!poznamka) return { otevrena: false };
	const p = poznamka, v = p.vysledek;
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const b of v ? v.body : []) { x0 = Math.min(x0, b.x - b.r); y0 = Math.min(y0, b.y - b.r); x1 = Math.max(x1, b.x + b.r); y1 = Math.max(y1, b.y + b.r); }
	for (const o of v ? v.popisky : []) { x0 = Math.min(x0, o.x0); y0 = Math.min(y0, o.y0); x1 = Math.max(x1, o.x1); y1 = Math.max(y1, o.y1); }
	return {
		otevrena: true, panelRustu: false, cesta: p.cesta, uzel: p.uzel, uzlu: p.strom.uzly.length, vybranyUzel: p.vybranyUzel, z: v ? v.z : null, sPoz: p.sPoz, kOtevreni: p.kOtevreni,
		pozice: [Array.from(p.roz.x), Array.from(p.roz.y)], body: v ? v.body.map((b) => ({ ...b })) : [], popisky: v ? v.popisky.map((o) => ({ ...o })) : [], vynechano: v ? v.vynechano : 0,
		obalPlatna: Number.isFinite(x0) ? [x0, y0, x1, y1] : null, druhy: p.strom.uzly.map((uzel) => uzel.druh), texty: p.strom.uzly.map((uzel) => uzel.text),
		bodyVsech: [Array.from(p.bodX), Array.from(p.bodY)], rodicVetve: Array.from(p.roz.rodicVetve),
		stavPred: p.stavPred ? { k: p.stavPred.k, x: p.stavPred.x, y: p.stavPred.y, vybrany: p.stavPred.vybrany } : null,
	};
}

// --- dynamická vrstva: ztlumení, zvýrazněné vazby, impulzy ---
function poziceUzlu(i: number) {
 if (typeof uzelVHistorii === 'function' && !uzelVHistorii(i)) return null;
 if (i >= pocet) { const bod = bodyTagu[i - pocet]; if (!bod) return null; const xy = tagNaObrazovku(bod.x, bod.y); return { id: i, x: xy[0], y: xy[1], r: bod.r, alfa: 1 }; }
	const k = individualni && individualni[i] ? i : viditelnyPredek(i);
	for (const v of viditelne) if (v.id === k) return v;
	return null;
}
function bodKrivky(ax: number, ay: number, cx: number, cy: number, bx: number, by: number, t: number) {
	const mt = 1 - t;
	return [mt * mt * ax + 2 * mt * t * cx + t * t * bx, mt * mt * ay + 2 * mt * t * cy + t * t * by];
}
function kresliVyber(cas: number) {
	const bezVyberu = () => { zasahyPopiskuVyberu = new Map<number, Obdelnik>(); uzlyPopiskuVyberu = []; klicVrstvyVyberu = ''; return false; };
	if (vybrany < 0 || vybrany >= pocet || !vyberVazby || typeof uzelVHistorii === 'function' && !uzelVHistorii(kotvaSbaleni(vybrany))) return bezVyberu();
	// Oddálení ponechá výběru vlastní polohu; sbalená větev jej zastoupí nejvyšším sbaleným předkem.
	const u = kotvaSbaleni(vybrany), s = meritkoZ(u), [x, y] = naObrazovku(px[u], py[u], s);
	const stred: Viditelny = { id: u, x, y, r: polomerBodu(u) * s, alfa: 1 };
	const paleta = PALETY[paletaIdx];
	ctx.globalCompositeOperation = 'source-over';
	ctx.fillStyle = 'rgba(4,6,16,0.8)';
	ctx.fillRect(0, 0, sirka, vyska);
	ctx.globalCompositeOperation = 'lighter';
	ctx.lineCap = 'round';
	const pozice = new Map<number, Viditelny>();
	for (const v of viditelne) pozice.set(v.id, v);
	const klic = vybrany + '|' + verzeStatiky;
	if (klic !== klicVrstvyVyberu) {
		klicVrstvyVyberu = klic;
		hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		hctx.globalCompositeOperation = 'source-over'; hctx.globalAlpha = 1;
		hctx.clearRect(0, 0, sirka, vyska);
		hctx.globalCompositeOperation = 'lighter'; hctx.lineCap = 'round'; hctx.lineJoin = 'round';
		// Hierarchie a její popisky zachovají dosavadní viditelnou kotvu.
		const hierarchie = poziceUzlu(vybrany);
		uzlyPopiskuVyberu = hierarchie ? [hierarchie, ...kresliHierarchii(hctx, hierarchie, pozice)] : [];
		if (hierarchie?.id !== stred.id) uzlyPopiskuVyberu.unshift(stred);
		hctx.globalCompositeOperation = 'source-over'; hctx.globalAlpha = 1;
	}
	ctx.globalAlpha = 1;
	ctx.drawImage(vrstvaHierarchie, 0, 0, sirka, vyska);
	const smery = [
		{ skupiny: seskupPodleKotvy(vyberVazby.ven), barva: paleta.ven, rgb: hexNaRgb(paleta.ven), odStredu: true },
		{ skupiny: seskupPodleKotvy(vyberVazby.dovnitr), barva: paleta.dovnitr, rgb: hexNaRgb(paleta.dovnitr), odStredu: false }
	];
	const impulzy: { ax: number; ay: number; cx: number; cy: number; bx: number; by: number; odStredu: boolean; pocet: number; rgb: number[]; barva: string; faze: number }[] = [];
	for (const s of smery) {
		const maxN = s.skupiny.length ? s.skupiny[0][1] : 1;
		s.skupiny.slice(0, 400).forEach(([kotvaId, n], poradi) => {
			const cil = pozice.get(kotvaId);
			if (!cil || kotvaId === stred.id) return;
			const sila = Math.log2(n + 1) / Math.log2(maxN + 1);
			const [cx, cy] = krivkaMezi(stred.x, stred.y, cil.x, cil.y, kotvaId * 7 + (s.odStredu ? 1 : 2));
			ctx.strokeStyle = s.barva;
			ctx.globalAlpha = 0.18 + 0.42 * sila;
			ctx.lineWidth = 0.8 + 2.2 * sila;
			ctx.beginPath(); ctx.moveTo(stred.x, stred.y); ctx.quadraticCurveTo(cx, cy, cil.x, cil.y); ctx.stroke();
			kresliZari(ctx, cil.x, cil.y, cil.r * 2.6, barvaRgb[cil.id], barva[cil.id], true, 1);
			kresliZari(ctx, cil.x, cil.y, cil.r * 3.2, s.rgb, s.barva, false, 0.5);
			if (poradi < 48) impulzy.push({ ax: stred.x, ay: stred.y, cx, cy, bx: cil.x, by: cil.y, odStredu: s.odStredu, pocet: 1 + Math.min(2, Math.round(sila * 2)), rgb: s.rgb, barva: s.barva, faze: odchylka(String(kotvaId), 'faze') });
		});
	}
	kresliZari(ctx, stred.x, stred.y, Math.max(stred.r * 3.4, 18), barvaRgb[stred.id], barva[stred.id], true, 1);
	kresliZari(ctx, stred.x, stred.y, Math.max(stred.r * 5, 30), [255, 255, 255], 'bila', false, 0.5);
	for (const im of impulzy) {
		for (let j = 0; j < im.pocet; j++) {
			let t = ((cas / 2600) + im.faze + j / im.pocet) % 1;
			if (t < 0) t += 1;
			const [x, y] = im.odStredu ? bodKrivky(im.ax, im.ay, im.cx, im.cy, im.bx, im.by, t) : bodKrivky(im.bx, im.by, im.cx, im.cy, im.ax, im.ay, t);
			kresliZari(ctx, x, y, 6, im.rgb, im.barva, true, 0.9);
		}
	}
	ctx.globalAlpha = 1;
	ctx.globalCompositeOperation = 'source-over';
	kresliPopiskyVyberu(ctx, uzlyPopiskuVyberu);
	ctx.globalAlpha = 1;
	return impulzy.length > 0;
}
// Hierarchie výběru nad ztlumením: cesta ke kořeni (nadřazené, každý další stupeň slabší) a přímí potomci (podřazené).
// Kreslí jen spojení, jejichž oba konce jsou na plátně jako samostatné body; vrací uzly k popiskům (rodič, pak děti od nejtěžšího).
function kresliHierarchii(c: CanvasRenderingContext2D, stred: Viditelny, pozice: Map<number, Viditelny>) {
	const naPlatne = (id: number) => { const v = pozice.get(id); return v && v.alfa > 0.5 ? v : null; };
	const spoj = (a: number, b: number, alfa: number) => {
		if (typ[b] === 0) { kresliVetev(c, a, b, alfa); kresliVetev(c, a, b, alfa * 0.6); return; }
		const sa = meritkoZ(a), [ax, ay] = naObrazovku(px[a], py[a], sa), [bx, by] = naObrazovku(px[b], py[b], meritkoZ(b));
		c.globalAlpha = alfa * 0.9;
		c.strokeStyle = barva[b];
		c.lineWidth = Math.min(6, Math.max(1.2, tloustka[b] * pohled.k * sa));
		c.beginPath(); pridejStopku(c, ax, ay, a === 0 ? null : smer[a], bx, by, smer[b]); c.stroke();
	};
	const popisky = [];
	let alfa = 1;
	for (let d = stred.id, a = rodic[d]; a >= 0; d = a, a = rodic[a], alfa *= 0.65) {
		const v = naPlatne(a);
		if (!v) break;
		spoj(a, d, alfa);
		kresliZari(c, v.x, v.y, v.r * 2.8, barvaRgb[a], barva[a], true, alfa);
		if (!popisky.length) popisky.push(v);
	}
	// vybraný uzel není na plátně sám za sebe (stred = jeho viditelný předek): jeho děti nejsou vidět
	if (stred.id !== vybrany) return popisky;
	const deti = [];
	for (const d of potomci[vybrany]) { const v = naPlatne(d); if (v) deti.push(v); }
	// stovky stopek v aditivním režimu by splynuly do bílého klínu, proto slábnou s počtem
	const tlum = Math.min(1, 6 / Math.sqrt(deti.length || 1));
	for (const v of deti) {
		spoj(vybrany, v.id, tlum);
		kresliZari(c, v.x, v.y, v.r * 2.8, barvaRgb[v.id], barva[v.id], true, Math.max(0.5, tlum));
	}
	deti.sort((p, q) => vaha[q.id] - vaha[p.id]);
	return popisky.concat(deti);
}
// Popisky výběru, rodiče a dětí nad ztlumením; co se nevejde vedle bodu bez překryvu, se vynechá.
function kresliPopiskyVyberu(c: CanvasRenderingContext2D, uzly: Viditelny[]) {
	zasahyPopiskuVyberu = new Map<number, Obdelnik>();
	const zabrane: number[][] = [], strop = sirka < 500 ? 10 : 24;
	c.globalCompositeOperation = 'source-over';
	c.globalAlpha = 1;
	c.textBaseline = 'middle';
	c.lineWidth = 3;
	c.strokeStyle = 'rgba(4,6,16,0.9)';
	// kotoučky zvýrazněných bodů jsou obsazené: popisek je nesmí zakrýt, jinak by na bod pod ním nešlo kliknout
	for (const v of uzly) zabrane.push([v.x - v.r - 2, v.y - v.r - 2, v.x + v.r + 2, v.y + v.r + 2]);
	let nakresleno = 0;
	for (const v of uzly) {
		if (nakresleno >= strop) break;
		const velikost = velikostPopisku(v.id), pismo = pismoPopisku(v.id, velikost), w = sirkaTextu(c, jmeno[v.id], pismo), h = velikost * 0.65, y = v.y + 1;
		const volno = (x: number) => x >= 0 && x + w <= sirka && y - h >= 0 && y + h <= vyska
			&& !zabrane.some((o) => x - 3 < o[2] && x + w + 3 > o[0] && y - h < o[3] && y + h > o[1]);
		let x = v.x + v.r + 6;
		if (!volno(x)) { x = v.x - v.r - 6 - w; if (!volno(x)) continue; }
		zabrane.push([x - 3, y - h, x + w + 3, y + h]);
		zasahyPopiskuVyberu.set(v.id, { x0: x, y0: y - velikost * 0.6, x1: x + w, y1: y + velikost * 0.6 });
		c.font = pismo;
		c.strokeText(jmeno[v.id], x, y);
		c.fillStyle = rgbNaCss(barvaRgb[v.id].map((ch) => Math.round(ch + (255 - ch) * 0.7)), 1);
		c.fillText(jmeno[v.id], x, y);
		nakresleno++;
	}
}

function uzelVHistorii(i: number): boolean { return !historie || i < pocet && historie.osa.poradi[i] < odhaleno(historie.osa, historie.cas); }
function alfaHistorie(i: number): number { return historie ? alfaRealne(historie.osa, historie.narozeni, i, performance.now()) : 1; }
// Ruční režim zůstává součástí diagnostiky přehrávání.
function rucniHistorie() {
	if (typeof panelRustu !== 'undefined' && panelRustu) panelRustu.letem = false;
	if (historie) historie.rucni = true;
}
function prepniHistorii() {
 if (historie) { ukonciHistorii(); return; }
 if (typeof poznamka !== 'undefined' && poznamka) zavriPoznamku();
 if (typeof panelRustu !== 'undefined' && panelRustu) zavriPanelRustu();
 const cerstvyVznik = volby.nactiVznik ? volby.nactiVznik() : zdrojovaData.vznik;
 if (!cerstvyVznik || !fitHotov) return;
 const ulozeny = stavPohledu(), zacatek = performance.now();
 const uzly: Uzel[] = Array.from({ length: pocet }, (_, i) => [rodic[i] < 0 ? null : rodic[i], jmeno[i], typ[i] as 0 | 1 | 2, vaha[i], cesta[i]]);
 const vznik = new Array<NonNullable<DataMapy['vznik']>[number]>(pocet).fill(null);
 cerstvyVznik.forEach((zaznam, i) => { if (indexyZdroje[i] >= 0) vznik[indexyZdroje[i]] = zaznam; });
 const osa = pripravHistorii(uzly, vznik);
 historiePripravaMs = performance.now() - zacatek;
 if (!osa.soubory.length) return;
 let_ = null;
 if (pohled3dAktivni) pohled3d!.celek(true); else celek2d();
 const ted = performance.now(), narozeni = new Float64Array(osa.soubory.length).fill(Infinity); narozeni[0] = ted;
 const rychlost = nactiRychlost(nacti(KLIC.rychlostHistorie), osa.soubory.length);
 historie = { osa, narozeni, rychlost, cas: 0, posledni: ted, pauza: false, rucni: false, stav: ulozeny };
 (prvek('historie-rychlost') as HTMLInputElement).value = String(polohaRychlosti(rychlost, osa.soubory.length));
 zobrazOvladaniHistorie(osa.soubory.length > 1);
 aktualizujRychlost();
 if (!varovaniHistorie && diagnostikaVzniku(vznik, Array.from(typ)).podilNejcastejsihoDne > 0.5) { varovaniHistorie = true; volby.upozorni?.(textyAnimace.historieVarovani); }
 posledniOdhaleno = -1;
 const tlacitko = prvek('historie'); tlacitko.title = textyAnimace.historieStop; tlacitko.setAttribute('aria-label', textyAnimace.historieStop); tlacitko.setAttribute('aria-pressed', 'true');
 prvek('historie-stitek').hidden = false;
 zneplatniStatiku();
}
function ukonciHistorii() {
 if (!historie) return;
 historie = null;
 const tlacitko = prvek('historie'); tlacitko.title = textyAnimace.historie; tlacitko.setAttribute('aria-label', textyAnimace.historie); tlacitko.setAttribute('aria-pressed', 'false');
 prvek('historie-stitek').hidden = true;
 zobrazOvladaniHistorie(false);
 zneplatniStatiku();
}
// Lišta se zalomí třídou místo CSS :has (Obsidian Score card: :has zhoršuje invalidaci selektorů).
function zobrazOvladaniHistorie(viditelne: boolean) {
 const ovladani = prvek('historie-ovladani');
 ovladani.hidden = !viditelne;
 ovladani.parentElement?.classList.toggle('s-historii', viditelne);
}
function aktualizujRychlost() {
 if (!historie) return;
 prvek('historie-rychlost-popis').textContent = textyAnimace.historieRychlost(historie.rychlost, zbyvaHistorie(historie.osa, historie.cas, historie.rychlost));
}
function krokHistorie(cas: number): boolean {
 if (!historie) return false;
 const h = historie;
 posunHistorii(h, h.osa, cas, nasobicRychlosti(h.rychlost, h.osa.soubory.length) * rychlostHistorie);
 aktualizujRychlost();
 const n = odhaleno(h.osa, h.cas), soubor = h.osa.soubory[n - 1];
 if (n !== posledniOdhaleno) { posledniOdhaleno = n; statikaSpinava = true; }
 prvek('historie-stitek').textContent = textyAnimace.historieStitek(h.osa.vznik[soubor]!.cas, n);
 if (h.cas >= h.osa.trvani) { ukonciHistorii(); return false; }
 return !h.pauza || cas < h.narozeni[n - 1] + konstantyHistorie().nabehMs;
}
function bodyZaberuHistorie(jenOdhalene: boolean) {
 const body: { x: number; y: number; s: number; r: number }[] = [];
 const projdi = (i: number, alfa: number) => {
  // Stejná viditelnost jako Celek (prizpusobPohled, VIDITELNE_OD 0,3): slabší bod Celek do okraje nepočítá a může ležet
  // i za hranou plochy, takže záběr přehrávání ani měřidlo „uvnitř plochy" ho nesmí držet.
  if (alfa < 0.3 || jenOdhalene && !uzelVHistorii(i)) return;
  const s = meritkoZ(i), [x, y] = naObrazovku(px[i], py[i], s);
  body.push({ x, y, s, r: polomerBodu(i) * s });
  if (typ[i] !== 0 || i !== 0 && sbalene.has(cesta[i])) return;
  const t = hladce((rozestup[i] * pohled.k * s - PRAH_ROZESTUPU * 0.55) / (PRAH_ROZESTUPU * 0.9));
  if (t < 1 && alfa * (1 - t) >= 0.3) {
   const [x, y] = naObrazovku(podCx[i], podCy[i], s);
   body.push({ x, y, s, r: Math.min(70, Math.max(5, podR[i] * pohled.k * s * 1.15 + 3)) * 0.45 });
  }
  for (const d of potomciKresleni[i]) projdi(d, alfa * t);
 };
 projdi(0, 1);
 return body;
}
function obalHistorie(jenOdhalene: boolean): ObalHistorie {
 let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
 for (const { x, y, r } of bodyZaberuHistorie(jenOdhalene)) {
  x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
 }
 return { x0, y0, x1, y1 };
}
// --- animační smyčka (běží jen když se něco hýbe) ---
// jediné místo, kde se žádá snímek: zničená nebo pozastavená instance (nulová plocha, skrytý list) nic neplánuje
function naplanujSnimek() {
	if (zniceno || pozastaveno) { smyckaBezi = false; idSnimku = 0; return; }
	smyckaBezi = true;
	idSnimku = okno.requestAnimationFrame(snimek);
}
let klicCelku = '', meritkoCelku = 1;
function aktualizujCelek() {
 if (!fitHotov || !pohled3d && pohled3dAktivni) return;
 // během letu (2D let_, 3D přelet kamery) popisek stojí, konec letu ho aktualizuje sám (krokLetu → poTe, mozek3d krokPreletu)
 if (let_ || pohled3dAktivni && pohled3d!.ladeni.leti) return;
 let detail = false;
  // Detail jen když jeho let viditelně změní záběr (detailZmeniZaber), jinak Overview a klik dělá Celek
  if (pohled3dAktivni) detail = vybrany >= 0 && pohled3d!.jeCelek() && pohled3d!.detailZmeniZaber(vybrany);
  else {
   const klic = [sirka, vyska, natazeni, hloubkaZapnuta, pocet, ...sbalene, ...(typeof tagy !== 'undefined' && tagy.length ? viditelneTagy().uzly : [])].join('|');
   if (klic !== klicCelku) {
    const pred = pohled, fitPred = kFit, obrazPred = fitObrazovka;
    prizpusobPohled(); meritkoCelku = pohled.k;
    pohled = pred; kFit = fitPred; fitObrazovka = obrazPred; klicCelku = klic;
   }
   detail = vybrany >= 0 && pohled.k <= meritkoCelku * 1.01;
   if (detail) detail = detailZmeniZaber(vybrany);
  }
 const tlacitko = prvek('celek');
 const popisek = detail ? texty.detail : texty.celek;
 const titulek = detail ? texty.detailTitulek : texty.celekTitulek;
 if (tlacitko.textContent !== popisek) tlacitko.textContent = popisek;
 if (tlacitko.title !== titulek) tlacitko.title = titulek;
}
function pozadujSnimek() {
 aktualizujCelek();
	if (pohled3dAktivni) { pohled3d!.pozadujSnimek(); return; }
	if (smyckaBezi) return;
	naplanujSnimek();
}
function snimek(cas: number) {
	idSnimku = 0;
	if (zniceno) { smyckaBezi = false; return; }
	// smyčka rozběhnutá před přepnutím do 3D (impulzy výběru) by jinak dál kreslila schované plátno; návrat do 2D ji spustí znovu
	if (pohled3dAktivni) { smyckaBezi = false; return; }
	const zacatekSnimku = performance.now();
	let dalsi = krokHistorie(cas);
	if (let_) { dalsi = krokLetu(cas) || dalsi; }
	// typeof: testy vyřezávají snímek ze zdroje bez stavu Note map
	if (typeof krokZoomu === 'function' && krokZoomu()) dalsi = true;
	if (statikaSpinava) kresliStatiku();
	if (!let_ && typeof panelRustu !== 'undefined' && panelRustu?.strom) {
		if (panelRustu.priOtevreni) srovnejPopisky(panelRustu);
		if (panelRustu.poLetuSrovnat) {
			const poRozbaleni = panelRustu.poLetuSrovnat === 'karta';
			panelRustu.poLetuSrovnat = false;
			srovnejVyber(poRozbaleni);
			if (let_) dalsi = true;
		}
	}
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	ctx.globalCompositeOperation = 'source-over';
	ctx.globalAlpha = 1;
	ctx.clearRect(0, 0, sirka, vyska);
	ctx.drawImage(statika, 0, 0, sirka, vyska);
	if (historie) for (const v of viditelne) {
  const nabeh = alfaHistorie(v.id);
  if (nabeh < 1) kresliZari(ctx, v.x, v.y, v.r * 4, barvaRgb[v.id], barva[v.id], true, Math.sin(nabeh * Math.PI));
 }
	// otevřená Note map nahrazuje vrstvu výběru: ztlumené okolí a strom poznámky
	if (typeof poznamka !== 'undefined' && poznamka) kresliPoznamku();
	else if ((typeof panelRustu === 'undefined' || !panelRustu) && kresliVyber(cas)) dalsi = true;
	if (kresliTagy2d(cas)) dalsi = true;
	if (typeof panelRustu !== 'undefined' && panelRustu) zvyrazniStromPanelu(ctx, panelRustu);
	zmerSnimek(zacatekSnimku);
 posledniSnimekHistorieMs = performance.now() - zacatekSnimku;
	if (dalsi) naplanujSnimek(); else smyckaBezi = false;
}
// měřidlo pro měření na zařízení: ms od vzniku instance do prvního snímku, ms prvního snímku po výběru, paměť kde je
function zmerSnimek(zacatekSnimku: number) {
 snimku++;
	const ted = performance.now();
	let zmena = false;
	if (meridlo.prvniSnimekMs === null) { meridlo.prvniSnimekMs = ted - casVzniku; zmena = true; }
	if (meridloCekaVyber) { meridloCekaVyber = false; meridlo.snimekVyberuMs = ted - zacatekSnimku; zmena = true; }
	if (zacatekNoteMap !== undefined && (poznamka || (panelRustu?.strom && kresleneStromy.has(panelRustu.uzel)))) {
		meridlo.otevreniNoteMapMs = ted - zacatekNoteMap;
		zacatekNoteMap = undefined;
		zmena = true;
	}
	if (!zmena) return;
	const pamet = okno.performance && (okno.performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
	meridlo.pametMB = pamet && pamet.usedJSHeapSize ? pamet.usedJSHeapSize / 1048576 : null;
	const casti = [texty.prvniSnimek(meridlo.prvniSnimekMs.toFixed(0))];
	if (meridlo.snimekVyberuMs !== null) casti.push(texty.snimekVyberu(meridlo.snimekVyberuMs.toFixed(1)));
	if (meridlo.otevreniNoteMapMs !== undefined) casti.push(`${textyNoteMap.casOtevreni} ${meridlo.otevreniNoteMapMs.toFixed(0)} ms`);
	if (meridlo.pametMB !== null) casti.push(`${meridlo.pametMB.toFixed(0)} MB`);
	prvek('meridlo').textContent = casti.join(' · ');
}

// --- let na uzel (hledání nebo klik) ---
// viditelný zástupce uzlu podle sbalení (nejvyšší sbalený předek, jako viditelnaKotva ve 3D): uzel uvnitř sbalené větve se nekreslí
function kotvaSbaleni(i: number) {
	let k = i;
	for (let a = rodic[i]; a > 0; a = rodic[a]) if (sbalene.has(cesta[a])) k = a;
	return k;
}
// Referenční měřítko letu Detail z Celku. Aktuální přiblížení zohlední až cilLetu.
function kDetail(u: number) {
	let potrebnyK = meritkoCelku;
	for (let a = rodic[u]; a >= 0; a = rodic[a]) if (rozestup[a] > 0) potrebnyK = Math.max(potrebnyK, (PRAH_ROZESTUPU * 2.2) / rozestup[a]);
	if (typ[u] === 0 && rozestup[u] > 0) potrebnyK = Math.max(potrebnyK, (PRAH_ROZESTUPU * 1.6) / rozestup[u]);
	// poznámka: aspoň měřítko, od kterého jí jádro kreslí popisek 
	if (typ[u] !== 0 && rozestup[rodic[u]] > 0) potrebnyK = Math.max(potrebnyK, kPopiskuListu(u));
	return omezK(potrebnyK, -1, true);
}
function cilLetu(u: number) {
	const k = Math.max(pohled.k, kDetail(u));
	return { k, x: sirka / 2 - px[u] * k, y: vyska / 2 - py[u] * k };
}
// Detail (let na kotvu výběru) viditelně změní záběr : přiblíží nad Celek o víc než 1 % (tolerance popisku),
// nebo posune kotvu do středu o víc než 1 % menšího rozměru plochy; posun bez perspektivy hloubky, jako cíl letu
function detailZmeniZaber(i: number) {
 if (i >= pocet) return true;
	const u = kotvaSbaleni(i), c = cilLetu(u);
	return c.k > meritkoCelku * 1.01 || Math.hypot(px[u] * pohled.k + pohled.x - sirka / 2, py[u] * pohled.k + pohled.y - vyska / 2) > Math.min(sirka, vyska) * 0.01;
}
// zachovejVetve = Detail (B5): nerozbalí předky a míří na viditelného zástupce vybraného uzlu ; výběr až po startu letu,
// takže popisek Celek/Detail se během letu nemění
function letNa(i: number, vyberHned = false, zachovejVetve = false) {
 if (typeof rucniHistorie === 'function') rucniHistorie();
 if (i >= pocet) {
  const bod = bodyTagu[i - pocet]; if (!bod) return;
  vyber(i);
  if (pohled3dAktivni) { pohled3d!.letNa(i); return; }
  const k = omezK(Math.max(pohled.k, kFit * 2));
  let_ = { od: { ...pohled }, cil: cilTagu(bod, k), start: performance.now(), trvani: 750, poTe: () => aktualizujCelek() };
  pozadujSnimek(); return;
 }
	if (!zachovejVetve) {
		for (let a = rodic[i]; a > 0; a = rodic[a]) sbalene.delete(cesta[a]);
		ulozSbalene();
	}
	if (pohled3dAktivni) { statikaSpinava = true; pohled3d!.zneplatni(); pohled3d!.letNa(i); if (vyberHned || !zachovejVetve) vyber(i); return; }
	const u = zachovejVetve ? kotvaSbaleni(i) : i;
	const cil = cilLetu(u);
	let_ = { od: { ...pohled }, cil, start: performance.now(), trvani: 750, poTe: () => { if (!vyberHned && !zachovejVetve) vyber(i); aktualizujCelek(); } };
	if (vyberHned) vyber(i);
	pozadujSnimek();
}
function celek2d() {
	if (!fitHotov || pozastaveno) return;
	prerusLet();
	const pred = pohled, kFitPred = kFit, fitPred = fitObrazovka;
	prizpusobPohled();
	const cil = { ...pohled };
	pohled = pred; kFit = kFitPred; fitObrazovka = fitPred;
	let_ = { od: { ...pohled }, cil, start: performance.now(), trvani: 750, poTe: () => aktualizujCelek() };
	pozadujSnimek();
}
// --- plynulý zoom gesty (B5 k2, D3b) ---
// Rozdělí krok gesta na snímky při růstu i v otevřené Note map.
function plynulyZoom() { return !!poznamka || kostra.length > 0; }
function zaradZoom(x: number, y: number, faktor: number) {
	const ln = Math.log(faktor);
	if (!Number.isFinite(ln) || ln === 0) return;
	const posledni = frontaZoomu[frontaZoomu.length - 1];
	// stejná kotva a směr: sloučit (kotva je bod plátna, priblizK ji drží na místě, takže pořadí kroků nehraje roli)
	if (posledni && posledni.x === x && posledni.y === y && Math.sign(posledni.ln) === Math.sign(ln)) posledni.ln += ln;
	else frontaZoomu.push({ ln, x, y });
	pozadujSnimek();
}
function zrusPlynulyZoom() { frontaZoomu = []; cilSevreni = null; }
// krok ve snímku: sevření (k cíli, kotva = bod pod prsty), pak fronta kolečka; celkem nejvýš ln(MAX_POMER_SNIMKU). true = zbývá.
// Let má přednost: rozpracovaný zoom gesta zahodí (let gesto stejně přerušilo prerusLet, nový let je nový pokyn).
function krokZoomu(): boolean {
	if (!frontaZoomu.length && !cilSevreni) return false;
	if (let_ || pozastaveno) { zrusPlynulyZoom(); return false; }
	const k0 = pohled.k, maxLn = Math.log(MAX_POMER_SNIMKU);
	if (cilSevreni) {
		const c = cilSevreni, krok = Math.min(k0 * MAX_POMER_SNIMKU, Math.max(k0 / MAX_POMER_SNIMKU, c.k));
		const k = meritkoGesta(krok, c.mx, c.my), pomer = k / c.sk;
		if (typeof rucniHistorie === 'function') rucniHistorie();
		pohled = { k, x: c.mx - (c.sx - c.px) * pomer, y: c.my - (c.sy - c.py) * pomer };
		if (k === c.k || k === k0) cilSevreni = null;
		zneplatniStatiku();
	}
	let zbyva = maxLn - Math.abs(Math.log(pohled.k / k0));
	while (frontaZoomu.length && zbyva > 1e-12) {
		const z = frontaZoomu[0], krok = Math.sign(z.ln) * Math.min(Math.abs(z.ln), zbyva), pred = pohled.k;
		priblizK(z.x, z.y, Math.exp(krok));
		z.ln -= krok; zbyva -= Math.abs(krok);
		// mez omezK: zbytek kroku by nic nezměnil
		if (Math.abs(z.ln) < 1e-9 || pohled.k === pred) frontaZoomu.shift();
	}
	if (!probihaGesto()) zachytPosunMapy();
	return frontaZoomu.length > 0 || cilSevreni !== null;
}
function prerusLet() {
	const preruseny = let_;
	let_ = null;
	if (preruseny) preruseny.poTe();
	return preruseny;
}
function krokLetu(cas: number) {
	let t = hladce(Math.min(1, (cas - let_!.start) / let_!.trvani));
	const rozsahLn = Math.log(let_!.cil.k) - Math.log(let_!.od.k);
	// let Note map (B5): postup za snímek nejvýš maxLn v ln měřítka; vault lety (bez maxLn a kotvy) beze změny (D4)
	if (let_!.maxLn !== undefined) { if (Math.abs(rozsahLn) > 0) t = Math.min(t, (let_!.u ?? 0) + let_!.maxLn / Math.abs(rozsahLn)); let_!.u = t; }
	const lnK = Math.log(let_!.od.k) + rozsahLn * t;
	const kotva = let_!.kotva;
	if (kotva) {
		// poloha kotvy před perspektivou (svět × k + posun) lineárně mezi začátkem a cílem; posun z ní a z měřítka snímku
		const k = Math.exp(lnK), od = let_!.od, cil = let_!.cil;
		const lx = kotva[0] * od.k + od.x + (kotva[0] * cil.k + cil.x - kotva[0] * od.k - od.x) * t, ly = kotva[1] * od.k + od.y + (kotva[1] * cil.k + cil.y - kotva[1] * od.k - od.y) * t;
		pohled = { k, x: lx - kotva[0] * k, y: ly - kotva[1] * k };
	} else pohled = { k: Math.exp(lnK), x: let_!.od.x + (let_!.cil.x - let_!.od.x) * t, y: let_!.od.y + (let_!.cil.y - let_!.od.y) * t };
	statikaSpinava = true;
	if (t >= 1) { pohled = { ...let_!.cil }; const hotovo = let_!.poTe; let_ = null; kresliStatiku(); hotovo(); return false; }
	return true;
}

// --- obnova pohledu po návratu (Zpět v Obsidianu, P6) ---
// vybraný uzel, který v datech není = zůstane úvodní pohled (obnovPohled ho na hotové ploše vrátí). Stejně otočené a natažené
// rozložení: jiný rozměr drží střed plochy nad týmž bodem mapy. Jinak otočené či natažené rozložení (srovnejOrientaci podle plochy:
// uložený posun souřadnicím uzlů neodpovídá): výběr a měřítko zůstanou, vybraný uzel se hned vystředí, bez výběru se měřítko změní
// kolem středu plochy 
// obnovit3d = false (zavření Note map): jen 2D pohled a výběr, kamera a režim 3D zůstanou, jak jsou
// pohled, který obnoví stav (i = index stav.vybrany v datech, -1 = bez výběru) pro návrat z Note map (B5). Tentýž výpočet má
// pouzijStavPohledu přímo v sobě: testy (b3f, b9-k2) ji vyřezávají ze zdroje samotnou, bez této funkce; změnu dělej v obou.
function pohledZeStavu(stav: StavPohledu, i: number): Pohled {
	const k = omezK(stav.k);
	if ((stav.vyska > stav.sirka) !== otoceno || stav.natazeni !== natazeni) {
		if (i >= 0) return i >= pocet ? cilTagu(bodyTagu[i - pocet], k) : { k, x: sirka / 2 - px[i] * k, y: vyska / 2 - py[i] * k };
		return { k, x: sirka / 2 - (sirka / 2 - pohled.x) * (k / pohled.k), y: vyska / 2 - (vyska / 2 - pohled.y) * (k / pohled.k) };
	}
	return { k, x: stav.x + (sirka - stav.sirka) / 2, y: stav.y + (vyska - stav.vyska) / 2 };
}
function pouzijStavPohledu(stav: StavPohledu, obnovit3d = true) {
	const i = stav.vybrany === null ? -1 : cesta.indexOf(stav.vybrany);
	if (stav.vybrany !== null && i < 0) return false;
	let_ = null;
	const k = omezK(stav.k);
	if ((stav.vyska > stav.sirka) !== otoceno || stav.natazeni !== natazeni) {
		if (i >= 0) pohled = i >= pocet ? cilTagu(bodyTagu[i - pocet], k) : { k, x: sirka / 2 - px[i] * k, y: vyska / 2 - py[i] * k };
		else pohled = { k, x: sirka / 2 - (sirka / 2 - pohled.x) * (k / pohled.k), y: vyska / 2 - (vyska / 2 - pohled.y) * (k / pohled.k) };
	} else pohled = { k, x: stav.x + (sirka - stav.sirka) / 2, y: stav.y + (vyska - stav.vyska) / 2 };
	vyber(i);
	if (obnovit3d) {
		rezimObnovy = stav.rezim ?? '2d';
		kameraObnovy = stav.kamera3d ?? null;
		if (pohled3d) { pohled3d.obnovKameru(kameraObnovy); nastavPohled(rezimObnovy, false, false); rezimObnovy = null; }
	}
	zneplatniStatiku();
	return true;
}
function stavPohledu(): StavPohledu | null {
 if (typeof historie !== 'undefined' && historie) return historie.stav;
 // s otevřenou Note map hostitel ukládá pohled vaultu z doby otevření (Zpět vrátí vault, ne přiblížení na poznámku)
 if (typeof poznamka !== 'undefined' && poznamka && poznamka.stavPred) return poznamka.stavPred;
	if (cekajiciPohled) return platnyStavPohledu(cekajiciPohled);
	if (!fitHotov || !plochaPohledu[0] || !plochaPohledu[1]) return null;
	return { x: pohled.x, y: pohled.y, k: pohled.k, sirka: plochaPohledu[0], vyska: plochaPohledu[1], natazeni, vybrany: vybrany >= 0 ? cesta[vybrany] : null, ...(pohled3dAktivni ? { rezim: '3d' as const, ...(pohled3d?.stavKamery() ? { kamera3d: pohled3d.stavKamery()! } : {}) } : {}) };
}
// neplatný nebo cizí objekt se ignoruje (pohled zůstane); platný stav s cestou, která v datech není, zahodí čekající stav, let
// i výběr a vrátí úvodní pohled: na hotové ploše hned, jinak s první plochou . Platný stav na pozastavené
// ploše nebo ploše bez rozměru počká na první fit s plochou, jinak by se vystředil vůči nulové šířce 
function obnovPohled(stav: unknown) {
	if (zniceno) return;
	const platny = platnyStavPohledu(stav);
	if (!platny) return;
	const chybi = ladeni.pripraveno && platny.vybrany !== null && cesta.indexOf(platny.vybrany) < 0;
	if (!chybi && (pozastaveno || bezPlochy)) { cekajiciPohled = platny; let_ = null; fitHotov = false; return; }
	if (!chybi) { if (fitHotov && ladeni.pripraveno) pouzijStavPohledu(platny); else cekajiciPohled = platny; return; }
	cekajiciPohled = null;
	let_ = null;
	vyber(-1);
	if (fitHotov && !pozastaveno) prvniFit(); else fitHotov = false;
}

// --- ovládání plátna ---
function zasah(x: number, y: number) {
 for (const bod of zasahyTagu) if (Math.hypot(x - bod.x, y - bod.y) <= Math.max(14, bod.r + 6)) return bod.index;
	// pořadí: kotouček zvýrazněného bodu, popisek výběru (leží nad ztlumenými body), pak běžné hledání bodu a statické popisky
	let bod = -1, bodD = Infinity;
	for (const v of uzlyPopiskuVyberu) { const d = Math.hypot(v.x - x, v.y - y); if (d <= v.r + 2 && d < bodD) { bodD = d; bod = v.id; } }
	if (bod >= 0) return bod;
	for (const [id, o] of zasahyPopiskuVyberu) if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1) return id;
	let nej = -1, nejD = Infinity;
	for (const v of viditelne) {
		const d = Math.hypot(v.x - x, v.y - y);
		const tolerance = Math.max(v.r + 6, 14);
		if (d <= tolerance && d - v.r * 0.3 < nejD) { nejD = d - v.r * 0.3; nej = v.id; }
	}
	if (nej >= 0) return nej;
	for (const [id, o] of zasahyPopisku) if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1) return id;
	return -1;
}
function dvojitaAkce(i: number) {
	if (i < 0 || i >= pocet) return;
	if (typ[i] === 0) prepniSbaleni(i); else otevriVObsidianu(i);
}
// bod události v souřadnicích plátna: v Obsidianu plátno nezačíná v rohu okna (odsazený nebo rozdělený pohled)
function bodPlatna(e: MouseEvent) {
	const obdelnik = platno.getBoundingClientRect();
	return [e.clientX - obdelnik.left, e.clientY - obdelnik.top];
}
function zrusDrzeni() { if (casovacDrzeni) { okno.clearTimeout(casovacDrzeni); casovacDrzeni = null; } }
// dotyk u svislého okraje obrazovky (ne kořene: v rozděleném pohledu je okraj listu uvnitř obrazovky) patří hostiteli; myš a pero ne
function uOkrajeObrazovky(e: PointerEvent) {
	if (e.pointerType !== 'touch') return false;
	const sirkaOkna = okno.innerWidth || 0;
	return sirkaOkna > 0 && (e.clientX < OKRAJ_OBSIDIANU || e.clientX > sirkaOkna - OKRAJ_OBSIDIANU);
}
// klávesnice na telefonu : když visualViewport (překryvná klávesnice, iOS) odkryje jen část kořene, kořen dostane
// třídu klavesnice a proměnné --mozek-vrch-viditelne / --mozek-vyska-viditelne; CSS tím posune lištu hledání do viditelné části
// a zkrátí seznam výsledků. Viditelnou část si jádro drží i pro sledujKlavesnici (zmenšený list na Androidu je celý viditelný).
function prepocitejViditelnouCast() {
 if (!prvek('panel-menu').hidden) zmerMenuPanelu();
	const vv = okno.visualViewport;
	if (zniceno || !vv) return;
	const obdelnik = koren.getBoundingClientRect();
	const vrch = Math.max(0, vv.offsetTop - obdelnik.top), spodek = Math.min(obdelnik.height, vv.offsetTop + vv.height - obdelnik.top);
	const viditelna = spodek - vrch;
	viditelnaCast = { vrch, vyska: Math.max(0, viditelna) };
	const klavesnice = viditelna > 0 && obdelnik.height - viditelna > PRAH_KLAVESNICE;
	koren.classList.toggle('klavesnice', klavesnice);
	if (klavesnice) {
		koren.style.setProperty('--mozek-vrch-viditelne', `${Math.round(vrch)}px`);
		koren.style.setProperty('--mozek-vyska-viditelne', `${Math.round(viditelna)}px`);
	} else {
		koren.style.removeProperty('--mozek-vrch-viditelne');
		koren.style.removeProperty('--mozek-vyska-viditelne');
	}
}
// Klávesnice je dočasné zakrytí plochy, ne nová plocha . Android při ní zmenší okno, tedy i list (na telefonu
// z mezizkoušky až na ~18 px výšky, víc než o klávesnici), iOS jen visualViewport. Dřív to ResizeObserver bral jako novou plochu:
// srovnejOrientaci přepočítala natažení a otočení, prizpusobPohled napasoval mapu do plochy pod lištou, která v nízkém listu neexistuje
// (max(1, výška − lišta − okraje) = 1 px), měřítko i kFit iterací spadly k nule (4e-31) a mapa zmizela; po zavření nový fit zahodil
// pohled. Teď plátno po dobu klávesnice drží rozměr plochy před ní (kořen ho jen ořízne), rozložení, pohled, kFit i stav pro Zpět se
// nemění a plátno se jen posune, aby střed plochy (kam míří úvodní pohled, let i perspektiva) ležel ve středu viditelné části.
// Začátek: plocha zakrytá o víc než PRAH_KLAVESNICE při stejné šířce, fokusu v textovém poli mapy (hledání; fokus v editoru jiného
// panelu by na PC zmrazil plochu při obyčejném zmenšení listu) a poklesu okna nebo visualViewportu o víc než PRAH_KLAVESNICE proti
// ploše bez klávesnice . Konec: okno i viewport zpět
// (nebo kořen na plné výšce bez zakrytí), jiná šířka bez otočení okna, nulová plocha; ověřuje se i po focusout z pole mapy a po změně
// viditelnosti listu (klávesnice zavřená bez události viewportu). Nezakrytá plocha přežije skrytí listu (návrat během klávesnice ji
// převezme zpět) a otočení okna s klávesnicí z ní odvodí novou (F2). Vrací 'klavesnice' (rozměr se nezpracuje), 'drzena' (plátno drží
// novou nebo vrácenou nezakrytou plochu, rozměr převezmi), 'konec' (zakrytí skončilo, rozměr zpracuj) nebo 'ne'.
const TYPY_BEZ_KLAVESNICE = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'];
function fokusVTextovemPoliMapy() {
	const prvekFokusu = dokument.activeElement as HTMLElement | null;
	if (!prvekFokusu || !koren.contains(prvekFokusu)) return false;
	if (prvekFokusu.isContentEditable || prvekFokusu.tagName === 'TEXTAREA') return true;
	return prvekFokusu.tagName === 'INPUT' && !TYPY_BEZ_KLAVESNICE.includes((prvekFokusu as HTMLInputElement).type);
}
function zapamatujOkno() {
	const vv = okno.visualViewport;
	oknoBezKlavesnice = { sirka: okno.innerWidth || 0, vyska: okno.innerHeight || 0, vvSirka: vv ? vv.width : 0, vvVyska: vv ? vv.height : 0 };
}
// pokles výšky okna a visualViewportu proti oknu bez klávesnice; po otočení je plnou výškou dřívější šířka
function poklesOkna(poOtoceni = false) {
	const o = oknoBezKlavesnice, vv = okno.visualViewport;
	const plneOkno = poOtoceni ? o.sirka : o.vyska, plnyViewport = poOtoceni ? o.vvSirka : o.vvVyska;
	return Math.max(0, plneOkno - (okno.innerHeight || 0), vv ? plnyViewport - vv.height : 0);
}
// --keyboard-height (Obsidian mobil) na kořeni nebo předcích v px; 0 = není, nulová nebo nečitelná (jiná jednotka než px)
function vyskaKlavesniceHostitele() {
	for (let prvek: HTMLElement | null = koren; prvek; prvek = prvek.parentElement) {
		const hodnota = parseFloat(okno.getComputedStyle(prvek).getPropertyValue('--keyboard-height'));
		if (hodnota > 0) return hodnota;
	}
	return 0;
}
// časovač kontroly držení : běží jen během držení na viditelném listu; zastaví ho uvolnění, pauza (skrytí) a destroy
function spustKontroluDrzeni() {
	if (kontrolaDrzeni !== null || zniceno || pozastaveno || !plochaPredKlavesnici) return;
	kontrolaDrzeni = okno.setInterval(() => {
		if (zniceno || pozastaveno || !plochaPredKlavesnici) { zastavKontroluDrzeni(); return; }
		poZmeneViewportu();
	}, KONTROLA_DRZENI_MS);
}
function zastavKontroluDrzeni() {
	if (kontrolaDrzeni !== null) { okno.clearInterval(kontrolaDrzeni); kontrolaDrzeni = null; }
}
function drzPlochu(s: number, v: number) {
	plochaPredKlavesnici = true;
	setCssStyles(platno, { width: `${s}px` });
	setCssStyles(platno, { height: `${v}px` });
	spustKontroluDrzeni();
}
function pustPlochu() {
	plochaPredKlavesnici = false;
	zastavKontroluDrzeni();
	for (const vlastnost of ['width', 'height', 'transform']) platno.style.removeProperty(vlastnost);
}
// střed držené plochy do středu viditelné části kořene; bez držení nic
function posunPlatna() {
	if (plochaPredKlavesnici) setCssStyles(platno, { transform: `translateY(${Math.round(viditelnaCast.vrch + viditelnaCast.vyska / 2 - vyska / 2)}px)` });
	for (const nazev of ['platno3d', 'popisky3d']) {
		const c = prvek(nazev);
		for (const vlastnost of ['width', 'height', 'transform']) setCssStyles(c, { [vlastnost]: platno.style[vlastnost as 'width' | 'height' | 'transform'] });
	}
}
function sledujKlavesnici(): 'klavesnice' | 'drzena' | 'konec' | 'ne' {
	if (zniceno || !okno.visualViewport) return 'ne';
	const sirkaKorene = koren.clientWidth, vyskaKorene = koren.clientHeight;
	// skrytý list (nulová plocha): plátno se pustí, nezakrytá plocha zůstane pro návrat s klávesnicí
	if (sirkaKorene === 0 || vyskaKorene === 0) {
		if (!plochaPredKlavesnici) return 'ne';
		pustPlochu();
		return 'konec';
	}
	const pokles = poklesOkna(), zKlavesnice = pokles > PRAH_KLAVESNICE;
	// Obsidian může list zmenšit jen paddingem bez poklesu okna i viewportu; klávesnicí je pak pokles
	// kořene stejné šířky o víc než PRAH_KLAVESNICE při kladném --keyboard-height (panel s nulovou hodnotou zůstává nová plocha, F1)
	const zHostitele = !zKlavesnice && sirkaKorene === sirka && vyska - vyskaKorene > PRAH_KLAVESNICE ? vyskaKlavesniceHostitele() : 0;
	const jmenovatel = zKlavesnice ? pokles : zHostitele;   // pomer na px poklesu okna nebo výšky klávesnice, nikdy nula
	if (!plochaPredKlavesnici) {
		if (!zKlavesnice && !zHostitele) { nezakryta = null; return 'ne'; }
		// návrat skrytého listu, klávesnice pořád otevřená: plocha je nezakrytá plocha před skrytím, ne zmenšený kořen
		if (nezakryta && !skrytoHostitelem && fitHotov && sirkaKorene === nezakryta.sirka && nezakryta.vyska - viditelnaCast.vyska > PRAH_KLAVESNICE) {
			drzPlochu(nezakryta.sirka, nezakryta.vyska);
			return 'drzena';
		}
		if (!fitHotov || pozastaveno || vyska - viditelnaCast.vyska <= PRAH_KLAVESNICE || sirkaKorene !== sirka || !fokusVTextovemPoliMapy()) return 'ne';
		nezakryta = { sirka, vyska, pomer: Math.max(0, vyska - vyskaKorene) / jmenovatel };
		drzPlochu(sirka, vyska);
		return 'klavesnice';
	}
	if (sirkaKorene !== sirka) {
		// otočení s klávesnicí (okno změnilo šířku): nová nezakrytá výška = kořen + pokles okna v nové orientaci × pomer; okno bez
		// klávesnice se otočí s ním. Jen jiná šířka panelu (okno stejné) držení ukončí jako dřív.
		if (nezakryta && Math.abs((okno.innerWidth || 0) - oknoBezKlavesnice.sirka) > PRAH_KLAVESNICE) {
			const poklesPoOtoceni = poklesOkna(true), vv = okno.visualViewport, o = oknoBezKlavesnice;
			const novaVyska = Math.round(vyskaKorene + nezakryta.pomer * poklesPoOtoceni);
			oknoBezKlavesnice = { sirka: okno.innerWidth || 0, vyska: o.sirka, vvSirka: vv.width, vvVyska: o.vvSirka };
			if (poklesPoOtoceni > PRAH_KLAVESNICE && novaVyska - viditelnaCast.vyska > PRAH_KLAVESNICE) {
				nezakryta = { ...nezakryta, sirka: sirkaKorene, vyska: novaVyska };
				drzPlochu(sirkaKorene, novaVyska);
				return 'drzena';
			}
		}
		pustPlochu();
		nezakryta = null;
		return 'konec';
	}
	if ((!zKlavesnice && !zHostitele) || (vyskaKorene >= vyska && vyska - viditelnaCast.vyska <= PRAH_KLAVESNICE)) {
		pustPlochu();
		nezakryta = null;
		return 'konec';
	}
	if (nezakryta) nezakryta.pomer = Math.max(0, vyska - vyskaKorene) / jmenovatel;
	return 'klavesnice';
}
function bodVyberu(panel: PanelRustu) {
	if (!panel.strom || panel.vetev < 0) return null;
	const u = panel.uzel, roz = geometrieProRust(u, panel.strom).roz;
	return polohaVetvePanelu(u, panel.strom.uzly[panel.vetev], roz, prahyRustu(u), pohled.k);
}
// Překryvy měříme při ručním pohybu. V okamžiku resize už má DOM nové rozměry.
function zachytPosunMapy() {
	if (!panelRustu || panelRustu.vetev < 0 || castTelefonu === 'text') return;
	const bod = bodVyberu(panelRustu);
	panelRustu.vyberOpusten = !bod || !viditelnyBod(bod.x, bod.y, plochaVyberu(bod.x), volby.kartaVyberuNoteMap?.() ?? null);
}
function vyberNaPlatne(panel: PanelRustu) {
	if (!panel.strom || panel.vetev < 0) return false;
	if (let_ || castTelefonu === 'text') return true;
	if (panel.vyberOpusten) return false;
	const bod = bodVyberu(panel);
	return bod && bodVObdelniku(bod.x, bod.y, [0, 0, sirka, vyska]);
}
// převzetí rozměru kořene (nebo držené nezakryté plochy): nová plocha, první fit, nebo přepočet orientace
function prevezmiRozmer() {
	let predchozi = { ...pohled };
	const [puvodniSirka, puvodniVyska] = plochaPohledu;
	const puvodniOtoceni = otoceno, puvodniNatazeni = natazeni;
	const srovnat = typeof panelRustu !== 'undefined' && panelRustu && !probihaGesto() && vyberNaPlatne(panelRustu);
	zmenVelikost();
	if (pozastaveno) return;
	if (!fitHotov) { prvniFit(); return; }
	const zmenaRozlozeni = srovnejOrientaci();
	if (!zmenaRozlozeni && sirka === puvodniSirka && vyska === puvodniVyska) { pohled3d?.obnovVelikost(); return; }
	// Cíl letu ještě patří původní ploše. Dokončení musí vybrat výsledek hledání dřív, než převedeme jeho střed .
	if (let_) {
		const dokoncenyLet = let_;
		let_ = null;
		pohled = { ...dokoncenyLet.cil };
		dokoncenyLet.poTe();
		predchozi = { ...pohled };
	}
	// Fit obnoví jen meze zoomu. Bod pod středem se převádí přes základní rozložení; výběr centrujeme jen při otočení.
	const wx = (puvodniSirka / 2 - predchozi.x) / predchozi.k, wy = (puvodniVyska / 2 - predchozi.y) / predchozi.k;
	const zakladX = puvodniOtoceni ? wy / puvodniNatazeni : wx / puvodniNatazeni, zakladY = puvodniOtoceni ? -wx : wy;
	const centrujVyber = vybrany >= 0 && otoceno !== puvodniOtoceni;
	const stredX = centrujVyber ? px[vybrany] : otoceno ? -zakladY : zakladX * natazeni;
	const stredY = centrujVyber ? py[vybrany] : otoceno ? zakladX * natazeni : zakladY;
	if (zmenaRozlozeni) { zavislostiCache = null; kotva = null; prizpusobPohled(); }
	const k = omezK(predchozi.k);
	pohled = { k, x: sirka / 2 - stredX * k, y: vyska / 2 - stredY * k };
	// Rozdělení listu může změnit rozestup i práh větví. Přepočítej také posun dlouhého kmene.
	if (typeof volby !== 'undefined' && volby.vzhledObsidian && panelRustu?.letem && panelRustu.letOtevreni && !vyberZTextu) {
		pohled = cilPanelu(panelRustu.uzel);
		aktualizujCelek();
	}
	// Rozpracované gesto má souřadnice ze staré plochy a po resize by obnovený pohled přepsalo.
	zrusDrzeni(); zrusGesto();
	pohled3d?.obnovVelikost();
	if (srovnat) srovnejVyber();
	zneplatniStatiku();
}
// konec klávesnice hlášený viewportem (nebo zjištěný časovačem držení) zpracuje rozměr hned (kořen se mohl mezitím změnit)
function poZmeneViewportu() {
	prepocitejViditelnouCast();
	const klavesnice = sledujKlavesnici();
	if (klavesnice === 'konec' || klavesnice === 'drzena') prevezmiRozmer();
	posunPlatna();
}
// každý posluchač jde přes předanou registraci a do seznamu instance, aby ho destroy() odebral i bez hostitele
function naslouchej<K extends keyof GlobalEventHandlersEventMap>(cil: EventTarget, typ: K, fn: (udalost: GlobalEventHandlersEventMap[K]) => void, dalsi?: AddEventListenerOptions) { posluchace.push({ cil, typ, fn: fn as EventListener, volby: dalsi }); registruj(cil, typ, fn as EventListener, dalsi); }
function napojOvladani() {
	const ukazatele = new Map<number, { x: number; y: number }>();
	probihaGesto = () => ukazatele.size > 0;
	let tazeni = false, start: { x: number; y: number; px: number; py: number; prerusenyLet?: Let2d | null } | null = null, sevreni: { d: number; k: number; sx: number; sy: number; px: number; py: number } | null = null, posledniTap = { cas: 0, x: 0, y: 0, uzel: -1 };
	zrusGesto = () => { posledniTap.cas = 0; ukazatele.clear(); start = null; sevreni = null; tazeni = false; platno.classList.remove('tahnu'); if (typeof zrusPlynulyZoom === 'function') zrusPlynulyZoom(); };   // pointerup po pauze pak nic nevybere
	naslouchej(platno, 'pointerdown', (e) => {
		if (e.button !== 0) return;   // jen primární tlačítko: dotyk a hrot pera mají 0, pravé a prostřední myši i tlačítko pera ne (review B3d r2)
		if (uOkrajeObrazovky(e)) return;   // okraj obrazovky nech Obsidianu (swipe panelů): bez zachycení, tažení i podržení
		if (typeof panelRustu !== 'undefined' && panelRustu) panelRustu.poLetuSrovnat = panelRustu.priOtevreni = false;
		const prerusenyLet = prerusLet();   // gesto přebírá právě zobrazený pohled, bez dalšího kroku letu
		if (typeof zrusPlynulyZoom === 'function') zrusPlynulyZoom();   // nové gesto začíná z právě zobrazeného pohledu (tažení počítá od start.px, zbytek kroku by ho posunul)
		platno.setPointerCapture(e.pointerId);
		const [x, y] = bodPlatna(e);
		ukazatele.set(e.pointerId, { x, y });
		zavriVysledky();
		if (ukazatele.size === 1) {
			start = { x, y, px: pohled.x, py: pohled.y, prerusenyLet };
			tazeni = false;
			zrusDrzeni();
			casovacDrzeni = okno.setTimeout(() => { casovacDrzeni = null; tazeni = true; if (!poznamka) dvojitaAkce(zasah(x, y)); }, 550);
		} else if (ukazatele.size === 2) {
			posledniTap.cas = 0;
			zrusDrzeni();
			const [a, b] = [...ukazatele.values()];
			sevreni = { d: Math.hypot(a.x - b.x, a.y - b.y), k: pohled.k, sx: (a.x + b.x) / 2, sy: (a.y + b.y) / 2, px: pohled.x, py: pohled.y };
			tazeni = true;
		}
	});
	naslouchej(platno, 'pointermove', (e) => {
		if (!ukazatele.has(e.pointerId)) return;
		const [x, y] = bodPlatna(e), predchozi = ukazatele.get(e.pointerId)!;
		ukazatele.set(e.pointerId, { x, y });
		if (ukazatele.size === 2 && sevreni) {
			const [a, b] = [...ukazatele.values()];
			const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
			rucniHistorie();
			const pozadovane = sevreni.k * Math.pow(d / Math.max(1, sevreni.d), CITLIVOST_SEVRENI);
			// Cíl sevření provede snímek po krocích kolem středu prstů.
			if (typeof plynulyZoom === 'function' && plynulyZoom()) { cilSevreni = { k: pozadovane, mx, my, sk: sevreni.k, sx: sevreni.sx, sy: sevreni.sy, px: sevreni.px, py: sevreni.py }; pozadujSnimek(); return; }
			const k = omezK(pozadovane), pomer = k / sevreni.k;
			pohled = { k, x: mx - (sevreni.sx - sevreni.px) * pomer, y: my - (sevreni.sy - sevreni.py) * pomer };
			zneplatniStatiku();
			return;
		}
		if (ukazatele.size === 1 && start) {
			const dx = x - start.x, dy = y - start.y;
			const zacina = !tazeni && Math.hypot(dx, dy) > 5;
			if (zacina) { tazeni = true; posledniTap.cas = 0; zrusDrzeni(); platno.classList.add('tahnu'); }
			if (tazeni) {
				if (typeof rucniHistorie === 'function') rucniHistorie();
				// plynulý zoom (B5 k2): tažení přírůstkem, ať nepřepíše posun, který mezitím udělal krok zoomu dojíždějící po sevření;
				// první krok tažení a vault se vstupem A počítají od začátku gesta jako dřív (D4)
				if (!zacina && typeof plynulyZoom === 'function' && plynulyZoom()) { pohled.x += x - predchozi.x; pohled.y += y - predchozi.y; } else { pohled.x = start.px + dx; pohled.y = start.py + dy; }
				zneplatniStatiku();
			}
		}
	});
	const konec = (e: PointerEvent) => {
		if (!ukazatele.has(e.pointerId)) return;
		if (e.type === 'pointercancel') posledniTap.cas = 0;
		ukazatele.delete(e.pointerId);
		zrusDrzeni();
		platno.classList.remove('tahnu');
		// konec sevření se zbytkem cíle: dojede ho fronta kolečka kolem posledního bodu pod prsty (zbylý prst táhne přírůstkem)
		// (posun pod prsty se provede hned: měřítko nemění, kotva sevření je pak v posledním bodě pod prsty)
		if (typeof cilSevreni !== 'undefined' && cilSevreni) {
			const c = cilSevreni, pomer = pohled.k / c.sk;
			cilSevreni = null;
			pohled = { k: pohled.k, x: c.mx - (c.sx - c.px) * pomer, y: c.my - (c.sy - c.py) * pomer };
			zneplatniStatiku();
			zaradZoom(c.mx, c.my, c.k / pohled.k);
		}
		if (ukazatele.size === 0) {
			if (tazeni && typeof panelRustu !== 'undefined' && panelRustu) zachytPosunMapy();
			if (!tazeni && start && e.type === 'pointerup') {
				const ted = performance.now();
				const [x, y] = bodPlatna(e);
				// otevřená Note map: klik vybírá jen její uzly (prázdno výběr uzlu zruší), ztlumený vault na klik nereaguje
				if (poznamka) { vyberUzelPoznamky(zasahPoznamky(x, y)); posledniTap = { cas: 0, x: 0, y: 0, uzel: -1 }; }
				else {
					const i = typeof panelRustu !== 'undefined' && panelRustu ? -1 : zasah(x, y);
					if (typeof kresleneSloty !== 'undefined' && (kresleneSloty.size || rostouciStromy.size) && klikNaRostouciVetev(x, y, i)) posledniTap.cas = 0;
					else if (typeof panelRustu === 'undefined' || !panelRustu) {
						const dvojity = posledniTap.uzel >= 0 && posledniTap.cas > 0 && ted - posledniTap.cas < 350 && Math.hypot(x - posledniTap.x, y - posledniTap.y) < 24;
						if (dvojity) { let_ = start.prerusenyLet!; if (let_) pozadujSnimek(); dvojitaAkce(posledniTap.uzel); posledniTap = { cas: 0, x: 0, y: 0, uzel: -1 }; }
						else { if (i >= 0) letNa(i, true); else vyber(-1); posledniTap = { cas: ted, x, y, uzel: i }; }
					}
				}
			}
			start = null; sevreni = null; tazeni = false;
		} else if (ukazatele.size === 1) {
			const [z] = [...ukazatele.values()];
			start = { x: z.x, y: z.y, px: pohled.x, py: pohled.y };
			sevreni = null; tazeni = true;
		}
	};
	naslouchej(platno, 'pointerup', konec);
	naslouchej(platno, 'pointercancel', konec);
	naslouchej(platno, 'wheel', (e) => {
		if (typeof panelRustu !== 'undefined' && panelRustu && volby.vzhledObsidian && !volby.castTelefonu) panelRustu.poLetuSrovnat = false;
		prerusLet();
		posledniTap.cas = 0;
		e.preventDefault();
		const faktor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
		const [x, y] = bodPlatna(e);
		// Kolečko při růstu i v Note map používá týž limit kroku jako sevření.
		if (typeof plynulyZoom === 'function' && plynulyZoom()) zaradZoom(x, y, faktor); else priblizK(x, y, faktor);
	}, { passive: false });
	naslouchej(platno, 'dblclick', (e) => e.preventDefault());
	// překryvná klávesnice: visualViewport hlásí zmenšení a posun viditelné části; posluchače jdou přes registraci jako ostatní.
	// Přepočet hned po připojení : instance může vzniknout nad už zmenšeným viewportem (list otevřený s klávesnicí)
	// a žádná událost by pak nepřišla
	// konec klávesnice hlášený viewportem zpracuje rozměr hned (poZmeneViewportu)
	if (okno.visualViewport) {
		naslouchej(okno.visualViewport, 'resize', poZmeneViewportu);
		naslouchej(okno.visualViewport, 'scroll', poZmeneViewportu);
	}
	prepocitejViditelnouCast();   // stav při připojení
	// rozměry z kontejneru pohledu (observer na něm), ne z okna: změna velikosti panelu, skrytí listu (nulová plocha) i návrat; viditelnost listu navíc hlásí hostitel (nastavViditelnost).
	// Změna geometrie kořene mění i jeho viditelnou část : kořen zmenšený na plně viditelnou výšku bez události viewportu musí třídu klavesnice a posun odložit
	// Klávesnice (sledujKlavesnici) se pozná dřív, než se rozměr převezme: zmenšení kvůli ní plochu nemění.
	function poZmeneVelikosti() {
		prepocitejViditelnouCast();
		if (sledujKlavesnici() !== 'klavesnice') prevezmiRozmer();
		posunPlatna();
	}
	pozorovatel = new okno.ResizeObserver(poZmeneVelikosti);
	pozorovatel.observe(kontejner);
	// fokus opustil pole mapy: držení plochy se ověří znovu, klávesnice se mohla zavřít bez události viewportu 
	naslouchej(koren, 'focusout', () => { if (plochaPredKlavesnici) poZmeneViewportu(); });
	// Escape jen z pohledu (plátno má tabindex, hledání je uvnitř kořene), ne z celého dokumentu
	naslouchej(koren, 'keydown', (e) => {
		if (e.key === 'Escape') { if (!prvek('panel-menu').hidden) { zavriMenuPanelu(); e.stopPropagation(); } else if (!prvek('vysledky').hidden) zavriVysledky(); else if (typeof panelRustu !== 'undefined' && panelRustu) zavriPanelRustu(); else if (poznamka) navratDoVaultu(); else vyber(-1); }
	});
}

// --- hledání ---
function zavriVysledky() { prvek('vysledky').hidden = true; }
function hledej(dotaz: string) {
	const seznam = prvek('vysledky');
	const q = bezDiakritiky(dotaz.trim());
	if (q.length < 2 && !q.startsWith('#')) { zavriVysledky(); return; }
	const shody = [];
	for (let i = 1; i < pocet; i++) {
        if (q.startsWith('#')) continue;
		const poz = hledaciJmeno[i].indexOf(q);
		if (poz < 0) continue;
		shody.push({ i, skore: (poz === 0 ? 0 : 1) * 100 + (typ[i] === 0 ? 0 : 10) + jmeno[i].length });
		if (shody.length > 400) break;
	}
	if (typeof tagy !== 'undefined') tagy.forEach((tag, index) => { if (shodaTagu(tag.name, q)) shody.push({ i: pocet + index, skore: tag.name.length }); });
	shody.sort((a, b) => a.skore - b.skore);
	seznam.replaceChildren();
	if (!shody.length) { const li = vytvorPrvek(dokument, 'li'); li.className = 'prazdne'; li.textContent = texty.nicNenalezeno; seznam.append(li); }
	for (const { i } of shody.slice(0, 12)) {
		const li = vytvorPrvek(dokument, 'li');
		const nazev = vytvorPrvek(dokument, 'span'); nazev.className = 'nazev'; nazev.textContent = (i >= pocet ? '◇ ' : typ[i] === 0 ? '▣ ' : '· ') + jmeno[i];
		const cestaEl = vytvorPrvek(dokument, 'span'); cestaEl.className = 'cesta'; cestaEl.textContent = i >= pocet ? `${tagy[i - pocet].notes.length} ${texty.notes}` : cesta[i];
		li.append(nazev, cestaEl);
		li.dataset.uzel = String(i);
		seznam.append(li);
	}
	seznam.hidden = false;
}

// --- UI ---
function napojMenuPanelu() {
 naslouchej(koren, 'keydown', (e) => {
  if (e.key === 'Escape' && !prvek('panel-menu').hidden) { e.preventDefault(); e.stopPropagation(); zavriMenuPanelu(); }
  else if (e.key.toLowerCase() === 'r') zavriMenuPanelu();
 }, { capture: true });
 naslouchej(koren, 'focusout', (e) => { if (e.relatedTarget && !koren.contains(e.relatedTarget as Node)) zavriMenuPanelu(); });
 naslouchej(koren, 'pointerdown', (e) => { if (!(e.target as Element).closest('.mozek-panel-menu, .panel-cisla')) zavriMenuPanelu(); }, { capture: true });
 naslouchej(prvek('panel-cisla'), 'click', (e) => {
  const tlacitko = (e.target as Element).closest<HTMLButtonElement>('button[data-seznam]');
  if (tlacitko && !tlacitko.disabled) otevriMenuPanelu(tlacitko.dataset.seznam!);
 });
 naslouchej(prvek('panel-menu'), 'click', (e) => {
  const tlacitko = (e.target as Element).closest<HTMLButtonElement>('button[data-uzel]');
  if (tlacitko) letZPanelu(Number(tlacitko.dataset.uzel));
 });
 naslouchej(prvek('panel-zpet'), 'click', () => {
  let predchozi: string | undefined;
  while ((predchozi = historiePanelu.pop()) !== undefined) {
   const i = cesta.indexOf(predchozi);
   if (i >= 0) { letZPanelu(i, true); return; }
  }
  naplnPanel();
 });
}
function napojUI() {
	if (volby.obnov) naslouchej(prvek('obnovit'), 'click', () => volby.obnov?.());
	const nastaveni = prvek('nastaveni'), tlacitko = prvek('nastaveni-tlacitko');
	naslouchej(tlacitko, 'click', () => { nastaveni.hidden = !nastaveni.hidden; tlacitko.setAttribute('aria-expanded', String(!nastaveni.hidden)); });
 for (const klic of ['tagLinks', 'allTags'] as const) {
  const pole = prvek(klic); pole.checked = nacti('mozek.' + klic) === '1';
  naslouchej(pole, 'change', () => {
   if (klic === 'tagLinks') tagLinks = pole.checked; else allTags = pole.checked;
   uloz('mozek.' + klic, pole.checked ? '1' : '0'); zneplatniStatiku();
  });
 }
	const ostatni = prvek('ostatni');
	ostatni.checked = ostatniZapnute;
	naslouchej(ostatni, 'change', () => nastavOstatni(ostatni.checked));
	const zavislosti = prvek('zavislosti');
	zavislosti.value = String(hustotaVazeb);
	naslouchej(zavislosti, 'change', () => { hustotaVazeb = nactiHustotu(zavislosti.value); zavislostiZapnute = hustotaVazeb > 0; uloz(KLIC.zavislosti, String(hustotaVazeb)); if (!zavislostiZapnute) prvek('zavislosti-info').textContent = ''; zneplatniStatiku(); });
	const hloubka3d = prvek('hloubka');
	hloubka3d.checked = hloubkaZapnuta;
	naslouchej(hloubka3d, 'change', () => nastavHloubku(hloubka3d.checked));
	naslouchej(prvek('rozbalit-vse'), 'click', () => { sbalene = new Set(); ulozSbalene(); naplnPanel(); zneplatniStatiku(); });
	naslouchej(prvek('sbalit-vse'), 'click', () => {
		sbalene = new Set();
		for (let i = 1; i < pocet; i++) if (typ[i] === 0 && potomci[i].length) sbalene.add(cesta[i]);
		ulozSbalene(); naplnPanel(); zneplatniStatiku();
	});
	const paleta = prvek('paleta');
	paleta.value = String(paletaIdx);
	naslouchej(paleta, 'change', () => { paletaIdx = Number(paleta.value) || 0; uloz(KLIC.paleta, String(paletaIdx)); obarvi(); zneplatniStatiku(); });
	const hledat = prvek('hledat');
	naslouchej(hledat, 'input', () => hledej(hledat.value));
	// jeden delegovaný posluchač na seznamu : položky se s každým dotazem vyměňují a registrace na každé z nich by u hostitele i v seznamu instance zůstala až do destroy
	naslouchej(prvek('vysledky'), 'click', (e) => {
		const cilKliku = e.target as Element | null;
		const polozka = cilKliku && typeof cilKliku.closest === 'function' ? (cilKliku.closest<HTMLElement>('li[data-uzel]')) : null;
		if (!polozka) return;
		zavriVysledky(); prvek('hledat').value = ''; letNa(Number(polozka.dataset.uzel));
	});
	naslouchej(hledat, 'focus', () => { if (hledat.value) hledej(hledat.value); });
	naslouchej(hledat, 'keydown', (e) => {
		if (e.key === 'Enter') { const prvni = prvek('vysledky').querySelector<HTMLElement>('li:not(.prazdne)'); if (prvni) prvni.click(); }
	});
	naslouchej(prvek('panel-zavrit'), 'click', () => zrusVyber());
	naslouchej(prvek('panel-zrusit'), 'click', () => zrusVyber());
	naslouchej(prvek('panel-sbalit'), 'click', () => { if (vybrany >= 0) prepniSbaleni(vybrany); });
	naslouchej(prvek('panel-obsidian'), 'click', () => { if (vybrany >= 0 && typ[vybrany] !== 0) otevriVObsidianu(vybrany); });
	naslouchej(prvek('pohled-2d'), 'click', () => nastavPohled('2d'));
	naslouchej(prvek('pohled-3d'), 'click', () => nastavPohled('3d'));
	const krouzeni = prvek('krouzeni');
	krouzeni.checked = nacti(KLIC.krouzeni) !== '0';
	naslouchej(krouzeni, 'change', () => { uloz(KLIC.krouzeni, krouzeni.checked ? '1' : '0'); if (pohled3d) pohled3d.nastavKrouzeni(krouzeni.checked); });
	naslouchej(prvek('celek'), 'click', () => { if (typeof rucniHistorie === 'function') rucniHistorie(); zavriMenuPanelu(); if (vybrany >= 0 && prvek('celek').textContent === texty.detail) { letNa(vybrany, false, true); return; } if (pohled3dAktivni) pohled3d!.celek(); else celek2d(); });
}
// Přepínač pohledu: 3D jen když je WebGL; bez něj (nebo po neobnovené ztrátě kontextu) zůstane tlačítko neaktivní s důvodem.
// Návrat s výběrem používá stejný let jako klik ve 2D, až po převzetí rozměru plochy.
function nastavPohled(rezim: string, ulozit = true, centruj = true) {
 centruj &&= !(typeof historie !== 'undefined' && historie);
 // Note map patří kreslení, ve kterém se otevřela (C1: 2D i 3D): přepnutí pohledu ji zavře a vrátí pohled vaultu
 if (typeof panelRustu !== 'undefined' && panelRustu && rezim === '3d') zavriPanelRustu();
 if (typeof poznamka !== 'undefined' && poznamka && (rezim === '3d') !== pohled3dAktivni) zavriPoznamku();
 zavriMenuPanelu();
	const tri = rezim === '3d' && pohled3d && pohled3d.podporovano;
	if (Boolean(tri) !== pohled3dAktivni && typeof rostouciStromy !== 'undefined') {
		odhlasKlik();
		uvolniStromy();
	}
	if (tri && !pohled3dAktivni) { zrusSnimek(); let_ = null; pohled3dAktivni = true; koren.classList.add('pohled-3d'); pohled3d!.zapni(); }
	else if (!tri && pohled3dAktivni) { pohled3dAktivni = false; pohled3d!.vypni(); koren.classList.remove('pohled-3d'); prevezmiRozmer(); if (centruj && vybrany >= 0 && !pozastaveno) letNa(vybrany, true); statikaSpinava = true; pozadujSnimek(); }
	// skutečný stav až po zapnutí: zapni() může synchronně selhat a přes vypadek3d přepnout zpět do 2D

	const ted = pohled3dAktivni;
	prvek('pohled-2d').setAttribute('aria-pressed', String(!ted));
	prvek('pohled-3d').setAttribute('aria-pressed', String(ted));
	if (ulozit) uloz(KLIC.pohled, ted ? '3d' : '2d');
	if (typeof naplnPanelPoznamky === 'function' && vybrany >= 0) naplnPanelPoznamky(vybrany);
	aktualizujCelek();
}
function oznacPodporu3d() {
	const tlacitko = prvek('pohled-3d'), info = prvek('pohled-info'), ok = pohled3d && pohled3d.podporovano;
	tlacitko.disabled = !ok;
	info.textContent = ok ? '' : texty.nelze3d(pohled3d ? pohled3d.duvodNepodpory : texty.bez3dVPluginu);
}
function vypadek3d() { nastavPohled('2d', false); oznacPodporu3d(); }
// rozhraní pro mozek3d.js: data a odvozené struktury jen ke čtení, akce přes funkce 2D (výběr, panel)
function jadroPro3d() {
	const stav = prvek('stav');
	return {
		get historie() { return !!historie; }, get pocetOdhalenych() { return historie ? odhaleno(historie.osa, historie.cas) : -1; }, get historieRucni() { return historie?.rucni ?? false; },
  krokHistorie, uzelVHistorii, alfaHistorie, rucniHistorie, kresliZari,
		pocet, rodic, typ, vaha, jmeno, cesta, hloubka, potomci, konecPodstromu, vazby, odchozi, prichozi,
		get barva() { return barva; }, get barvaRgb() { return barvaRgb; }, get paleta() { return PALETY[paletaIdx]; }, get paletaIdx() { return paletaIdx; },
		get sbalene() { return sbalene; }, get zavislostiZapnute() { return zavislostiZapnute; }, get hustotaVazeb() { return hustotaVazeb; }, get vybrany() { return vybrany < pocet ? vybrany : -1; },
        get tagy() { return tagy; }, get vybranyTag() { return vybrany >= pocet ? vybrany - pocet : -1; }, viditelneTagy,
		jeTelefon, vyber, vazbyUzlu, polomerUrovne, odchylka, hexNaRgb, rgbNaCss, velikostPopisku, pismoPopisku, sirkaTextu, zavriVysledky,
		// 2D rozložení a pravidla popisků pro 3D odvozené z 2D (k8): pozice, tečny, tloušťky, rozestupy, hlavní větev, orientace
		get px() { return px; }, get py() { return py; }, get smer() { return smer; }, get tloustka() { return tloustka; }, get rozestup() { return rozestup; }, vetev,
		get otoceno() { return otoceno; }, get natazeni() { return natazeni; },
		ZLATY_UHEL, PRAH_ROZESTUPU, PREHLED_DO, POPISEK_OD, MAX_POPISKU, RUST_POPISKU_SE_ZOOMEM: ROZPOCET_POPISKU.rustSZoomem,
		rozpocetPopiskuZaklad: (w: number, h: number) => sevri(Math.round(ROZPOCET_POPISKU.zaklad + w * h * ROZPOCET_POPISKU.naPx), ROZPOCET_POPISKU.min, ROZPOCET_POPISKU.max),
		infoZavislosti: (text: string) => { prvek('zavislosti-info').textContent = text; },
		hlaska: (text: string) => { stav.classList.remove('chyba'); stav.textContent = text || ''; stav.hidden = !text; },
		vypadek3d, oznacPodporu3d, zmerSnimek, aktualizujCelek, texty,
		// Note map ve 3D (C1): ovládání úrovní podle z vykresleného snímku, ťuknutí na uzel Note map
		zPoznamky: (z: number | null) => aktualizujOvladaniPoznamky(z), vyberUzelPoznamky: (u: number) => vyberUzelPoznamky(u),
		platno3d: prvek('platno3d'), popisky3d: prvek('popisky3d'),
		registruj, rozmery: (): [number, number] => [sirka, vyska], jePozastaveno: () => pozastaveno, uOkrajeObrazovky
	};
}
function nastavOstatni(zapnout: boolean) {
	ostatniZapnute = Boolean(zapnout);
	uloz(KLIC.ostatni, ostatniZapnute ? '1' : '0');
	prestavStruktury();
}
// přestavba nad zdrojovaData ve stejné instanci (Ostatní soubory, nastavData): strom, rozložení, barvy, orientace;
// výběr se dohledá podle cesty, pohled (posun, měřítko) a volby zůstávají
function prestavStruktury() {
 if (typeof panelRustu !== 'undefined' && panelRustu) zavriPanelRustu(false);
 if (typeof rostouciStromy !== 'undefined') { odhlasKlik(); uvolniStromy(); }
 ukonciHistorii();
 klicCelku = '';
	const vybranaCesta = vybrany >= 0 ? cesta[vybrany] : null;
	let_ = null;
	zavriVysledky();
	pripravStruktury(zdrojovaData);
 if (typeof prvek === 'function') prvek('historie').hidden = !zdrojovaData.vznik || !typ.some(t => t !== 0);
	rozloz(); obarvi(); srovnejOrientaci();
	kotva = null; zavislostiCache = null; verzeViditelnosti = 0;
	viditelne = []; individualni = null!;
	zasahyPopisku.clear(); zasahyPopiskuVyberu.clear(); uzlyPopiskuVyberu = [];
	if (typeof poznamka !== 'undefined' && poznamka) poznamkaPoPrestavbe();
	vyber(vybranaCesta === null ? -1 : cesta.indexOf(vybranaCesta));
	if (pohled3d) pohled3d.zmenData(jadroPro3d());
	zneplatniStatiku();
}
function nastavHloubku(zapnout: boolean) {
	hloubkaZapnuta = Boolean(zapnout);
	prepocitejTagy();
	uloz(KLIC.hloubka, hloubkaZapnuta ? '1' : '0');
	const pole = prvek('hloubka');
	if (pole) pole.checked = hloubkaZapnuta;
	zneplatniStatiku();
}
function nactiVolby() {
	const p = Number(nacti(KLIC.paleta));
	paletaIdx = Number.isInteger(p) && p >= 0 && p < PALETY.length ? p : 0;
	try { const s: unknown = JSON.parse(nacti(KLIC.sbalene) || '[]'); if (Array.isArray(s)) sbalene = new Set(s.filter((x) => typeof x === 'string')); } catch { sbalene = new Set(); }
	tagLinks = nacti('mozek.tagLinks') === '1'; allTags = nacti('mozek.allTags') === '1';
	hustotaVazeb = nactiHustotu(nacti(KLIC.zavislosti)); zavislostiZapnute = hustotaVazeb > 0;
	hloubkaZapnuta = nacti(KLIC.hloubka) !== '0';
	ostatniZapnute = nacti(KLIC.ostatni) === '1';
	if (typeof nactiVolbyPoznamky === 'function') nactiVolbyPoznamky();   // typeof: testy vyřezávají nactiVolby ze zdroje
}

// první fit až s nenulovou plochou: list v Obsidianu může vzniknout bez rozměru, pak ho zavolá ResizeObserver
function prvniFit() {
	fitHotov = true;
	srovnejOrientaci();
	prizpusobPohled();
	meritkoCelku = pohled.k;
	// návrat (Zpět): uložený pohled místo úvodního; kFit z úvodního pohledu drží meze zoomu stejné jako bez návratu
	if (cekajiciPohled) { pouzijStavPohledu(cekajiciPohled); cekajiciPohled = null; }
	kresliStatiku();
	pohled3d?.obnovVelikost();
	pozadujSnimek();
}
// obsluhy (ukazatele, observer, UI) se napojí jen jednou za život instance: první start nad neplatnými daty je nenapojí a nastavData
// je pak napojí s prvním úspěšným startem, bez duplicit . Napojení je transakce : když registrace uprostřed
// vyhodí (hostitel, chybějící prvek), už přidané posluchače a observer se odeberou a příznak zůstane dole, příští start napojí znovu
function napojObsluhy() {
	if (obsluhyNapojeny) return;
	const napojenoPred = posluchace.length;
	try {
		napojOvladani();
	naslouchej(prvek('historie'), 'click', () => prepniHistorii());
 naslouchej(prvek('historie-rychlost'), 'input', () => {
  if (!historie) return;
  krokHistorie(performance.now());
  if (!historie) return;
  historie.rychlost = rychlostZPolohy(Number((prvek('historie-rychlost') as HTMLInputElement).value), historie.osa.soubory.length);
  uloz(KLIC.rychlostHistorie, historie.rychlost); aktualizujRychlost(); pozadujSnimek();
 });
 for (const typ of ['pointerdown', 'pointerup', 'pointermove', 'click', 'dblclick', 'wheel', 'touchstart', 'touchmove', 'touchend'] as const) {
  naslouchej(prvek('historie-ovladani'), typ, e => e.stopPropagation());
 }
 naslouchej(prvek('historie-rychlost'), 'keydown', e => { if (e.code !== 'Space') e.stopPropagation(); });
	naslouchej(koren, 'keydown', (e) => {
  if (!historie || e.code !== 'Space' || e.repeat || (e.target !== platno && e.target !== prvek('popisky3d') && e.target !== prvek('historie-rychlost'))) return;
  e.preventDefault(); historie.pauza = !historie.pauza; historie.posledni = performance.now(); pozadujSnimek();
 });

		napojUI();
		napojMenuPanelu();
		napojPoznamku();
	} catch (chyba) {
		odpojObsluhy(napojenoPred);
		throw chyba;
	}
	obsluhyNapojeny = true;
}
// odebere posluchače přidané od pozice `od` v seznamu instance a observer kontejneru; posluchač, u něhož registrace vyhodila, je
// v seznamu bez skutečné registrace a removeEventListener na něm nic neudělá
function odpojObsluhy(od: number) {
	for (const p of posluchace.splice(od)) p.cil.removeEventListener(p.typ, p.fn, p.volby);
	if (pozorovatel) { pozorovatel.disconnect(); pozorovatel = null; }
}
function start(vstup: DataMapy) {
	const stav = prvek('stav');
	nactiVolby();
	try {
		zdrojovaData = overData(vstup);
		if (typeof volby !== 'undefined') volby.novaDataStromu?.(zdrojovaData);
		pripravStruktury(zdrojovaData);
		prvek('historie').hidden = !zdrojovaData.vznik || !typ.some(t => t !== 0);
		const zacatekRozlozeni = performance.now();
		rozloz();
		const rozlozeniMs = performance.now() - zacatekRozlozeni;
		obarvi();
		zmenVelikost();
		napojObsluhy();
		stav.hidden = true;
		stav.classList.remove('chyba');
		if (!pozastaveno) prvniFit();
		pohled3d?.destroy();
		pohled3d = vytvorPohled3d(jadroPro3d());
		pohled3d?.obnovKameru(kameraObnovy);
		if (pohled3d) pohled3d.nastavKrouzeni(prvek('krouzeni').checked);
		oznacPodporu3d();
		nastavPohled(rezimObnovy ?? (nacti(KLIC.pohled) === '3d' ? '3d' : '2d'), false);
		rezimObnovy = null;
		ladeni = {
   get zavislosti() { return zavislostiZapnute ? { krivky: paryZavislosti2d && zavislostiCache ? Array.from(paryZavislosti2d.vybrane.subarray(0, paryZavislosti2d.n), i => zavislostiCache!.krivky[i]) : [], celkem: paryZavislosti2d?.celkem ?? 0, prepocet: agregaceVazeb.prepocet } : { krivky: [], celkem: 0, prepocet: agregaceVazeb.prepocet }; },
   get historie() { return historie ? { cas: historie.cas, trvani: historie.osa.trvani, rucni: historie.rucni, pauza: historie.pauza, odhaleno: odhaleno(historie.osa, historie.cas), viditelne: Array.from({ length: pocet }, (_, i) => i).filter(i => uzelVHistorii(i) && kotvaSbaleni(i) === i), pripravaMs: historiePripravaMs } : null; },
   rychlostHistorie(nasobek: number) { rychlostHistorie = Math.max(0, nasobek); },
   obalHistorie: () => obalHistorie(true), get historiePripravaMs() { return historiePripravaMs; },
   get uzlyHistorie() { return Array.from({ length: pocet }, (_, i) => i).filter(i => uzelVHistorii(i)); },
   get vykresleneUzly() { return viditelne.map(v => v.id); },
   get vykreslene() { return viditelne.map(v => ({ id: v.id, x: v.x, y: v.y, r: v.r, alfa: v.alfa })); },
   get uzlyZaberu() { return viditelne.flatMap(v => v.alfa >= 0.3 ? [v.id] : []); },
   vyzadejSnimek: pozadujSnimek, get snimku() { return snimku; }, get posledniSnimekMs() { return posledniSnimekHistorieMs; },
			get tagy() { return { data: tagy, body: bodyTagu, rozlozeniMs: tagyRozlozeniMs, viditelnost: viditelneTagy(), barva: barvaTagu(paletaIdx) }; },
			get posledniVykresleniMs() { return posledniVykresleniMs; }, get pohled() { return { ...pohled }; }, prekresli() { kresliStatiku(); return posledniVykresleniMs; },
			get pocetUzlu() { return pocet; }, get pocetVazeb() { return vazby.length; }, rozlozeniMs, get pocetViditelnych() { return viditelne.length; },
			get popisky() { return [...zasahyPopisku].map(([id, o]) => ({ id, ...o })); }, get zvyrazneneBody() { return uzlyPopiskuVyberu.map((v) => ({ id: v.id, x: v.x, y: v.y, r: v.r })); }, get popiskyVyberu() { return [...zasahyPopiskuVyberu].map(([id, o]) => ({ id, ...o })); },
			get rozpocetPopisku() { return rozpocetPopisku(); }, get vetve() { return Array.from(vetev); }, get kFit() { return kFit; },
			get leti() { return let_ !== null; },
			// B5 k2: zbývá krok plynulého zoomu gesta (fronta kolečka, cíl sevření)
			get zoomCeka() { return frontaZoomu.length > 0 || cilSevreni !== null; },
			get ohraniceniFitu() { return fitObrazovka ? [...fitObrazovka] : null; },
			get otoceno() { return otoceno; }, get natazeni() { return natazeni; }, get hlavniVetve() { return potomci[0].filter((d) => typ[d] === 0); },
			get hloubka() { return hloubkaZapnuta; }, nastavHloubku, get vybrany() { return vybrany; },
			zasah, poziceUzlu, promitni: (i: number) => { if (i >= pocet) { const bod = bodyTagu[i - pocet]; return { xy: tagNaObrazovku(bod.x, bod.y), z: 0, s: 1 }; } const s = meritkoZ(i); return { xy: naObrazovku(px[i], py[i], s), z: zet[i], s }; },
			get hloubky() { return Array.from(hloubka); }, get typy() { return Array.from(typ); }, get polomery() { const r = new Array<number>(pocet); for (let i = 0; i < pocet; i++) r[i] = Math.hypot(pxZakl[i], pyZakl[i]); return r; },
			get cesty() { return cesta; }, get pozice() { return [Array.from(px), Array.from(py), Array.from(zet)]; }, prepinace: ladeniPrepinace, vyber, letNa, priblizK, pripraveno: true,
			get rezim() { return pohled3dAktivni ? '3d' : '2d'; }, nastavPohled, get pohled3d() { return pohled3d ? pohled3d.ladeni : null; }, get podpora3d() { return pohled3d ? { podporovano: pohled3d.podporovano, duvod: pohled3d.duvodNepodpory } : null; },
			get sbalene() { return [...sbalene]; }, get poznamka() { return ladeniPoznamky(); }, otevriPoznamku, pozadujStrom, vyberUzelPoznamky, zasahPoznamky, barvaUzlu: (i: number) => barva[i], pravidloBarvyPoznamky: PRAVIDLO_BARVY_POZNAMKY,
			stavPohledu, obnovPohled, nastavVolby, kDetail, prahyRustu, omezK, cilLetu, referenceRustu, kotvaSbaleni, kProTlacitko, zneplatniStatiku,
			get cilPonoru() { return cilPonoru; }, get cekaRust() { return [...rostouciStromy.values()].some(r => !r.hotovo); }, get kresleneStromy() { return [...kresleneStromy]; }, get kresleneSloty() { return Object.fromEntries(kresleneSloty); },
			get bezDetailu() { return [...bezDetailu]; }, get kCelku() { return meritkoCelku; },
			get rozmery() { return [sirka, vyska]; }, get pozastaveno() { return pozastaveno; }, get nezakryta() { return nezakryta ? { ...nezakryta } : null; }, get meridlo() { return { ...meridlo }; }
		};
	} catch (chyba: unknown) {
		stav.hidden = false;
		stav.classList.add('chyba');
		stav.textContent = texty.nacteniSelhalo((chyba as Error).message);
	}
}
// nová data (Obnovit v B2, změna vaultu): strom, rozložení a barvy se přestaví ve stejné instanci, volby, pohled i DOM zůstanou;
// neplatný tvar dat vyhodí chybu volajícímu, instance zůstane nad starými daty; po chybném startu (žádná stará data) je to první
// start nad novými daty: chyba jde jako při vzniku do stavového řádku, obsluhy se napojí právě jednou
function nastavData(novaData: DataMapy) {
	if (zniceno) return;
	if (!ladeni.pripraveno) { start(novaData); return; }
	zdrojovaData = overData({ ...novaData, tags: novaData.tags ?? [] });
	if (typeof volby !== 'undefined' && volby.novaDataStromu?.(zdrojovaData)) zavriPoznamku(false);
	prestavStruktury();
}
// volby zvenku (B2 nastavení) pod týmiž klíči mozek.* jako hodnoty při vzniku; null klíč zapomene; hostiteli se nic nehlásí,
// změna Ostatních souborů přestaví strom, ostatní volby jen přebarví nebo překreslí. Hodnoty se uloží i před úspěšným startem
// : do UI a struktur se promítnou až s ním (start čte hodnoty přes nactiVolby)
function nastavVolby(zmeny: Readonly<Record<string, string | null>>) {
	if (zniceno) return;
	for (const [klic, hodnota] of Object.entries(zmeny)) { if (hodnota === null || hodnota === undefined) delete hodnoty[klic]; else hodnoty[klic] = String(hodnota); }
	if (!ladeni.pripraveno) return;
	const ostatniPred = ostatniZapnute, paletaPred = paletaIdx;
	nactiVolby();
	prvek('tagLinks').checked = nacti('mozek.tagLinks') === '1'; prvek('allTags').checked = nacti('mozek.allTags') === '1';
	prvek('ostatni').checked = ostatniZapnute; prvek('zavislosti').value = String(hustotaVazeb); prvek('hloubka').checked = hloubkaZapnuta;
	prvek('paleta').value = String(paletaIdx); prvek('krouzeni').checked = nacti(KLIC.krouzeni) !== '0';
	if (!zavislostiZapnute) prvek('zavislosti-info').textContent = '';
	if (typeof aktualizujNastaveniPoznamky === 'function') aktualizujNastaveniPoznamky();   // typeof: testy vyřezávají nastavVolby ze zdroje
	if (pohled3d) pohled3d.nastavKrouzeni(prvek('krouzeni').checked);
	if (ostatniZapnute !== ostatniPred) prestavStruktury();
	else { if (paletaIdx !== paletaPred) obarvi(); naplnPanel(); }
	if (Object.prototype.hasOwnProperty.call(zmeny, KLIC.pohled)) nastavPohled(nacti(KLIC.pohled) === '3d' ? '3d' : '2d', false);
	zneplatniStatiku();
}
// událost resolved v Obsidianu: jen vazby, strom a rozložení zůstanou ; po destroy nic
function nastavVazby(links: Vazba[]) {
	if (zniceno || !zdrojovaData || !indexyZdroje) return;
	if (JSON.stringify(zdrojovaData.links) === JSON.stringify(links)) return;
	zdrojovaData = { ...zdrojovaData, links: Array.isArray(links) ? links : [] };
	pripravVazby(zdrojovaData);
	zavislostiCache = null;
	if (vybrany >= 0) { vyberVazby = vazbyUzlu(vybrany); naplnPanel(); }
	if (pohled3d) pohled3d.zmenData(jadroPro3d(), { jenVazby: true });
	zneplatniStatiku();
}
// úklid pohledu (onClose), i uprostřed podržení a letu: posluchače, časovač, rAF, observer, plátna, DOM kořene
function destroy() {
	if (zniceno) return;
	zniceno = true;
	if (typeof panelRustu !== 'undefined' && panelRustu) { panelRustu = null; nastavCastTelefonu(null); volby.otevrenaPoznamka?.(null); }
	if (typeof rostouciStromy !== 'undefined') { odhlasKlik(); uvolniStromy(); }
	for (const p of posluchace) p.cil.removeEventListener(p.typ, p.fn, p.volby);
	posluchace.length = 0;
	zrusDrzeni();
	zastavKontroluDrzeni();   // časovač kontroly držení 
	zrusSnimek(); let_ = null;
	if (pozorovatel) { pozorovatel.disconnect(); pozorovatel = null; }
	pohled3d?.destroy();
	pohled3d = null; pohled3dAktivni = false;
	sprity.clear(); sirkyTextu.clear();
	for (const c of [platno, statika, vrstvaHierarchie, platnoVyhonku]) { c.width = 0; c.height = 0; }
	koren.remove();
}
start(data);
return { get ladeni() { return ladeni; }, meridlo, destroy, nastavData, nastavVolby, nastavVazby, nastavTagy, zmenVelikost, nastavViditelnost, stavPohledu, obnovPohled,
	otevriPoznamku, zavriPoznamku: () => zavriPoznamku(), nastavStromPoznamky, vyberRadek };
}
