import { konstantyVazeb, vytvorCacheAgregace, vyberVazby, type HustotaVazeb } from './zavislosti.ts';
import { barvaTagu, svetlaBarvaTagu, vytvorKresleniTagu, rozlozTagy3d, type BodTagu, type TagNaPlatne } from './tagy.ts';
import type { TagMapy } from '../adapter.ts';
import { vytvorPrvek } from '../dom-prvky.ts';
import { vychoziTextyMapy } from './texty-mapy.ts';
import { bodyDendritu, vytvorBufferDendritu, odchylka as odchylkaNoteMap, prahyZoomu, viditelneUzlyNoteMap, barvaUzluNoteMap, kresliPopiskyNoteMap, zasahNoteMap, type BufferDendritu, type VysledekNoteMap } from './poznamka/kresleni2d.ts';
import type { StromPoznamky } from './poznamka/strom.ts';
import type { RozlozeniNoteMap } from './poznamka/rozlozeni.ts';
type Vektor3 = [number, number, number];
type Rozlozeni3d = ReturnType<ReturnType<typeof modul3d>['rozlozZ2d']>;
type Geometrie3d = ReturnType<ReturnType<typeof modul3d>['sestavGeometrii']>;
type Program3d = { program: WebGLProgram; atributy: string[]; u: Record<string, WebGLUniformLocation | null> };
interface Obdelnik { x0: number; y0: number; x1: number; y1: number }
interface MistoPopisku { x: number; y: number; velikost: number; pismo: string; w: number }
type Volno = (x0: number, y0: number, x1: number, y1: number) => boolean;
interface Let3d { zachovejCil?: boolean; start: number; trvani: number; odKam: number[]; doKam: number[]; odCile: number[]; doCile: number[]; poTe: (() => void) | null; orientace: { osa: number[]; uhel: number }; odD: number; doD: number; bezpecnaD: number; konecPuvodni: number; lokalniNahoru: number[]; t?: number; navaz: { t0: number; cil: number[]; d: number } }
export interface Kamera3d { kam: number[]; cil: number[]; nahoru: number[] }
/** Note map ve 3D (C1): co dodá mapa.ts při otevření - strom a rozložení (rozlozeni.ts), barvy hlavních větví jako 2D, volná plocha pro popisky. */
export interface VstupPoznamky3d { uzel: number; strom: StromPoznamky; roz: RozlozeniNoteMap; editorVedle?: boolean; barvy: () => readonly string[]; plocha: () => readonly [number, number, number, number] }
interface StavNoteMap3d extends VstupPoznamky3d {
 /** světové jednotky na jednotku rozložení; pocatek = posuvný počátek (bod poznámky ve světě), k němu jsou pozice i kamera Note map */
 s: number; pocatek: number[]; zLok: Float64Array; alfa: Float32Array; dosah: number;
 pasUzel: Int32Array; pasVrcholu: number; pozBodu: Float32Array; viditelny: Uint8Array;
 dOtevreni: number; vybrany: number; navrat: boolean; mvp: Float32Array | null; bodX: Float64Array; bodY: Float64Array;
 vysledek: VysledekNoteMap | null; snimek: number; tKrouzeni: number; buf: BufferDendritu;
 /** počet sestavení geometrie (otevření, strom, paleta, přepočet rozložení) pro ladění */
 verze: number;
 /** posun bodu poznámky od otevření (otočení, natažení): o tolik se posune i kamera vaultu k návratu; stredPlochy = poslední
  *  střed volné plochy v podílu meritkoCss (převod záběru při změně velikosti) */
 posun: number[]; stredPlochy: number[] | null;
}
interface LetNoteMap3d { start: number; trvani: number; e: number; qDelka: number; lnOd: number; lnDo: number; dirOd: Vektor3; dirDo: Vektor3; nahoruOd: number[]; nahoruDo: number[];
 kotva: number[]; q0: number[]; q1: number[]; a0: number; a1: number; cilKamera: Kamera3d; navrat: boolean; poTe: ((dokonceno: boolean) => void) | null;
 /** další sledované body úseku (vybraný uzel Note map, když je po celý úsek před okem): strop kroku hlídá i jejich hloubku */
 sledovane: number[][];
 /** druhý úsek letu po bezpečném mezizáběru (kotva u roviny oka nebo za ní), jinak null; konec = požadovaná cílová kamera a kotva celého letu */
 dalsi: { doK: Kamera3d; kotva: number[] } | null; konec: { kamera: Kamera3d; kotva: number[]; editorVedle: boolean } }

// Historie listu nesmí dodat NaN, extrémní souřadnice ani degenerovanou bázi kamery.
export function platnaKamera3d(stav: unknown): Kamera3d | null {
 if (!stav || typeof stav !== 'object') return null;
 const { kam, cil, nahoru } = stav as Kamera3d;
 if (![kam, cil, nahoru].every(v => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e7))) return null;
 const smer = kam.map((n: number, i: number) => n - cil[i]);
 const d = Math.hypot(...smer), u = Math.hypot(...nahoru);
 const kriz = [smer[1]*nahoru[2]-smer[2]*nahoru[1], smer[2]*nahoru[0]-smer[0]*nahoru[2], smer[0]*nahoru[1]-smer[1]*nahoru[0]];
 if (d < 1e-3 || d > 1e7 || u < 0.5 || u > 2 || Math.hypot(...kriz) / (d*u) < 1e-4) return null;
 return { kam: [...kam], cil: [...cil], nahoru: [...nahoru] };
}

// Adaptace webového rendereru: lokální DOM/čas, explicitní lifecycle, bez globální registrace.
export interface Jadro3d {
 kresliZari?(c: CanvasRenderingContext2D, x: number, y: number, polomer: number, rgb: number[], klic: string, tvrdy: boolean, alfa: number): void;
 historie?: boolean; historieRucni?: boolean; pocetOdhalenych?: number;
 krokHistorie?(cas: number): boolean; uzelVHistorii?(i: number): boolean; alfaHistorie?(i: number): number; rucniHistorie?(): void;
    tagy?: TagMapy[]; vybranyTag?: number;
    viditelneTagy?(bezHistorie?: boolean): { uzly: number[]; cary: [number, number][] };
	platno3d: HTMLCanvasElement;
	popisky3d: HTMLCanvasElement;
	registruj: import('./mapa.ts').RegistracePosluchace;
	rozmery(): [number, number];
	jePozastaveno(): boolean; jeTelefon(): boolean;
	uOkrajeObrazovky(e: PointerEvent): boolean;
	pocet: number; rodic: Int32Array; typ: Uint8Array; vaha: Float64Array; jmeno: string[]; cesta: string[]; hloubka: Int32Array; potomci: number[][];
 px: Float64Array; py: Float64Array; smer: Float64Array; tloustka: Float64Array; barvaRgb: number[][]; rozestup: Float64Array; vetev: Int32Array;
 otoceno: boolean; natazeni: number; sbalene: Set<string>; vybrany: number; vazby: number[][]; zavislostiZapnute: boolean; hustotaVazeb: HustotaVazeb;
 paletaIdx?: number; paleta: { ven: string; dovnitr: string; vazba: string }; texty?: import('./texty-mapy.ts').TextyMapy;
 POPISEK_OD: number; PREHLED_DO: number; MAX_POPISKU: number; RUST_POPISKU_SE_ZOOMEM: number; PRAH_ROZESTUPU: number; rozpocetPopiskuZaklad(w: number, h: number): number; promitni2d(i: number): number[];
 odchylka(this: void, text: string, sul: string): number; hexNaRgb(hex: string): number[]; rgbNaCss(rgb: number[], alfa: number): string;
 vazbyUzlu(i: number): { ven: Map<number, number>; dovnitr: Map<number, number> };
 velikostPopisku(i: number): number; pismoPopisku(i: number, velikost: number): string; sirkaTextu: (c: CanvasRenderingContext2D, text: string, pismo: string) => number;
 vypadek3d(duvod?: string): void; oznacPodporu3d(): void; hlaska(text: string | null): void; infoZavislosti(text: string): void;
 zavriVysledky(): void; vyber(i: number): void; aktualizujCelek?(): void; zmerSnimek?(zacatek: number): void;
 /** Note map ve 3D: z vykresleného snímku pro ovládání úrovní (mapa.ts aktualizujOvladaniPoznamky), ťuknutí na uzel Note map */
 zPoznamky?(z: number | null): void; vyberUzelPoznamky?(uzel: number): void;
}
export type ObdelnikPlatna = readonly [number, number, number, number];

export function bodVObdelniku(x: number, y: number, [x0, y0, x1, y1]: ObdelnikPlatna): boolean {
	return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

export function cilMimoKartu(x: number, y: number, [x0, y0, x1, y1]: ObdelnikPlatna, karta: ObdelnikPlatna | null): [number, number] {
	const bx = Math.min(x1, Math.max(x0, x)), by = Math.min(y1, Math.max(y0, y));
	if (!karta || !bodVObdelniku(bx, by, karta)) return [bx, by];
	// Pixel odstupu drží bod mimo kartu i po zaokrouhlení projekce.
	const nad = Math.min(y1, karta[1] - 1), vpravo = Math.max(x0, karta[2] + 1);
	if (nad >= y0 && (vpravo > x1 || (y - nad) ** 2 + (x - bx) ** 2 <= (vpravo - x) ** 2 + (y - by) ** 2)) return [bx, nad];
	if (vpravo <= x1) return [vpravo, by];
	return [bx, by];
}

export function vytvorPohled3d(jadro: unknown) { return modul3d().tovarna(jadro as Jadro3d); }
export function rozlozZ2d(jadro: Jadro3d) { return modul3d().rozlozZ2d(jadro); }
export function sestavGeometrii(jadro: Jadro3d, rozlozeni: Rozlozeni3d) { return modul3d().sestavGeometrii(jadro, rozlozeni); }
// 3D pohled mapy Mozek (druhý, přepínatelný pohled vedle 2D). Rozložení je odvozené z hotového 2D neuronu: x a y bere z 2D
// rozložení (stejné měřítko a orientace), hloubka z roste podél větví - každá větev dostane deterministický náklon mimo rovinu,
// potomci ho dědí a přidávají vlastní, listy drží u své složky. Zepředu tak mapa vypadá jako 2D, po otočení se větve rozbíhají
// i do hloubky. Kreslení vlastním WebGL1 bez knihovny: kmeny větví jako pásy natočené ke kameře (prohnutá zvlněná křivka se
// stejnými parametry jako kresliVetev ve 2D, tloušťka podle tloustka[] a perspektivy, zúžení k potomkovi, druhý širší průchod
// jako záře), stopky listů jako prohnuté čáry, body se září, mlžný opar u svazků (billboardy s alfou 2D chomáče), vše aditivně,
// popisky na 2D plátně nad WebGL s pravidly 2D přehledu. Ovládání kamery typu trackball: jeden prst nebo levé tlačítko = volná
// rotace, dva prsty = zoom a posun, kolečko = zoom, pravé tlačítko nebo Shift/Ctrl/Cmd = posun, WASD + Q/E let, R celek,
// F k vybranému, Esc zruší výběr; ťuknutí na bod = výběr a přelet, po doletu a po 10 s klidu pomalé kroužení.
// Výpočty a shadery z webu 4a8725eb; každé volání vytváří vlastní uzávěr, výběr a panel poskytuje mapa.ts.
function modul3d() {
const KROUZENI = { uhlovaRychlost: 0.022, elevaceDeg: 8, periodaElevaceS: 90, dychani: 0.04, periodaDychaniS: 60, prodlevaMs: 10000, nabehMs: 2000 };
// dosednutí po ťuknutí: kamera se zastaví tak daleko, aby v zorném poli byl vybraný bod, jeho rodič a děti - poloměr záběru je větší
// z poloměru viditelného podstromu a 0,75× vzdálenosti k rodiči, sevřený mezi 2 % a 30 % poloměru mapy (dřív pevných 40-140 jednotek
// z Mini World Map, kde je svět mnohem menší; u nás kamera končila uvnitř chomáče paprsků vazeb a bez kontextu)
const PRELET = { podilPodstromu: 1.05, podilRodice: 0.75, minPolomer: 0.02, maxPolomer: 0.3, rezerva: 1.15, azimutRad: 15 * Math.PI / 180, minMs: 800, maxMs: 1800, msNaJednotku: 0.45 };
// čáry blízko kamery slábnou (podíl aktuální vzdálenosti kamery od cíle): paprsek, který prochází těsně kolem oka, by jinak byl šmouha přes celou obrazovku
const BLIZKO_CAR = [0.05, 0.2];
// úvodní záběr: zepředu (jako 2D), kamera tak daleko, aby obal promítnutých bodů zabral tento podíl užší strany
const PODIL_ZABERU = 0.9;
// zoom kolečkem a posun zrychlené pro dotykové ovládání: kolečko 2,5× proti vzoru (1,2), posun myší 4× (2× proti 0.1.9), dvěma prsty 5× (vzor 0,3)
const RYCHLOST_ROTACE = 1.0, RYCHLOST_ZOOMU = 3.0, RYCHLOST_POSUNU = { mys: 1.2, dotyk: 1.5 };
const ZORNY_UHEL = 60 * Math.PI / 180;
const PRAH_TAPU = 5;                       // px: menší pohyb mezi stiskem a puštěním je ťuknutí, ne tažení
const MAX_DPR_TELEFON = 1.5, MAX_DPR = 2;
// hloubka z: náklon větve mimo rovinu se dědí z rodiče (DEDENI_NAKLONU) a přidává vlastní hash s rozptylem podle hloubky
// (obdoba ROZPTYL_Z ve 2D, ale v plném rozsahu); rozsah z se nakonec nastaví na HLOUBKA_PODIL delší strany 2D rozložení
const ROZPTYL_NAKLONU = [0, 1, 0.7, 0.5, 0.4, 0.3, 0.25, 0.2];
const DEDENI_NAKLONU = 0.6, SKLON = 0.9, HLOUBKA_PODIL = 0.45;
const MAX_KUSU_PASU = 24, KUSU_STOPKY = 4;
// pás kmene: jádro a širší průhledná záře (jako kresliVetev: výplň 0,6 a tah 2,6× širší; záře 0,2 místo 0,14 ve 2D, protože měkký okraj pásu (1−s)² dává menší plochu než plný tah); meze tloušťky v px jako ve 2D
const PAS_JADRO = { nasobek: 1, alfa: 0.6, minPx: 0.6, maxPx: 28 }, PAS_ZARE = { nasobek: 2.6, alfa: 0.2, minPx: 2, maxPx: 80 };
const SILNA_VETEV = { hloubka: 2, tloustka: 2 };   // větev je „silná“ (má záři i v LOD 1 a nikdy není čarou), když je mělká nebo tlustá
// LOD: při pohybu se sleduje medián intervalu rAF; nad prahem se stupeň zvýší (1: záře jen u silných větví, 2: tenké větve jako čáry, bez oparu);
// v rámci relace neklesá, aby se obraz nepřepínal sem a tam. Vzorek je každý snímek navazující na předchozí: pohyb, který si ho vyžádal
// (řetěz animace, souvislé gesto, kolečko), začal do LOD_MEZERA_MS po konci JS předchozího snímku. Delší mezera je nečinnost mezi pohyby
// a snímek se nepočítá, nasbírané vzorky ale zůstávají; dlouhý snímek sám o sobě měření nikdy neruší - právě pomalá scéna má stupeň zvednout.
const LOD_PRAH_MS = 45, LOD_VZORKU = 40, MAX_LOD = 2, LOD_MEZERA_MS = 120;
const MAX_SKUPIN_VAZEB = 400, MAX_IMPULZU_SMER = 48;
const DOBA_PRELETU_CELEK = 1200;
const DOJEZD_CELKU_PO_RESIZE_MS = 240;   // nejkratší zbytek letu Celku po změně velikosti (jako závěrečná fáze vzdálenosti)
const POPISKU_VYBERU = { desktop: 24, telefon: 10 };
// Note map ve 3D (C1, drill #13): Note map vyroste z bodu listu (poloměr 0,3 světové jednotky, bod listu má 2,4) a ponor do ní
// pokračuje z přehledu vaultu plynule až k větám, kamera při nejhlubším přiblížení ~2·10⁴× blíž, než je bod od počátku světa
// (data 2. 12.: R 1211, strop přiblížení d ≈ 0,06). Float32 matice a atributy (~7 platných číslic) by tam popisky i vrcholy
// třásly (C1: bez počátku 0,35 px už při poloměru 1,2, třes roste s 1/poloměr), proto jdou pozice Note map relativně k bodu
// poznámky (posuvný počátek) a kamera se pro ni přepočítá k témuž počátku. Strop přiblížení proti záběru otevření jako 2D
// (MAX_PRIBLIZENI_POZNAMKY), ztlumení vaultu jako závoj 2D (0,8 → jas 0,2), záběr 60 % volné plochy, lety se stropem poměru
// vzdálenosti kamery za snímek (MAX_POMER_SNIMKU 2D) a s posunem kotvy po plátně nejvýš 8 % kratší strany za snímek (pomalý snímek
// SwiftShaderu jinak u ponoru bez změny vzdálenosti posunul cíl o 18 % naráz), hloubka z podél větví jako vault, ale mělčí.
// minHloubkaKotvy: kotva letu bližší oku než tento podíl vzdálenosti kamery (nebo za okem) není bezpečně promítnutelná, let jde přes mezizáběr
const NOTE_MAP_3D = { polomer: 0.3, maxPriblizeni: 12, tlumeniVaultu: 0.2, zaber: 0.6, maxPomerSnimku: 1.12, maxPosunSnimku: 0.08, trvaniMs: 750, snimekMs: 1000 / 60, hloubkaPodil: 0.15, minHloubkaKotvy: 0.1 };
const KLICE_NOTE_MAP = ['nmPasPoz', 'nmPasTecna', 'nmPasStrana', 'nmPasSirka', 'nmPasBarva', 'nmPasStav', 'nmBodPoz', 'nmBodBarva', 'nmBodVel', 'nmBodStav', 'nmBodDruh'];
const ODSTUP_POPISKU_VETVE = 1.5, ODSTUP_POPISKU_NOUZE = 4;   // jako ve 2D: popisek hlavní větve nejdál tolikrát svou výšku od uzlu, jinak dál podél větve ven

// --- vektory a matice (sloupcově, jako WebGL) ---
const sub = (a: ArrayLike<number>, b: ArrayLike<number>): Vektor3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: ArrayLike<number>, b: ArrayLike<number>): Vektor3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const nasob = (a: ArrayLike<number>, k: number): Vektor3 => [a[0] * k, a[1] * k, a[2] * k];
const skalar = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kriz = (a: ArrayLike<number>, b: ArrayLike<number>): Vektor3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const delka = (a: ArrayLike<number>) => Math.hypot(a[0], a[1], a[2]);
const jednotkovy = (a: ArrayLike<number>): Vektor3 => { const d = delka(a) || 1; return [a[0] / d, a[1] / d, a[2] / d]; };
const sevri = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hladce = (t: number) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
// otočení vektoru v kolem jednotkové osy k o úhel (Rodriguesův vzorec)
function otocKolem(v: number[], k: number[], uhel: number): Vektor3 {
	const c = Math.cos(uhel), s = Math.sin(uhel), kv = kriz(k, v), kd = skalar(k, v) * (1 - c);
	return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}
// Kvaternion ortonormální báze kamery. Kladná skalární složka volí kratší oblouk k jednotkové orientaci.
function orientaceKamery(oko: number[], nahoru: number[]) {
	const z = jednotkovy(oko);
	let bok = kriz(nahoru, z);
	if (delka(bok) < 1e-6) bok = kriz(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z);
	const x = jednotkovy(bok), y = kriz(z, x);
	const m = [x, y, z], q = [0, 0, 0, 0], stopa = x[0] + y[1] + z[2];
	if (stopa > 0) {
		const s = Math.sqrt(stopa + 1) * 2;
		q[3] = s / 4; q[0] = (y[2] - z[1]) / s; q[1] = (z[0] - x[2]) / s; q[2] = (x[1] - y[0]) / s;
	} else {
		const i = x[0] > y[1] && x[0] > z[2] ? 0 : y[1] > z[2] ? 1 : 2, b = (i + 1) % 3, c = (i + 2) % 3;
		const s = Math.sqrt(1 + m[i][i] - m[b][b] - m[c][c]) * 2;
		q[i] = s / 4; q[b] = (m[b][i] + m[i][b]) / s; q[c] = (m[c][i] + m[i][c]) / s; q[3] = (m[b][c] - m[c][b]) / s;
	}
	if (q[3] < 0) for (let i = 0; i < 4; i++) q[i] = -q[i];
	const osa = jednotkovy(q.slice(0, 3)), uhel = 2 * Math.acos(sevri(q[3], -1, 1));
	return { osa, uhel };
}
function pohledovaMatice(oko: number[], cil: number[], nahoru: number[]) {
	const f = jednotkovy(sub(cil, oko));
	let s = kriz(f, nahoru);
	if (delka(s) < 1e-6) s = kriz(f, Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
	s = jednotkovy(s);
	const u = kriz(s, f);
	return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -skalar(s, oko), -skalar(u, oko), skalar(f, oko), 1]);
}
function perspektivniMatice(fov: number, pomer: number, blizko: number, daleko: number) {
	const f = 1 / Math.tan(fov / 2), nf = 1 / (blizko - daleko);
	return new Float32Array([f / pomer, 0, 0, 0, 0, f, 0, 0, 0, 0, (daleko + blizko) * nf, -1, 0, 0, 2 * daleko * blizko * nf, 0]);
}
function nasobMatice(a: Float32Array, b: Float32Array) {
	const o = new Float32Array(16);
	for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
	return o;
}
function hladceKubicky(t: number) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }

// --- 3D rozložení odvozené z 2D (deterministické: stejná data a orientace = stejné pozice) ---
// x, y = hotové 2D rozložení (px, py; y obrácené, ať je nahoře nahoře), střed obalu v počátku. Hloubka z roste podél větví:
// složka zdědí část náklonu rodiče a přidá vlastní (hash cesty, rozptyl podle hloubky), z = z rodiče + délka větve × náklon × SKLON;
// list pokračuje ve sklonu složky s vlastním rozptylem, takže svazek má tloušťku i v z. Nakonec se z přeškáluje tak, aby jeho rozsah
// byl HLOUBKA_PODIL delší strany 2D rozložení (z boku je mapa zřetelně prostorová, zepředu se promítá přesně na 2D).
function rozlozZ2d(j: Jadro3d) {
	const { pocet, rodic, typ, vaha, cesta, hloubka, odchylka, px, py } = j;
	const poz = new Float32Array(pocet * 3), polomerSveta = new Float32Array(pocet), naklon = new Float64Array(pocet), z = new Float64Array(pocet);
	const rozptyl = (h: number) => ROZPTYL_NAKLONU[Math.min(h, ROZPTYL_NAKLONU.length - 1)];
	for (let i = 1; i < pocet; i++) {
		const p = rodic[i], L = Math.hypot(px[i] - px[p], py[i] - py[p]);
		if (typ[i] === 0) {
			naklon[i] = sevri(naklon[p] * DEDENI_NAKLONU + odchylka(cesta[i], 'naklon3d') * rozptyl(hloubka[i]), -1, 1);
			z[i] = z[p] + L * naklon[i] * SKLON;
		} else z[i] = z[p] + L * (naklon[p] * DEDENI_NAKLONU + odchylka(cesta[i], 'naklon3d') * 0.5) * SKLON;
	}
	let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
	for (let i = 0; i < pocet; i++) { x0 = Math.min(x0, px[i]); x1 = Math.max(x1, px[i]); y0 = Math.min(y0, py[i]); y1 = Math.max(y1, py[i]); z0 = Math.min(z0, z[i]); z1 = Math.max(z1, z[i]); }
	const delsiStrana = Math.max(x1 - x0, y1 - y0, 1e-6), kZ = HLOUBKA_PODIL * delsiStrana / Math.max(1e-9, z1 - z0);
	const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
	for (let i = 0; i < pocet; i++) {
		poz[i * 3] = px[i] - cx; poz[i * 3 + 1] = -(py[i] - cy); poz[i * 3 + 2] = (z[i] - cz) * kZ;
		polomerSveta[i] = i === 0 ? 14 : typ[i] === 2 ? 1.7 : typ[i] === 1 ? 2.4 : Math.min(20, 3.2 + 0.55 * Math.sqrt(vaha[i]));
	}
	// obaly podstromů (těžiště a poloměr) pro opar a směr popisku hlavní větve, jako spocitejObalky ve 2D
	const sumX = new Float64Array(pocet), sumY = new Float64Array(pocet), sumZ = new Float64Array(pocet), poc = new Int32Array(pocet);
	for (let i = pocet - 1; i >= 0; i--) {
		sumX[i] += poz[i * 3]; sumY[i] += poz[i * 3 + 1]; sumZ[i] += poz[i * 3 + 2]; poc[i] += 1;
		if (i > 0) { const r = rodic[i]; sumX[r] += sumX[i]; sumY[r] += sumY[i]; sumZ[r] += sumZ[i]; poc[r] += poc[i]; }
	}
	const tez = new Float32Array(pocet * 3), podR = new Float32Array(pocet);
	for (let i = 0; i < pocet; i++) { tez[i * 3] = sumX[i] / poc[i]; tez[i * 3 + 1] = sumY[i] / poc[i]; tez[i * 3 + 2] = sumZ[i] / poc[i]; }
	for (let i = 0; i < pocet; i++) for (let a = i; a >= 0; a = rodic[a]) {
		const d = Math.hypot(poz[i * 3] - tez[a * 3], poz[i * 3 + 1] - tez[a * 3 + 1], poz[i * 3 + 2] - tez[a * 3 + 2]);
		if (d > podR[a]) podR[a] = d;
	}
	let R = 1;
	for (let i = 0; i < pocet; i++) R = Math.max(R, Math.hypot(poz[i * 3], poz[i * 3 + 1], poz[i * 3 + 2]));
	return { poz, polomerSveta, tez, podR, R, otoceno: j.otoceno, natazeni: j.natazeni, rozsah: { x: x1 - x0, y: y1 - y0, z: (z1 - z0) * kZ } };
}
// Geometrie větví, stopek a oparu z rozložení (jednou po rozložení). Větev rodič→složka: bezierova křivka s tečnami podle smer
// (jako kresliVetev: tečna rodiče 0,38 délky, potomka 0,3), zvlněná po délce s hashem cesty, z lineárně; pás = 2 vrcholy na vzorek
// (strana ±1), zúžení od w0 (rodič) k w1 (potomek) ve světových jednotkách (1 jednotka ≈ 1 px při úvodním záběru, jako tloustka × kFit
// ve 2D). Pásy jdou v jednom TRIANGLE_STRIP s degenerovanými přechody, silné větve první (LOD kreslí záři jen jim). Stopka listu: 4 kusy
// bezieru jako pridejStopku, síla slábne s velikostí svazku. Opar: billboard na těžišti každého podstromu s poloměrem obalu.
function sestavGeometrii(j: Jadro3d, rozlozeni: Rozlozeni3d) {
	const { pocet, rodic, typ, vaha, cesta, hloubka, potomci, odchylka, smer, tloustka, barvaRgb } = j;
	const p = rozlozeni.poz, smerSveta = (i: number) => -smer[i];   // 2D má y dolů, svět y nahoru: úhel se obrací
	const X = new Float64Array(MAX_KUSU_PASU + 1), Y = new Float64Array(MAX_KUSU_PASU + 1), Z = new Float64Array(MAX_KUSU_PASU + 1);
	const bezier = (a0: number, c1: number, c2: number, b0: number, t: number) => { const mt = 1 - t; return mt * mt * mt * a0 + 3 * mt * mt * t * c1 + 3 * mt * t * t * c2 + t * t * t * b0; };
	const derivace = (a0: number, c1: number, c2: number, b0: number, t: number) => { const mt = 1 - t; return 3 * mt * mt * (c1 - a0) + 6 * mt * t * (c2 - c1) + 3 * t * t * (b0 - c2); };
	const silna = (b: number) => hloubka[b] <= SILNA_VETEV.hloubka || tloustka[b] >= SILNA_VETEV.tloustka;
	const vetve: number[] = [];
	for (let i = 1; i < pocet; i++) if (typ[i] === 0) vetve.push(i);
	vetve.sort((a: number, b: number) => (Number(silna(b)) - Number(silna(a))) || (a - b));
	const pas = { poz: [] as number[], tecna: [] as number[], strana: [] as number[], sirka: [] as number[], barva: [] as number[], uzel: [] as number[] }, tenke = { poz: [] as number[], barva: [] as number[], uzel: [] as number[] };
	let pasSilnychVrcholu = 0;
	for (const b of vetve) {
		const a = rodic[b], ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2], bx = p[b * 3], by = p[b * 3 + 1], bz = p[b * 3 + 2];
		const L = Math.hypot(bx - ax, by - ay);
		if (L < 0.5) continue;
		const ua = a === 0 ? Math.atan2(by - ay, bx - ax) : smerSveta(a), ub = smerSveta(b);
		const c1x = ax + Math.cos(ua) * L * 0.38, c1y = ay + Math.sin(ua) * L * 0.38, c2x = bx - Math.cos(ub) * L * 0.3, c2y = by - Math.sin(ub) * L * 0.3;
		const kusu = sevri(Math.round(L / 20), 6, MAX_KUSU_PASU);
		const amplituda = L * 0.05 * (1 + 0.4 * odchylka(cesta[b], 'vlna'));
		const vln = (1.5 + odchylka(cesta[b], 'frekvence') * 0.5) * Math.PI * 2, faze = odchylka(cesta[b], 'faze') * Math.PI;
		for (let s = 0; s <= kusu; s++) {
			const t = s / kusu;
			let dx = derivace(ax, c1x, c2x, bx, t), dy = derivace(ay, c1y, c2y, by, t);
			const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
			const vlna = amplituda * Math.sin(t * Math.PI) * Math.sin(t * vln + faze);
			X[s] = bezier(ax, c1x, c2x, bx, t) - dy * vlna; Y[s] = bezier(ay, c1y, c2y, by, t) + dx * vlna; Z[s] = az + (bz - az) * t;
		}
		const w1 = tloustka[b], w0 = Math.max(w1, Math.min(tloustka[a] * 0.85, w1 * 1.8));
		const [r, g, bl] = barvaRgb[b].map((v: number) => v / 255);
		const pridej = (s: number, strana: number) => {
			const s0 = Math.max(0, s - 1), s1 = Math.min(kusu, s + 1);
			pas.poz.push(X[s], Y[s], Z[s]); pas.tecna.push(X[s1] - X[s0], Y[s1] - Y[s0], Z[s1] - Z[s0]);
			pas.strana.push(strana); pas.sirka.push(w0 + (w1 - w0) * s / kusu); pas.barva.push(r, g, bl); pas.uzel.push(b);
		};
		if (pas.uzel.length) pridej(0, -1);   // degenerovaný přechod od předchozího pásu
		for (let s = 0; s <= kusu; s++) { pridej(s, -1); pridej(s, 1); }
		pridej(kusu, 1);
		if (silna(b)) pasSilnychVrcholu = pas.uzel.length;
		else for (let s = 0; s < kusu; s++) { tenke.poz.push(X[s], Y[s], Z[s], X[s + 1], Y[s + 1], Z[s + 1]); tenke.barva.push(r, g, bl, r, g, bl); tenke.uzel.push(b, b); }
	}
	const stopky = { poz: [] as number[], barva: [] as number[], sila: [] as number[], uzel: [] as number[] }, opar = { poz: [] as number[], roh: [] as number[], vel: [] as number[], barva: [] as number[], sila: [] as number[], uzel: [] as number[] };
	for (let i = 0; i < pocet; i++) {
		if (typ[i] !== 0) continue;
		const listy = potomci[i].filter((d: number) => typ[d] !== 0);
		if (listy.length) {
			const sila = 0.3 * Math.min(1, 5 / Math.sqrt(listy.length));   // stopka slábne s velikostí svazku, jinak 300 stopek splyne v bílý klín
			const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2], ua = i === 0 ? null : smerSveta(i);
			for (const d of listy) {
				const bx = p[d * 3], by = p[d * 3 + 1], bz = p[d * 3 + 2], L = Math.hypot(bx - ax, by - ay);
				const u0 = ua === null ? Math.atan2(by - ay, bx - ax) : ua, ub = smerSveta(d);
				const c1x = ax + Math.cos(u0) * L * 0.38, c1y = ay + Math.sin(u0) * L * 0.38, c2x = bx - Math.cos(ub) * L * 0.3, c2y = by - Math.sin(ub) * L * 0.3;
				const [r, g, bl] = barvaRgb[d].map((v: number) => v / 255);
				let qx = ax, qy = ay, qz = az;
				for (let s = 1; s <= KUSU_STOPKY; s++) {
					const t = s / KUSU_STOPKY, x = bezier(ax, c1x, c2x, bx, t), y = bezier(ay, c1y, c2y, by, t), zz = az + (bz - az) * t;
					stopky.poz.push(qx, qy, qz, x, y, zz); stopky.barva.push(r, g, bl, r, g, bl); stopky.sila.push(sila, sila); stopky.uzel.push(d, d);
					qx = x; qy = y; qz = zz;
				}
			}
		}
		if (i === 0 || !potomci[i].length) continue;
		const [r, g, bl] = barvaRgb[i].map((v: number) => v / 255), sila = Math.min(0.9, 0.3 + Math.log2(vaha[i] + 1) / 11);
		const tx = rozlozeni.tez[i * 3], ty = rozlozeni.tez[i * 3 + 1], tz = rozlozeni.tez[i * 3 + 2], rr = rozlozeni.podR[i];
		const rohy = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
		if (opar.uzel.length) { opar.poz.push(tx, ty, tz); opar.roh.push(-1, -1); opar.vel.push(rr); opar.barva.push(r, g, bl); opar.sila.push(sila); opar.uzel.push(i); }
		for (const [rx, ry] of rohy) { opar.poz.push(tx, ty, tz); opar.roh.push(rx, ry); opar.vel.push(rr); opar.barva.push(r, g, bl); opar.sila.push(sila); opar.uzel.push(i); }
		opar.poz.push(tx, ty, tz); opar.roh.push(1, 1); opar.vel.push(rr); opar.barva.push(r, g, bl); opar.sila.push(sila); opar.uzel.push(i);
	}
	const f32 = (a: number[]) => new Float32Array(a), i32 = (a: number[]) => new Int32Array(a);
	return {
		pas: { poz: f32(pas.poz), tecna: f32(pas.tecna), strana: f32(pas.strana), sirka: f32(pas.sirka), barva: f32(pas.barva), uzel: i32(pas.uzel), vrcholu: pas.uzel.length, silnychVrcholu: pasSilnychVrcholu },
		tenke: { poz: f32(tenke.poz), barva: f32(tenke.barva), sila: new Float32Array(tenke.uzel.length).fill(0.45), uzel: i32(tenke.uzel), vrcholu: tenke.uzel.length },
		stopky: { poz: f32(stopky.poz), barva: f32(stopky.barva), sila: f32(stopky.sila), uzel: i32(stopky.uzel), vrcholu: stopky.uzel.length },
		opar: { poz: f32(opar.poz), roh: f32(opar.roh), vel: f32(opar.vel), barva: f32(opar.barva), sila: f32(opar.sila), uzel: i32(opar.uzel), vrcholu: opar.uzel.length }
	};
}

// --- shadery ---
const VS_BODY = `
attribute vec3 aPoz; attribute vec3 aBarva; attribute float aVel; attribute float aStav; attribute float aDruh;
uniform mat4 uMvp; uniform mat4 uMv; uniform float uMeritko; uniform vec2 uMlha; uniform float uMaxBod; uniform float uPevnePx;
varying vec3 vBarva; varying float vAlfa; varying float vJadro; varying float vDruh;
void main() {
	vec4 v = uMv * vec4(aPoz, 1.0);
	float d = max(1.0, -v.z);
	gl_Position = uMvp * vec4(aPoz, 1.0);
	float jadroPx = uPevnePx > 0.0 ? uPevnePx : aVel * uMeritko / d;
	float celek = clamp(jadroPx * 3.0, 2.5, uMaxBod);
	gl_PointSize = celek;
	vJadro = clamp(jadroPx / celek, 0.08, 0.5);
	float m = clamp((d - uMlha.x) / (uMlha.y - uMlha.x), 0.0, 1.0);
	vAlfa = aStav * mix(1.0, 0.3, m);
	vBarva = aBarva; vDruh = aDruh;
}`;
const FS_BODY = `
precision mediump float;
varying vec3 vBarva; varying float vAlfa; varying float vJadro; varying float vDruh;
void main() {
	vec2 q = gl_PointCoord * 2.0 - 1.0;
	float r = length(q);
	if (r > 1.0) discard;
	float jadro = 1.0 - smoothstep(vJadro * 0.6, vJadro, r);
	float zare = exp(-r * r * 3.5) * (1.0 - jadro);
	vec3 svetla = mix(vBarva, vec3(1.0), 0.65);
	float a = jadro * 0.95 + zare * 0.32;
	vec3 c = svetla * jadro * 0.95 + vBarva * zare * 0.32;
	if (vDruh > 1.5 && vDruh < 2.5) { float prs = 1.0 - smoothstep(0.05, 0.1, abs(r - 0.62)); a += prs * 0.9; c += vBarva * prs * 0.9; }
	gl_FragColor = vec4(c * vAlfa, a * vAlfa);
}`;
const VS_CARY = `
attribute vec3 aPoz; attribute vec3 aBarva; attribute float aSila; attribute float aStav;
uniform mat4 uMvp; uniform mat4 uMv; uniform vec2 uMlha; uniform vec2 uBlizko;
varying vec4 vC;
void main() {
	vec4 v = uMv * vec4(aPoz, 1.0);
	float d = max(1.0, -v.z);
	gl_Position = uMvp * vec4(aPoz, 1.0);
	float m = clamp((d - uMlha.x) / (uMlha.y - uMlha.x), 0.0, 1.0);
	float a = aSila * aStav * mix(1.0, 0.35, m) * smoothstep(uBlizko.x, uBlizko.y, d);
	vC = vec4(aBarva * a, a);
}`;
const FS_CARY = `precision mediump float; varying vec4 vC; void main() { gl_FragColor = vC; }`;
// pás kmene: vrchol se odsadí v prostoru kamery kolmo na tečnu i na směr pohledu (pás je vždy natočený ke kameře), šířka ve světových
// jednotkách se převede na px a sevře mezi uMinPx a uMaxPx (tenké vzdálené větve nezmizí, blízké nezaplní obrazovku)
const VS_PASY = `
attribute vec3 aPoz; attribute vec3 aTecna; attribute float aStrana; attribute float aSirka; attribute vec3 aBarva; attribute float aStav;
uniform mat4 uMv; uniform mat4 uProj; uniform float uMeritko; uniform float uNasobek; uniform float uMinPx; uniform float uMaxPx; uniform float uAlfa; uniform vec2 uMlha; uniform vec2 uBlizko;
varying float vStrana; varying vec4 vC;
void main() {
	vec4 v = uMv * vec4(aPoz, 1.0);
	vec3 t = mat3(uMv) * aTecna;
	vec3 n = cross(t, v.xyz);
	float nl = length(n);
	n = nl > 1e-6 ? n / nl : vec3(1.0, 0.0, 0.0);
	float d = max(1.0, -v.z);
	float wPx = clamp(aSirka * uNasobek * uMeritko / d, uMinPx, uMaxPx);
	float w = wPx * d / uMeritko;
	gl_Position = uProj * vec4(v.xyz + n * (aStrana * w * 0.5), 1.0);
	float m = clamp((d - uMlha.x) / (uMlha.y - uMlha.x), 0.0, 1.0);
	float a = uAlfa * aStav * mix(1.0, 0.35, m) * smoothstep(uBlizko.x, uBlizko.y, d);
	vStrana = aStrana; vC = vec4(aBarva, a);
}`;
const FS_PASY = `
precision mediump float;
varying float vStrana; varying vec4 vC;
uniform float uMekky;
void main() {
	float s = abs(vStrana);
	float okraj = uMekky > 0.5 ? (1.0 - s) * (1.0 - s) : 1.0 - smoothstep(0.6, 1.0, s);
	float a = vC.a * okraj;
	gl_FragColor = vec4(vC.rgb * a, a);
}`;
// opar: billboard na těžišti podstromu, poloměr v px jako chomáč ve 2D (podR × 1,15 + 3, 5-70 px), alfa z 2D sémantického zoomu (aAlfa per snímek)
const VS_OPAR = `
attribute vec3 aPoz; attribute vec2 aRoh; attribute float aVel; attribute vec3 aBarva; attribute float aSila; attribute float aAlfa;
uniform mat4 uMv; uniform mat4 uProj; uniform float uMeritko; uniform vec2 uMlha;
varying vec2 vRoh; varying float vA; varying vec3 vBarva;
void main() {
	vec4 v = uMv * vec4(aPoz, 1.0);
	float d = max(1.0, -v.z);
	float rPx = clamp(aVel * uMeritko / d * 1.15 + 3.0, 5.0, 70.0);
	float r = rPx * d / uMeritko;
	gl_Position = uProj * vec4(v.xyz + vec3(aRoh * r, 0.0), 1.0);
	float m = clamp((d - uMlha.x) / (uMlha.y - uMlha.x), 0.0, 1.0);
	vRoh = aRoh; vA = aSila * aAlfa * mix(1.0, 0.45, m); vBarva = aBarva;
}`;
const FS_OPAR = `
precision mediump float;
varying vec2 vRoh; varying float vA; varying vec3 vBarva;
void main() {
	float r2 = dot(vRoh, vRoh);
	if (r2 > 1.0) discard;
	float a = vA * 0.7 * exp(-4.0 * r2) * (1.0 - r2);
	gl_FragColor = vec4(vBarva * a, a);
}`;

function prelozShader(gl: WebGLRenderingContext, typ: number, zdroj: string) {
	const s = gl.createShader(typ)!;
	gl.shaderSource(s, zdroj); gl.compileShader(s);
	if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error('shader: ' + log); }
	return s;
}
// program: shadery se po slinkování odpojí a smažou hned (slinkovaný kód drží program), při chybě se uvolní i rozdělaný program
function sestavProgram(gl: WebGLRenderingContext, vs: string, fs: string, atributy: string[], uniformy: string[]) {
	const p = gl.createProgram();
	let sv: WebGLShader | null = null, sf: WebGLShader | null = null;
	try {
		sv = prelozShader(gl, gl.VERTEX_SHADER, vs); sf = prelozShader(gl, gl.FRAGMENT_SHADER, fs);
		gl.attachShader(p, sv); gl.attachShader(p, sf);
		atributy.forEach((a: string, i: number) => gl.bindAttribLocation(p, i, a));
		gl.linkProgram(p);
		gl.detachShader(p, sv); gl.detachShader(p, sf); gl.deleteShader(sv); gl.deleteShader(sf); sv = sf = null;
		if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('program: ' + gl.getProgramInfoLog(p));
	} catch (chyba: unknown) {
		if (sv) gl.deleteShader(sv);
		if (sf) gl.deleteShader(sf);
		gl.deleteProgram(p);
		throw chyba;
	}
	const u: Record<string, WebGLBuffer | null> = {};
	for (const n of uniformy) u[n] = gl.getUniformLocation(p, n);
	return { program: p, atributy, u };
}

function tovarna(j: Jadro3d) {
const kresliTagy = vytvorKresleniTagu(dokument => vytvorPrvek(dokument, 'canvas'));
 const texty = j.texty ?? vychoziTextyMapy();
	const okno = j.popisky3d.ownerDocument.defaultView!;
	const posluchace: { cil: EventTarget; typ: string; fn: EventListener; volby?: AddEventListenerOptions }[] = [];
	function naslouchej<K extends keyof (GlobalEventHandlersEventMap & { webglcontextlost: Event; webglcontextrestored: Event })>(cil: EventTarget, typ: K, fn: (e: (GlobalEventHandlersEventMap & { webglcontextlost: Event; webglcontextrestored: Event })[K]) => void, volby?: AddEventListenerOptions) {
		posluchace.push({ cil, typ, fn: fn as EventListener, volby });
		j.registruj(cil, typ, fn as EventListener, volby);
	}
	let zniceno = false, idSnimku = 0, casovacStartu: number | null = null;
	let { pocet, rodic, typ, vaha, jmeno, cesta, hloubka, potomci } = j;
	const platnoGl = j.platno3d, platnoP = j.popisky3d, pctx = platnoP.getContext('2d')!;
	let gl: WebGLRenderingContext = null!, progBody: Program3d = null!, progCary: Program3d = null!, progPasy: Program3d = null!, progOpar: Program3d = null!, ztracen = false;
	let podporovano = false, duvodNepodpory = '';
	let aktivni = false, rozlozeni: Rozlozeni3d = null!, geometrie: Geometrie3d = null!, rozlozeniMs = 0;
	let sirka = 0, vyska = 0, dpr = 1, maxBod = 64;
	let cekajiciKamera: Kamera3d | null = null;
	let kam = [0, 0, 1], cil = [0, 0, 0], nahoru = [0, 1, 0], dZakladni = 1;
	let mv: Float32Array, mvp: Float32Array, proj: Float32Array, meritkoCss = 1;
	let klidVyberu = false;
	let let_: Let3d = null!, posledniVstup = 0, kotvaKrouzeni: { r: number; theta: number; phi: number } = null!, casKrouzeni = 0, casovacKlidu: number | null = null, krouzeniZapnute = true;
	let smyckaBezi = false, posledniCas = 0, spinave = true, posledniKlicVyberu = '', snimku = 0, posledniSnimekMs = 0;
	// LOD: konec JS posledního snímku, čas žádosti o čekající snímek a začátek vstupu (první sloučená událost gesta), který si ho vyžádal
	let lod = 0, lodRucni = false, konecSnimku = 0, casPozadavku = 0, vstupOd = Infinity, zpomaleniMs = 0;
	const intervalyRaf: number[] = [];
	const stisknute = new Set();
	let shift = false;
	// per uzel odvozené pole
	let skryty: Uint8Array, kotva: Int32Array, stav: Float32Array, druh: Float32Array, barvy: Float32Array, alfaPopisku: Float32Array, prechod: Float32Array, oparAlfa: Float32Array;
	let ekrX: Float32Array, ekrY: Float32Array, ekrD: Float32Array, ekrR: Float32Array;
	// GL zdroje
	const buf: Record<string, WebGLBuffer | null> = {};
	let pocetZavislostiVrcholu = 0, pocetZvyraznenychVrcholu = 0, pocetBoduVyberu = 0;
	let impulzy: { a: number; b: number; odStredu: boolean; pocet: number; rgb: number[]; faze: number }[] = [], uzlyPopiskuVyberu: number[] = [], zasahyPopisku = new Map<number, Obdelnik>(), zasahyPopiskuVyberu = new Map<number, Obdelnik>(), pocetZavislosti = { krivky: 0, celkem: 0 }, zvPozPosledni: number[] | null = null;
	let barvaRgbNahrana: number[][] | null = null;   // pole barev 2D, z něhož jsou nahrané barvy geometrie; jiné pole = změna palety, barvy vrcholů se obnoví
	const casySnimku: number[] = [];
	// Note map ve 3D (C1): stav otevřené poznámky, let kamery ponoru a vlastní buffery (programy sdílí s vaultem, posluchače nemá)
	let nm: StavNoteMap3d | null = null, letNm: LetNoteMap3d | null = null;
	const bufNm: Record<string, WebGLBuffer | null> = {};

	// --- WebGL inicializace ---
	// Levná jednorázová sonda při načtení (kvůli neaktivnímu tlačítku): kontext na dočasném plátně, hned uvolněný. Skutečný kontext,
	// shadery a buffery vznikají až při první volbě 3D, výchozí 2D tak nedrží žádný WebGL zdroj.
	function sondaWebgl() {
		let g: WebGLRenderingContext | null = null;
		try { const c = vytvorPrvek(platnoP.ownerDocument, 'canvas'); c.width = c.height = 1; g = c.getContext('webgl') || (c.getContext('experimental-webgl') as WebGLRenderingContext | null); } catch { g = null; }
		if (!g) { duvodNepodpory = texty.bezWebgl; return false; }
		const ext = g.getExtension('WEBGL_lose_context');
		if (ext) ext.loseContext();
		return true;
	}
	function ziskejKontext() {
		try {
			gl = platnoGl.getContext('webgl', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' })!
				|| (platnoGl.getContext('experimental-webgl', { alpha: true, antialias: false, depth: false }) as WebGLRenderingContext);
		} catch { gl = null!; }
		if (!gl) { duvodNepodpory = texty.bezWebgl; return false; }
		napojKontext();   // životní cyklus od získání kontextu, dřív než vznikne první shader nebo buffer
		return true;
	}
	function napojKontext() {
		naslouchej(platnoGl, 'webglcontextlost', (e) => {
			e.preventDefault();
			ztracen = true;
			uvolniZdroje();   // objekty zanikly s kontextem, zůstaly by jen neplatné odkazy
			uvolniBufferyNm();

			podporovano = false; duvodNepodpory = texty.ztracenWebgl;
			j.vypadek3d(duvodNepodpory);
		});
		naslouchej(platnoGl, 'webglcontextrestored', () => {
			ztracen = false;
			rozlozeni = null!; geometrie = null!;
			podporovano = true; duvodNepodpory = '';
			j.oznacPodporu3d();
		});
	}
	// uvolnění GL zdrojů před novým sestavením (přepočet rozložení po otočení, obnova kontextu): buffery i programy se mažou explicitně,
	// jinak by každé otočení displeje nechalo na GPU starou sadu až do zániku plátna; po ztrátě kontextu jsou pryč samy, jen se zapomenou
	function uvolniZdroje() {
		if (gl && !ztracen) {
			for (const k of Object.keys(buf)) if (buf[k]) gl.deleteBuffer(buf[k]);
			for (const p of [progBody, progCary, progPasy, progOpar]) if (p) gl.deleteProgram(p.program);
		}
		for (const k of Object.keys(buf)) buf[k] = null;
		progBody = progCary = progPasy = progOpar = null!;
	}
	function sestavZdroje() {
		uvolniZdroje();
		try {
			progBody = sestavProgram(gl, VS_BODY, FS_BODY, ['aPoz', 'aBarva', 'aVel', 'aStav', 'aDruh'], ['uMvp', 'uMv', 'uMeritko', 'uMlha', 'uMaxBod', 'uPevnePx']);
			progCary = sestavProgram(gl, VS_CARY, FS_CARY, ['aPoz', 'aBarva', 'aSila', 'aStav'], ['uMvp', 'uMv', 'uMlha', 'uBlizko']);
			progPasy = sestavProgram(gl, VS_PASY, FS_PASY, ['aPoz', 'aTecna', 'aStrana', 'aSirka', 'aBarva', 'aStav'], ['uMv', 'uProj', 'uMeritko', 'uNasobek', 'uMinPx', 'uMaxPx', 'uAlfa', 'uMlha', 'uBlizko', 'uMekky']);
			progOpar = sestavProgram(gl, VS_OPAR, FS_OPAR, ['aPoz', 'aRoh', 'aVel', 'aBarva', 'aSila', 'aAlfa'], ['uMv', 'uProj', 'uMeritko', 'uMlha']);
		} catch (chyba: unknown) { uvolniZdroje(); throw chyba; }   // selhání jednoho programu nesmí nechat živé ty předchozí 
		const rozsah = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array | null;
		// strop průměru bodu včetně záře: blízké body by jinak zaplnily půl obrazovky a fill rate GPU (ne JS) určoval čas snímku (SwiftShader u vybraného uzlu 0,15-0,5 s/snímek při 220 px)
		maxBod = Math.min(rozsah ? rozsah[1] : 64, 72 * dpr);
		const staticke = {
			poz: rozlozeni.poz, vel: rozlozeni.polomerSveta,
			pasPoz: geometrie.pas.poz, pasTecna: geometrie.pas.tecna, pasStrana: geometrie.pas.strana, pasSirka: geometrie.pas.sirka, pasBarva: geometrie.pas.barva,
			tenkePoz: geometrie.tenke.poz, tenkeBarva: geometrie.tenke.barva, tenkeSila: geometrie.tenke.sila,
			stopPoz: geometrie.stopky.poz, stopBarva: geometrie.stopky.barva, stopSila: geometrie.stopky.sila,
			oparPoz: geometrie.opar.poz, oparRoh: geometrie.opar.roh, oparVel: geometrie.opar.vel, oparBarva: geometrie.opar.barva, oparSila: geometrie.opar.sila
		};
		for (const [k, data] of Object.entries(staticke)) { buf[k] = gl.createBuffer(); nahraj(k, data); }
		for (const k of ['barva', 'stav', 'druh', 'pasStav', 'tenkeStav', 'stopStav', 'oparAlfa', 'zavPoz', 'zavBarva', 'zavSila', 'zavStav', 'zvPoz', 'zvBarva', 'zvSila', 'zvStav', 'vybPoz', 'vybBarva', 'vybVel', 'vybStav', 'vybDruh', 'impPoz', 'impBarva', 'impVel', 'impStav', 'impDruh']) buf[k] = gl.createBuffer();
		// barvy vrcholů podle aktuální palety: geometrie mohla vzniknout dřív 
		obnovBarvyGeometrie();
		spinave = true;
	}
	// změna palety: body dostanou barvy v prebuduj, kmeny, tenké čáry, stopky a opar je mají na vrcholech - přepíšou se podle uzlu každého
	// vrcholu a nahrají znovu; programy ani rozložení se nemění
	function obnovBarvyGeometrie() {
		const barvaRgb = j.barvaRgb;
		for (const [cast, klic] of [[geometrie.pas, 'pasBarva'], [geometrie.tenke, 'tenkeBarva'], [geometrie.stopky, 'stopBarva'], [geometrie.opar, 'oparBarva']] as const) {
			const { barva, uzel } = cast;
			for (let v = 0; v < uzel.length; v++) { const c = barvaRgb[uzel[v]]; barva[v * 3] = c[0] / 255; barva[v * 3 + 1] = c[1] / 255; barva[v * 3 + 2] = c[2] / 255; }
			nahraj(klic, barva);
		}
		barvaRgbNahrana = barvaRgb;
	}
	function nahraj(klic: string, data: Float32Array, dynamicky = false) { gl.bindBuffer(gl.ARRAY_BUFFER, buf[klic]); gl.bufferData(gl.ARRAY_BUFFER, data, dynamicky ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
	}
	function pripojAtribut(prog: Program3d, jmenoAtributu: string, klic: string, slozek: number) {
		const idx = prog.atributy.indexOf(jmenoAtributu);
		gl.bindBuffer(gl.ARRAY_BUFFER, buf[klic]); gl.enableVertexAttribArray(idx); gl.vertexAttribPointer(idx, slozek, gl.FLOAT, false, 0, 0);
	}
	// rozložení a geometrie z aktuálního 2D (orientace a natažení podle displeje); po změně orientace se přepočítá a kamera vrátí na úvodní záběr
	function prepocitejRozlozeni() {
		const z = okno.performance.now();
		rozlozeni = rozlozZ2d(j);
		geometrie = sestavGeometrii(j, rozlozeni);
		rozlozeniMs = okno.performance.now() - z;
		alfaPopisku = new Float32Array(pocet); prechod = new Float32Array(pocet); oparAlfa = new Float32Array(geometrie.opar.vrcholu);
		if (gl && !ztracen) sestavZdroje();
		if (nm && gl && !ztracen) sestavGeometriiNm();
	}
	function zmenVelikost() {
		// Note map: měřítko plátna, střed volné plochy a bod poznámky před změnou (převod kamery a letu, prevedNoteMapPoZmene)
		const predNm = nm && rozlozeni ? { m: meritkoCss, q: (nm.stredPlochy ?? stredPlochyNm()).slice(), P: nm.pocatek.slice(), w: sirka, h: vyska } : null;
		dpr = Math.min(okno.devicePixelRatio || 1, j.jeTelefon() ? MAX_DPR_TELEFON : MAX_DPR);
		[sirka, vyska] = j.rozmery();
		if (!sirka || !vyska || j.jePozastaveno()) { pozastav(); return; }
		for (const c of [platnoGl, platnoP]) { c.width = Math.round(sirka * dpr); c.height = Math.round(vyska * dpr); }
		meritkoCss = vyska / (2 * Math.tan(ZORNY_UHEL / 2));
		if (rozlozeni) {
			if (rozlozeni.otoceno !== j.otoceno || rozlozeni.natazeni !== j.natazeni) {
				// selhání sestavení po otočení musí přepnout do 2D jako při zapnutí a obnově, jinak by 3D zamrzlo nad prázdnými programy 
				try { prepocitejRozlozeni(); } catch (chyba: unknown) { podporovano = false; duvodNepodpory = texty.selhalWebgl + (chyba as Error).message; j.vypadek3d(duvodNepodpory); return; }
				// otevřená Note map drží svůj záběr (převod níž), vault bez ní se vrátí na úvodní záběr
				if (!nm) { const zaber = vychoziZaber(!!let_?.zachovejCil || !!j.historie); kam = zaber.kam; cil = zaber.cil; nahoru = [0, 1, 0]; let_ = null!; kotvaKrouzeni = null!; }
			}
			if (predNm && nm) prevedNoteMapPoZmene(predNm);
			const zaber = vychoziZaber(!!let_?.zachovejCil || !!j.historie);
			dZakladni = zaber.d;
			// Celek letí k výchozímu záběru: po změně velikosti míří na nový a konec sedí přesně na něj .
			// Bezpečná vzdálenost jen přibere kouli kolem nového cíle. Rozdíl mezi zobrazeným stavem a novou interpolací
			// v čase posledního snímku (navaz) plynule zmizí do konce letu, takže cíl ani vzdálenost neskočí v žádné fázi letu.
			// Pozdní resize dostane aspoň DOJEZD_CELKU_PO_RESIZE_MS: časová osa letu se od posledního snímku natáhne, t zůstane spojité.
			// Pevný termín : resize se shodným cílovým záběrem let nemění vůbec; změna cíle smí konec posunout,
			// ale nikdy za konecPuvodni + DOJEZD_CELKU_PO_RESIZE_MS, ať přijde resize-ů kolik chce.
			if (let_ && let_.orientace && !(shodnyBod(zaber.kam, let_.doKam) && shodnyBod(zaber.cil, let_.doCile))) {
				const l = let_, t0 = l.t || 0;
				const casSnimku = l.start + t0 * l.trvani, konec = l.start + l.trvani;
				const novyKonec = Math.min(casSnimku + DOJEZD_CELKU_PO_RESIZE_MS, l.konecPuvodni + DOJEZD_CELKU_PO_RESIZE_MS);
				if (novyKonec > konec) { l.trvani = (novyKonec - casSnimku) / (1 - t0); l.start = casSnimku - t0 * l.trvani; }
				Object.assign(l, { doKam: zaber.kam, doCile: zaber.cil, doD: zaber.d });
				if (l.orientace.uhel >= 1e-3) for (let i = 0; i < pocet; i++) l.bezpecnaD = Math.max(l.bezpecnaD, delka(sub(poziceUzlu(i), zaber.cil)) * 1.08);
				const s = cilAVzdalenostCelku(l, t0);
				l.navaz = { t0, cil: sub(cil, s.cil), d: vzdalenost() - s.d };
			}
		}
		pozadujSnimek();
	}

	// --- odvozená data podle stavu 2D (sbalení, výběr, paleta, závislosti) ---
    let bodyTagu: BodTagu[] = [], zdrojTagu: TagMapy[] | undefined, rozlozeniTagu: Rozlozeni3d | undefined;
    let zasahyTagu: TagNaPlatne[] = [];
    function pripravTagy() {
     if (!j.tagy?.length) { bodyTagu = []; return; }
     if (zdrojTagu !== j.tagy || rozlozeniTagu !== rozlozeni) {
      bodyTagu = rozlozTagy3d(j.tagy ?? [], rozlozeni.poz); zdrojTagu = j.tagy; rozlozeniTagu = rozlozeni;
     }
    }
    function kresliVrstvaTagu(cas: number) {
     if (!j.tagy?.length) { zasahyTagu = []; return false; }
     pripravTagy();
     const viditelnost = j.viditelneTagy?.() ?? { uzly: [], cary: [] };
     zasahyTagu = viditelnost.uzly.flatMap(index => {
      const bod = bodyTagu[index], p = promitniBod(bod.x, bod.y, bod.z);
      return p ? [{ index: pocet + index, x: p[0], y: p[1], r: Math.max(3, Math.min(18, bod.r * meritkoCss / p[2])), key: j.tagy![index].key, name: j.tagy![index].name, velky: j.tagy![index].notes.length >= 10 || j.vybranyTag === index }] : [];
     });
     const cary = viditelnost.cary.flatMap(([tag, note]) => {
      const bod = bodyTagu[tag], p = promitniBod(bod.x, bod.y, bod.z), k = viditelnaKotva(note);
      return p && ekrD[k] > 0 ? [{ a: [ekrX[k], ekrY[k]], b: p }] : [];
     });
     return kresliTagy(pctx, zasahyTagu, cary, barvaTagu(j.paletaIdx ?? 0), cas, priblizeni(), Math.max(0, rozpocetPopisku() - zasahyPopisku.size - zasahyPopiskuVyberu.size), svetlaBarvaTagu(j.paletaIdx ?? 0));
    }
	function prebuduj() {
		const sbalene = j.sbalene, vybrany = j.vybrany, barvaRgb = j.barvaRgb;
		if (barvaRgb !== barvaRgbNahrana) { obnovBarvyGeometrie(); if (nm) sestavGeometriiNm(); }   // paleta: i barvy Note map (2D je bere v každém snímku)
		skryty = new Uint8Array(pocet); kotva = new Int32Array(pocet); stav = new Float32Array(pocet); druh = new Float32Array(pocet); barvy = new Float32Array(pocet * 3);
		for (let i = 0; i < pocet; i++) {
			const r = rodic[i];
			skryty[i] = i > 0 && (skryty[r] || (r !== 0 && sbalene.has(cesta[r]))) ? 1 : 0;
			kotva[i] = skryty[i] ? kotva[r] : i;
			druh[i] = i === 0 ? 3 : typ[i] === 0 ? (sbalene.has(cesta[i]) && potomci[i].length ? 2 : 1) : 0;
			barvy[i * 3] = barvaRgb[i][0] / 255; barvy[i * 3 + 1] = barvaRgb[i][1] / 255; barvy[i * 3 + 2] = barvaRgb[i][2] / 255;
		}
		// zvýraznění výběru: vybraný, cesta ke kořeni (slábne), přímí potomci a cíle vazeb; ostatní ztlumené. Kmeny a stopky hierarchie
		// se zvýrazní svým stavem (pás zůstane prohnutý), paprsky vazeb jsou samostatné čáry
		const zvyraz = new Float32Array(pocet);
		uzlyPopiskuVyberu = []; impulzy = [];
		const zvPoz: number[] = [], zvBarva: number[] = [], zvSila: number[] = [];
		const pridejCaru = (a: number, b: number, rgb: number[], sila: number) => { zvPoz.push(rozlozeni.poz[a * 3], rozlozeni.poz[a * 3 + 1], rozlozeni.poz[a * 3 + 2], rozlozeni.poz[b * 3], rozlozeni.poz[b * 3 + 1], rozlozeni.poz[b * 3 + 2]); zvBarva.push(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, rgb[0] / 255, rgb[1] / 255, rgb[2] / 255); zvSila.push(sila, sila); };
		if (vybrany >= 0 && (!j.historie || j.uzelVHistorii?.(vybrany))) {
			const stred = kotva[vybrany];
			zvyraz[stred] = 1;
			uzlyPopiskuVyberu.push(stred);
			let alfa = 1;
			for (let d = stred, a = rodic[d]; a >= 0; d = a, a = rodic[a], alfa *= 0.65) {
				zvyraz[a] = Math.max(zvyraz[a], alfa);
				if (uzlyPopiskuVyberu.length === 1) uzlyPopiskuVyberu.push(a);
			}
			if (stred === vybrany) {
				const deti = potomci[vybrany].filter((d: number) => !skryty[d] && (!j.historie || j.uzelVHistorii?.(d))).sort((p: number, q: number) => vaha[q] - vaha[p]);
				const tlum = Math.min(1, 6 / Math.sqrt(deti.length || 1));
				for (const d of deti) zvyraz[d] = Math.max(zvyraz[d], Math.max(0.5, tlum));
				uzlyPopiskuVyberu.push(...deti);
			}
			const paleta = j.paleta, vazby = j.vazbyUzlu(vybrany);
			for (const s of [{ mapa: vazby.ven, hex: paleta.ven, odStredu: true }, { mapa: vazby.dovnitr, hex: paleta.dovnitr, odStredu: false }]) {
				const skupiny = new Map<number, number>();
				for (const [uzel, n] of s.mapa) { if (j.historie && !j.uzelVHistorii?.(uzel)) continue; const k = kotva[uzel]; skupiny.set(k, (skupiny.get(k) || 0) + n); }
				const serazene = [...skupiny.entries()].sort((p, q) => q[1] - p[1]).slice(0, MAX_SKUPIN_VAZEB);
				const maxN = serazene.length ? serazene[0][1] : 1, rgb = j.hexNaRgb(s.hex);
				// stovky paprsků z jednoho bodu by se sečetly v bílou plochu: od ~100 skupin síla klesá s odmocninou počtu
				const tlumPoctu = Math.min(1, 10 / Math.sqrt(serazene.length || 1));
				serazene.forEach(([k, n], poradi) => {
					if (k === stred || j.historie && !j.uzelVHistorii?.(k)) return;
					const sila = Math.log2(n + 1) / Math.log2(maxN + 1);
					zvyraz[k] = Math.max(zvyraz[k], 0.9);
					pridejCaru(stred, k, rgb, (0.18 + 0.42 * sila) * tlumPoctu);
					if (poradi < MAX_IMPULZU_SMER) impulzy.push({ a: stred, b: k, odStredu: s.odStredu, pocet: 1 + Math.min(2, Math.round(sila * 2)), rgb, faze: j.odchylka(String(k), 'faze') });
				});
			}
		}
		for (let i = 0; i < pocet; i++) stav[i] = skryty[i] ? 0 : vybrany < 0 ? 1 : (zvyraz[i] || 0.12);
		if (j.historie) for (let i = 0; i < pocet; i++) {
   if (!j.uzelVHistorii?.(i)) { stav[i] = 0; skryty[i] = 1; }
   else stav[i] *= j.alfaHistorie?.(i) ?? 1;
  }
		// otevřená Note map: vault ztlumený jako pod závojem 2D; se zavřenou Note map beze změny (D4)
		const tlum = nm ? NOTE_MAP_3D.tlumeniVaultu : 1;
		if (tlum !== 1) for (let i = 0; i < pocet; i++) stav[i] *= tlum;
		// stav na vrcholy pásů, tenkých čar a stopek podle uzlu potomka (skrytá nebo ztlumená větev zhasne i s kmenem)
		const stavVrcholu = (uzly: Int32Array) => { const s = new Float32Array(uzly.length); for (let v = 0; v < uzly.length; v++) s[v] = stav[uzly[v]]; return s; };
		nahraj('barva', barvy); nahraj('stav', stav); nahraj('druh', druh);
		nahraj('pasStav', stavVrcholu(geometrie.pas.uzel)); nahraj('tenkeStav', stavVrcholu(geometrie.tenke.uzel)); nahraj('stopStav', stavVrcholu(geometrie.stopky.uzel));
		pocetZvyraznenychVrcholu = zvSila.length; zvPozPosledni = zvPoz;
		if (pocetZvyraznenychVrcholu) { nahraj('zvPoz', new Float32Array(zvPoz)); nahraj('zvBarva', new Float32Array(zvBarva)); nahraj('zvSila', new Float32Array(zvSila)); nahraj('zvStav', new Float32Array(zvSila.length).fill(tlum)); }
		// vybraný bod se zářivějším dvorcem
		pocetBoduVyberu = 0;
		if (vybrany >= 0 && stav[kotva[vybrany]] > 0 && !nm) {   // dvorec poznámky s otevřenou Note map nahrazuje její střed
			const s = kotva[vybrany], rgb = barvaRgb[s];
			nahraj('vybPoz', new Float32Array([rozlozeni.poz[s * 3], rozlozeni.poz[s * 3 + 1], rozlozeni.poz[s * 3 + 2], rozlozeni.poz[s * 3], rozlozeni.poz[s * 3 + 1], rozlozeni.poz[s * 3 + 2]]));
			nahraj('vybBarva', new Float32Array([rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, 1, 1, 1]));
			nahraj('vybVel', new Float32Array([rozlozeni.polomerSveta[s] * 1.6, rozlozeni.polomerSveta[s] * 2.4]));
			nahraj('vybStav', new Float32Array([1, 0.45])); nahraj('vybDruh', new Float32Array([0, 0]));
			pocetBoduVyberu = 2;
		}
		prebudujZavislosti();
		spinave = false;
	}
	// závislosti mezi kotvami (sbalená větev se počítá do své složky), procento v záběru a samostatný strop 3D
 const { MAX_KRIVEK_3D, KLID_KAMERY_MS } = konstantyVazeb();
 const agregaceVazeb = vytvorCacheAgregace();
 let kotvyAgregace: Int32Array | null = null, historieAgregace = -1, vazbyAgregace: number[][] | null = null, vseAgregovane: [number, number][] = [];
 let podpisKameryVazeb = '', posledniPohybVazeb = 0, cekaVyberVazeb = false, prepocetVazeb = 0, prepocetVazebMs = 0;
 let vybraneParyVazeb: [number, number][] = [];
 function podpisKamery() { return [...kam, ...cil, ...nahoru, sirka, vyska].join('|'); }
 function prebudujZavislosti() {
  const zacatek = okno.performance.now();
  podpisKameryVazeb = podpisKamery(); cekaVyberVazeb = false;
  vybraneParyVazeb = [];
  prepocetVazeb++;
		pocetZavislostiVrcholu = 0;
		pocetZavislosti = { krivky: 0, celkem: 0 };
		if (!j.zavislostiZapnute) return;
  const odhaleno = j.pocetOdhalenych ?? -1;
  if (kotvyAgregace !== kotva || historieAgregace !== odhaleno || vazbyAgregace !== j.vazby) {
   const odhalene = Uint8Array.from({ length: pocet }, (_, i) => !j.historie || j.uzelVHistorii?.(i) ? 1 : 0);
   vseAgregovane = agregaceVazeb.nacti(j.vazby, kotva, odhalene);
   kotvyAgregace = kotva; historieAgregace = odhaleno; vazbyAgregace = j.vazby;
  }
  const vse = vseAgregovane, maxPocet = vse.length ? vse[0][1] : 1;
  spocitejMatice(); promitniVse();
  const vyber = vyberVazby(vse, pocet, i => poziceKonceVazby(i), { sirka, vyska }, j.hustotaVazeb, MAX_KRIVEK_3D, true);
  const { krivky } = vyber;
  vybraneParyVazeb = krivky;
		pocetZavislosti = { krivky: krivky.length, celkem: vyber.celkem };
		const rgb = j.hexNaRgb(j.paleta.vazba), tlum = j.vybrany >= 0 ? 0.15 : 1;
		const poz = new Float32Array(krivky.length * 6), barva = new Float32Array(krivky.length * 6), sila = new Float32Array(krivky.length * 2), st = new Float32Array(krivky.length * 2).fill(tlum);
		krivky.forEach(([klic, n], q) => {
			const a = Math.floor(klic / pocet), b = klic % pocet, o = q * 6, s = Math.log2(n + 1) / Math.log2(maxPocet + 1);
			poz[o] = rozlozeni.poz[a * 3]; poz[o + 1] = rozlozeni.poz[a * 3 + 1]; poz[o + 2] = rozlozeni.poz[a * 3 + 2];
			poz[o + 3] = rozlozeni.poz[b * 3]; poz[o + 4] = rozlozeni.poz[b * 3 + 1]; poz[o + 5] = rozlozeni.poz[b * 3 + 2];
			for (let k = 0; k < 2; k++) { barva[o + k * 3] = rgb[0] / 255; barva[o + k * 3 + 1] = rgb[1] / 255; barva[o + k * 3 + 2] = rgb[2] / 255; }
			sila[q * 2] = sila[q * 2 + 1] = 0.05 + 0.3 * s;
		});
		pocetZavislostiVrcholu = krivky.length * 2;
		if (pocetZavislostiVrcholu) { nahraj('zavPoz', poz); nahraj('zavBarva', barva); nahraj('zavSila', sila); nahraj('zavStav', st); }
		if (aktivni) j.infoZavislosti(texty.vazbyPocet(krivky.length, vyber.celkem));
  prepocetVazebMs = okno.performance.now() - zacatek;
	}

 function poziceKonceVazby(i: number) {
  const x = rozlozeni.poz[i * 3], y = rozlozeni.poz[i * 3 + 1], z = rozlozeni.poz[i * 3 + 2], m = mvp;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 0) return undefined;
  return { x: ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * sirka, y: (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * vyska };
 }

	// --- kamera ---
	function stavKamery(): Kamera3d | null {
		return cekajiciKamera ? platnaKamera3d(cekajiciKamera) : rozlozeni ? { kam: kam.slice(), cil: cil.slice(), nahoru: nahoru.slice() } : null;
	}
	function obnovKameru(stav: unknown) {
		cekajiciKamera = platnaKamera3d(stav);
		if (!rozlozeni) return;
		const z = vychoziZaber(), ulozena = cekajiciKamera;
		const rozumna = ulozena && [...ulozena.kam, ...ulozena.cil].every(n => Math.abs(n) <= Math.max(1, rozlozeni.R) * 100);
		kam = rozumna ? ulozena.kam.slice() : z.kam;
		cil = rozumna ? ulozena.cil.slice() : z.cil;
		nahoru = rozumna ? ulozena.nahoru.slice() : [0, 1, 0];
		cekajiciKamera = null; let_ = null!; kotvaKrouzeni = null!;
		vstup(); pozadujSnimek();
	}
	function vzdalenost() { return delka(sub(kam, cil)); }
	function omezVzdalenost(d: number) {
     let maxR = rozlozeni.R;
     pripravTagy();
     for (const index of j.viditelneTagy?.().uzly ?? []) { const bod = bodyTagu[index]; maxR = Math.max(maxR, Math.hypot(bod.x, bod.y, bod.z) + bod.r); }
     return sevri(d, typeof nm !== 'undefined' && nm ? nm.dOtevreni / NOTE_MAP_3D.maxPriblizeni : Math.max(2, rozlozeni.R * 0.01), maxR * 8);
    }
	// úvodní záběr: zepředu (osa z, bez elevace), takže se mapa promítá jako 2D neuron; kamera v nejmenší vzdálenosti, při níž obal
	// všech bodů zabere PODIL_ZABERU užší strany, cíl ve středu obalu (na šířku i na výšku stejně, orientaci už nese 2D rozložení)
	function vychoziZaber(bezHistorie = false) {
		const smer = [0, 0, 1];
		const z = zaberNaVsechnyBody(smer, [0, 1, 0], PODIL_ZABERU, bezHistorie);
		return { kam: add(z.cil, nasob(smer, z.d)), cil: z.cil, d: z.d };
	}
	// cíl ve středu obalu bodů kolmo na směr pohledu a nejmenší vzdálenost kamery od něj, při níž všechny body leží uvnitř podílu zorného pole
	function zaberNaVsechnyBody(smer: number[], nahoruV: number[], podil: number, bezHistorie = false) {
		const f = nasob(jednotkovy(smer), -1), bok = jednotkovy(kriz(f, nahoruV)), n = kriz(bok, f);
		const ty = Math.tan(ZORNY_UHEL / 2) * podil, tx = ty * sirka / Math.max(1, vyska), p = Array.from(rozlozeni.poz);
        pripravTagy();
        for (const index of j.viditelneTagy?.(bezHistorie).uzly ?? []) { const bod = bodyTagu[index]; p.push(bod.x, bod.y, bod.z); }
        const pocetBodu = p.length / 3;
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
		for (let i = 0; i < pocetBodu; i++) {
			const q = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], x = skalar(q, bok), y = skalar(q, n);
			x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
		}
		let cil = add(nasob(bok, (x0 + x1) / 2), nasob(n, (y0 + y1) / 2)), d = 1;
		// perspektiva posouvá střed promítnutého obalu proti středu světového: pár iterací posune cíl podle promítnuté nesouměrnosti
		for (let krok = 0; krok < 4; krok++) {
			d = 1;
			for (let i = 0; i < pocetBodu; i++) {
				const rel = [p[i * 3] - cil[0], p[i * 3 + 1] - cil[1], p[i * 3 + 2] - cil[2]];
				const z = -skalar(rel, f), x = Math.abs(skalar(rel, bok)), y = Math.abs(skalar(rel, n));
				d = Math.max(d, z + x / tx, z + y / ty);
			}
			let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
			for (let i = 0; i < pocetBodu; i++) {
				const rel = [p[i * 3] - cil[0], p[i * 3 + 1] - cil[1], p[i * 3 + 2] - cil[2]], h = Math.max(1, d + skalar(rel, f));
				const u = skalar(rel, bok) / h, v = skalar(rel, n) / h;
				u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
			}
			cil = add(cil, add(nasob(bok, (u0 + u1) / 2 * d), nasob(n, (v0 + v1) / 2 * d)));
		}
		return { cil, d: omezVzdalenost(d) };
	}
	// trackball: posun ukazatele po plátně (v CSS px) otočí oko i vektor nahoru kolem osy kolmé na směr pohybu
	function otoc(dx: number, dy: number) {
		const nx = dx / (sirka * 0.5), ny = -dy / (sirka * 0.5), uhel = Math.hypot(nx, ny) * RYCHLOST_ROTACE;
		if (uhel < 1e-9) return;
		const oko = sub(kam, cil), smerOka = jednotkovy(oko), n = jednotkovy(nahoru), bok = jednotkovy(kriz(n, smerOka));
		const pohyb = add(nasob(n, ny), nasob(bok, nx));
		const osa = jednotkovy(kriz(pohyb, oko));
		if (!Number.isFinite(osa[0]) || delka(osa) < 0.5) return;
		kam = add(cil, otocKolem(oko, osa, uhel));
		nahoru = jednotkovy(otocKolem(nahoru, osa, uhel));
	}
	function posun(dx: number, dy: number, rychlost: number = RYCHLOST_POSUNU.mys) {
		const oko = sub(kam, cil), d = delka(oko);
		const zmX = dx / sirka * d * rychlost, zmY = dy / vyska * d * rychlost;
		const bok = jednotkovy(kriz(oko, nahoru)), n = jednotkovy(nahoru);
		const krok = add(nasob(bok, zmX), nasob(n, zmY));
		kam = add(kam, krok); cil = add(cil, krok);
	}
	function zoom(faktor: number) {
		if (!(faktor > 0) || faktor === 1) return;
		const oko = sub(kam, cil), d = omezVzdalenost(delka(oko) * faktor);
		kam = add(cil, nasob(jednotkovy(oko), d));
	}
	function vstup() {
		klidVyberu = false;
		posledniVstup = okno.performance.now();
		kotvaKrouzeni = null!;
		let_ = null!;   // přerušený přelet nechá kameru tam, kde je
		if (letNm) { const l = letNm; letNm = null; if (l.navrat) l.poTe?.(false); }
		j.aktualizujCelek?.();   // až po zrušení přeletu: během přeletu popisek Celek/Detail stojí 
		naplanujKlid();
	}
	function naplanujKlid() {
		if (casovacKlidu) okno.clearTimeout(casovacKlidu);
		casovacKlidu = null;
		if (zniceno || !aktivni || j.jePozastaveno() || !krouzeniZapnute) return;
		const za = Math.max(0, KROUZENI.prodlevaMs - (okno.performance.now() - posledniVstup)) + 20;
		casovacKlidu = okno.setTimeout(() => { casovacKlidu = null; pozadujSnimek(); }, za);
	}
	function sfericke(v: number[]) { const r = delka(v) || 1; return { r, theta: Math.atan2(v[0], v[2]), phi: Math.acos(sevri(v[1] / r, -1, 1)) }; }
	const zeSferickych = (s: { r: number; theta: number; phi: number }): Vektor3 => [s.r * Math.sin(s.phi) * Math.sin(s.theta), s.r * Math.cos(s.phi), s.r * Math.sin(s.phi) * Math.cos(s.theta)];
	function zacniPrelet(doKam: number[], doCile: number[], trvani: number, poTe: (() => void) | null) {
		let_ = { start: okno.performance.now(), trvani, odKam: kam.slice(), doKam, odCile: cil.slice(), doCile, poTe } as Let3d;
		kotvaKrouzeni = null!;
		pozadujSnimek();
	}
	function krokPreletu(cas: number) {
		const t = Math.min(1, (cas - let_.start) / let_.trvani), k = hladceKubicky(t);
		if (let_.orientace) {
			// Jeden kubický náběh udrží i otočení o 180° pod 8° za snímek 16,7 ms.
			const l = let_, otoceni = hladce(sevri((t - 0.2) / 0.6, 0, 1));
			const uhel = l.orientace.uhel * (1 - otoceni), osa = l.orientace.osa;
			const smer = otocKolem([0, 0, 1], osa, uhel);
			// Klidové kroužení může mít nahoru mírně nekolmé k oku. Jeho odchylka mizí plynule, bez skoku na začátku.
			const lokalniNahoru = jednotkovy(add(nasob(l.lokalniNahoru, 1 - otoceni), [0, otoceni, 0]));
			nahoru = otocKolem(lokalniNahoru, osa, uhel);
			const s = cilAVzdalenostCelku(l, t), n = l.navaz, zbyva = n ? 1 - hladce((t - n.t0) / Math.max(1e-6, 1 - n.t0)) : 0;
			cil = zbyva ? add(s.cil, nasob(n.cil, zbyva)) : s.cil;
			kam = add(cil, nasob(smer, zbyva ? s.d + n.d * zbyva : s.d));
			l.t = t;
			if (t >= 1) { const z = l.zachovejCil ? { kam: l.doKam, cil: l.doCile } : vychoziZaber(); kam = z.kam; cil = z.cil; nahoru = [0, 1, 0]; kotvaKrouzeni = null!; }
		} else {
			kam = add(let_.odKam, nasob(sub(let_.doKam, let_.odKam), k));
			cil = add(let_.odCile, nasob(sub(let_.doCile, let_.odCile), k));
		}
		if (t >= 1) { const hotovo = let_.poTe; let_ = null!; posledniVstup = cas; if (hotovo) hotovo(); j.aktualizujCelek?.(); }
	}
	// shodný bod záběru v toleranci 1e-6 (resize, který cílový záběr nezmění)
	function shodnyBod(a: number[], b: number[]) { return a.every((v: number, i: number) => Math.abs(v - b[i]) <= 1e-6); }
	// cíl a vzdálenost letu Celku v čase t podle parametrů letu (bez navázání po resize)
	function cilAVzdalenostCelku(l: Let3d, t: number) {
		const otoceni = hladce(sevri((t - 0.2) / 0.6, 0, 1));
		const d = t < 0.2 ? l.odD + (l.bezpecnaD - l.odD) * hladceKubicky(t / 0.2)
			: t > 0.8 ? l.bezpecnaD + (l.doD - l.bezpecnaD) * hladceKubicky((t - 0.8) / 0.2) : l.bezpecnaD;
		return { cil: add(l.odCile, nasob(sub(l.doCile, l.odCile), otoceni)), d };
	}
	function poziceUzlu(i: number) { return [rozlozeni.poz[i * 3], rozlozeni.poz[i * 3 + 1], rozlozeni.poz[i * 3 + 2]]; }
	// viditelný zástupce uzlu podle aktuálního sbalení (nejvyšší sbalený předek), čtený přímo ze stavu 2D: pole kotva z prebuduj
	// může být po rozbalení předků hledáním ještě staré a přelet by mířil na sbalenou složku místo na hledaný bod
	function viditelnaKotva(i: number) {
		let k = i;
		for (let a = rodic[i]; a > 0; a = rodic[a]) if (j.sbalene.has(cesta[a])) k = a;
		return k;
	}
	// poloměr viditelného podstromu uzlu k (největší vzdálenost viditelného potomka; sbalená složka se počítá jako bod, dovnitř se nejde)
	function polomerPodstromu(k: number) {
		const p = poziceUzlu(k), zasobnik = [k];
		let r = 0;
		while (zasobnik.length) {
			const n = zasobnik.pop()!;
			for (const d of potomci[n]) {
				r = Math.max(r, delka(sub(poziceUzlu(d), p)));
				if (typ[d] === 0 && !j.sbalene.has(cesta[d])) zasobnik.push(d);
			}
		}
		return r;
	}
	// vzdálenost dosednutí: poloměr záběru z podstromu a rodiče (viz PRELET), vzdálenost tak, aby se vešel do užšího rozměru zorného pole
	function vzdalenostDosednuti(k: number) {
		const R = rozlozeni.R, dRodice = rodic[k] >= 0 ? delka(sub(poziceUzlu(rodic[k]), poziceUzlu(k))) : 0;
		const r = sevri(Math.max(polomerPodstromu(k) * PRELET.podilPodstromu, dRodice * PRELET.podilRodice), R * PRELET.minPolomer, R * PRELET.maxPolomer);
		const uhel = Math.min(ZORNY_UHEL, 2 * Math.atan(Math.tan(ZORNY_UHEL / 2) * sirka / Math.max(1, vyska)));
		return omezVzdalenost(r / Math.sin(uhel / 2) * PRELET.rezerva);
	}
	// přelet k bodu: cíl je viditelný zástupce uzlu, směr pohledu zůstane, natočí se o 15° v azimutu; po doletu hned kroužení
	function preletKUzlu(i: number) {
        if (i >= pocet) {
         pripravTagy(); const bod = bodyTagu[i - pocet]; if (!bod) return;
         const p = [bod.x, bod.y, bod.z], d = Math.max(80, rozlozeni.R * 0.25);
         zacniPrelet(add(p, nasob(jednotkovy(sub(kam, cil)), d)), p, 900, () => naplanujKlid()); return;
        }
		const k = viditelnaKotva(i), p = poziceUzlu(k);
		const d = vzdalenostDosednuti(k);
		let smer = sub(kam, p);
		if (delka(smer) < 1e-3) smer = [0, 0, 1];
		const s = sfericke(smer);
		s.theta += PRELET.azimutRad; s.r = d;
		const doKam = add(p, zeSferickych(s)), cesta_ = delka(sub(doKam, kam));
		const trvani = sevri(PRELET.minMs + PRELET.msNaJednotku * cesta_, PRELET.minMs, PRELET.maxMs);
		zacniPrelet(doKam, p, trvani, () => { kotvaKrouzeni = null!; posledniVstup = okno.performance.now() - KROUZENI.prodlevaMs - 1; naplanujKlid(); pozadujSnimek(); });
	}
	function celek(zachovejCil = false) {
		if (!rozlozeni) return;
		const z = vychoziZaber(), orientace = orientaceKamery(sub(kam, cil), nahoru);
		let bezpecnaD = Math.max(vzdalenost(), z.d);
		// Při změně orientace zůstane oko vně koule obalující mapu pro oba konce pohybujícího se cíle.
		if (orientace.uhel >= 1e-3) for (let i = 0; i < pocet; i++) bezpecnaD = Math.max(bezpecnaD, delka(sub(poziceUzlu(i), cil)) * 1.08, delka(sub(poziceUzlu(i), z.cil)) * 1.08);
		zacniPrelet(z.kam, z.cil, DOBA_PRELETU_CELEK, () => naplanujKlid());
		Object.assign(let_, { zachovejCil, orientace, odD: vzdalenost(), doD: z.d, bezpecnaD, konecPuvodni: let_.start + DOBA_PRELETU_CELEK,
			lokalniNahoru: otocKolem(nahoru, orientace.osa, -orientace.uhel) });
	}
	function letNa(i: number) { if (!rozlozeni) return; preletKUzlu(i); }
	// Detail (přelet na kotvu výběru) viditelně změní záběr : vzdálenost dosednutí jiná o víc než 1 % (tolerance
	// jeCelek), nebo kotva od středu dál než 1 % menšího rozměru plochy (cíl kamery se promítá do středu); natočení o azimut se nepočítá
	function detailZmeniZaber(i: number) {
        if (i >= pocet) return true;
		if (!rozlozeni) return false;
		const k = viditelnaKotva(i), d = vzdalenost();
		if (Math.abs(vzdalenostDosednuti(k) - d) > d * 0.01) return true;
		const p = promitni(k);
		return !p || Math.hypot(p.x - sirka / 2, p.y - vyska / 2) > Math.min(sirka, vyska) * 0.01;
	}
	// klidové kroužení: po prodlevě pomalá orbita kolem cíle s náběhem, kýváním elevace a dýcháním vzdálenosti
	function krokKrouzeni(cas: number, dt: number) {
		const klid = cas - posledniVstup;
		if (j.historie) { kotvaKrouzeni = null!; return false; }
		if (klidVyberu || !krouzeniZapnute || klid <= KROUZENI.prodlevaMs) return false;
		const nabeh = Math.min(1, (klid - KROUZENI.prodlevaMs) / KROUZENI.nabehMs);
		if (!kotvaKrouzeni) { kotvaKrouzeni = sfericke(sub(kam, cil)); casKrouzeni = 0; }
		casKrouzeni += dt * nabeh;
		const t = casKrouzeni, a = kotvaKrouzeni;
		const elev = KROUZENI.elevaceDeg * Math.PI / 180 * Math.sin(2 * Math.PI * t / KROUZENI.periodaElevaceS);
		const dych = 1 + KROUZENI.dychani * Math.sin(2 * Math.PI * t / KROUZENI.periodaDychaniS);
		kam = add(cil, zeSferickych({ r: a.r * dych, theta: a.theta + KROUZENI.uhlovaRychlost * t, phi: sevri(a.phi + elev, 0.05, Math.PI - 0.05) }));
		return true;
	}
	function krokLetuKlavesami(dt: number) {
		if (!stisknute.size) return false;
		const d = vzdalenost(), rychlost = sevri(d * 0.8, 10, 600) * (shift ? 3 : 1);
		const vpred = jednotkovy(sub(cil, kam)), vpravo = jednotkovy(kriz(vpred, nahoru));
		let krok = [0, 0, 0];
		if (stisknute.has('w')) krok = add(krok, vpred);
		if (stisknute.has('s')) krok = sub(krok, vpred);
		if (stisknute.has('d')) krok = add(krok, vpravo);
		if (stisknute.has('a')) krok = sub(krok, vpravo);
		if (stisknute.has('e')) krok[1] += 1;
		if (stisknute.has('q')) krok[1] -= 1;
		if (delka(krok) < 1e-6) return false;
		krok = nasob(jednotkovy(krok), rychlost * dt);
		kam = add(kam, krok); cil = add(cil, krok);
		posledniVstup = okno.performance.now();
		return true;
	}

	// --- promítání, popisky, zásah ---
	function spocitejMatice() {
		mv = pohledovaMatice(kam, cil, nahoru);
		const d = vzdalenost(), R = rozlozeni.R;
		proj = perspektivniMatice(ZORNY_UHEL, sirka / Math.max(1, vyska), Math.max(0.5, (d - R * 1.5) * 0.5), d + R * 4);
		mvp = nasobMatice(proj, mv);
	}
	function promitniBod(x: number, y: number, z: number) {
		const m = mvp, w = m[3] * x + m[7] * y + m[11] * z + m[15];
		if (w <= 0.5) return null;
		return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * sirka, (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * vyska, w];
	}
	function promitniVse() {
		if (!ekrX || ekrX.length !== pocet) { ekrX = new Float32Array(pocet); ekrY = new Float32Array(pocet); ekrD = new Float32Array(pocet); ekrR = new Float32Array(pocet); }
		const p = rozlozeni.poz;
		for (let i = 0; i < pocet; i++) {
			const q = promitniBod(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
			if (!q) { ekrD[i] = -1; continue; }
			ekrX[i] = q[0]; ekrY[i] = q[1]; ekrD[i] = q[2];
			ekrR[i] = rozlozeni.polomerSveta[i] * meritkoCss / q[2];
		}
	}
	function promitni(i: number) {
        if (i >= pocet) { pripravTagy(); spocitejMatice(); const bod = bodyTagu[i - pocet]; if (!bod) return null; const p = promitniBod(bod.x, bod.y, bod.z); return p ? { x: p[0], y: p[1], d: p[2], r: bod.r } : null; }
        spocitejMatice(); promitniVse(); return ekrD[i] > 0 ? { x: ekrX[i], y: ekrY[i], d: ekrD[i], r: ekrR[i] } : null; }
	function jasMlhy(d: number) { const [m0, m1] = mlha(); return 1 - 0.65 * sevri((d - m0) / (m1 - m0), 0, 1); }
	function mlha() { const d = vzdalenost(), R = rozlozeni.R; return [Math.max(1, d - R * 0.4), d + R * 1.1]; }
	// přiblížení proti úvodnímu záběru (obdoba pohled.k / kFit ve 2D): rozpočet popisků s ním roste, do PREHLED_DO platí přehledová pravidla
	function priblizeni() { return Math.max(1, dZakladni / Math.max(1e-6, vzdalenost())); }
	function rozpocetPopisku() { return Math.min(j.MAX_POPISKU, Math.round(j.rozpocetPopiskuZaklad(sirka, vyska) * Math.pow(priblizeni(), j.RUST_POPISKU_SE_ZOOMEM))); }
	// Sémantický zoom 2D převedený na 3D: px na světovou jednotku u uzlu = meritkoCss / vzdálenost; prechod složky podle rozestupu jejích
	// dětí na obrazovce, alfa uzlu = součin prechodů předků. Řídí kandidáty popisků (jako alfa v projdiPodstrom) a alfu oparu (1 − prechod).
	function spocitejAlfy() {
		const PRAH = j.PRAH_ROZESTUPU, rozestup = j.rozestup;
		alfaPopisku[0] = 1;
		prechod[0] = j.historie ? 1 : ekrD[0] > 0 ? hladce((rozestup[0] * meritkoCss / ekrD[0] - PRAH * 0.55) / (PRAH * 0.9)) : 1;
		for (let i = 1; i < pocet; i++) {
			const p = rodic[i];
			alfaPopisku[i] = stav[i] <= 0 ? 0 : alfaPopisku[p] * prechod[p];
			if (typ[i] === 0) prechod[i] = j.historie ? 1 : ekrD[i] > 0 ? hladce((rozestup[i] * meritkoCss / ekrD[i] - PRAH * 0.55) / (PRAH * 0.9)) : 1;
		}
		const uzly = geometrie.opar.uzel;
		for (let v = 0; v < uzly.length; v++) { const i = uzly[v]; oparAlfa[v] = (j.historie ? 0 : stav[i]) * alfaPopisku[i] * (druh[i] === 2 ? 0.35 : 1 - prechod[i]); }
	}
	function kresliPopisky() {
		const c = pctx;
		c.setTransform(dpr, 0, 0, dpr, 0, 0);
		c.clearRect(0, 0, sirka, vyska);
		c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(4,6,16,0.85)';
		const bunka = 64, obsazene = new Map<number, number[][]>();
		const volno = (x0: number, y0: number, x1: number, y1: number) => {
			if (x0 < 0 || y0 < 0 || x1 > sirka || y1 > vyska) return false;
			const bx0 = Math.floor(x0 / bunka), bx1 = Math.floor(x1 / bunka), by0 = Math.floor(y0 / bunka), by1 = Math.floor(y1 / bunka);
			for (let gx = bx0; gx <= bx1; gx++) for (let gy = by0; gy <= by1; gy++) {
				const seznam = obsazene.get(gx * 100003 + gy);
				if (seznam) for (const o of seznam) if (x0 < o[2] && x1 > o[0] && y0 < o[3] && y1 > o[1]) return false;
			}
			const obdelnik = [x0, y0, x1, y1];
			for (let gx = bx0; gx <= bx1; gx++) for (let gy = by0; gy <= by1; gy++) { const k = gx * 100003 + gy; if (!obsazene.has(k)) obsazene.set(k, []); obsazene.get(k)!.push(obdelnik); }
			return true;
		};
		const vybrany = j.vybrany;
		zasahyPopisku = new Map<number, Obdelnik>(); zasahyPopiskuVyberu = new Map<number, Obdelnik>();
		// otevřená Note map: vault je ztlumený jako pod závojem 2D a jeho popisky se nekreslí; popisky kreslí Note map
		if (nm) return;
		// popisky výběru první (vybraný, rodič, děti), kotoučky zvýrazněných bodů jsou obsazené
		if (vybrany >= 0) {
			const strop = sirka < 500 ? POPISKU_VYBERU.telefon : POPISKU_VYBERU.desktop;
			for (const i of uzlyPopiskuVyberu) if (ekrD[i] > 0) volno(ekrX[i] - ekrR[i] - 2, ekrY[i] - ekrR[i] - 2, ekrX[i] + ekrR[i] + 2, ekrY[i] + ekrR[i] + 2);
			let nakresleno = 0;
			for (const i of uzlyPopiskuVyberu) {
				if (nakresleno >= strop) break;
				if (ekrD[i] <= 0) continue;
				const misto = umisti(c, i, volno);
				if (!misto) continue;
				c.globalAlpha = 1;
				vypis(c, i, misto, 0.7);
				zasahyPopiskuVyberu.set(i, { x0: misto.x, y0: misto.y - misto.velikost * 0.6, x1: misto.x + misto.w, y1: misto.y + misto.velikost * 0.6 });
				nakresleno++;
			}
		}
		// kandidáti jako ve 2D přehledu: složky od alfy POPISEK_OD (rozkreslené předky), listy jen u složky s rozestupem dětí nad 34 px
		// (u kořene až v detailu); přednost složky před listy, hlavní větve první, pak těžší a mělčí
		const POPISEK_OD = j.POPISEK_OD, POPISEK_PLNY = POPISEK_OD + 0.1, prehled = priblizeni() < j.PREHLED_DO, rozestup = j.rozestup;
		const kandidati: number[] = [];
		for (let i = 1; i < pocet; i++) {
			if (ekrD[i] <= 0 || alfaPopisku[i] < POPISEK_OD) continue;
			if (stav[i] < 0.5 && (vybrany < 0 || stav[i] < 0.11)) continue;
			if (ekrX[i] < -20 || ekrY[i] < -20 || ekrX[i] > sirka + 20 || ekrY[i] > vyska + 20) continue;
			if (typ[i] !== 0) {
				const r = rodic[i];
				if (ekrD[r] <= 0 || rozestup[r] * meritkoCss / ekrD[r] <= 34 || (r === 0 && prehled)) continue;
			}
			kandidati.push(i);
		}
		kandidati.sort((p: number, q: number) => (typ[p] - typ[q])
			|| ((hloubka[p] === 1) !== (hloubka[q] === 1) ? hloubka[p] - hloubka[q] : 0)
			|| (vaha[q] - vaha[p]) || (hloubka[p] - hloubka[q]) || (p - q));
		const rozpocet = rozpocetPopisku(), pouzitaJmena = new Set();
		// body hlavních větví a středu jsou v mřížce obsazené: popisek jedné hlavní větve nesmí zakrýt bod druhé
		for (let i = 0; i < pocet; i++) if (hloubka[i] <= 1 && typ[i] === 0 && ekrD[i] > 0) volno(ekrX[i] - ekrR[i] - 2, ekrY[i] - ekrR[i] - 2, ekrX[i] + ekrR[i] + 2, ekrY[i] + ekrR[i] + 2);
		let nakresleno = 0;
		for (const i of kandidati) {
			if (nakresleno >= rozpocet) break;
			if (zasahyPopiskuVyberu.has(i)) continue;
			const slozka = typ[i] === 0, hlavni = hloubka[i] === 1;
			if (prehled && !hlavni) {
				// v přehledu se opakující název  ukáže na podstrom hlavní větve jen jednou
				const klicJmena = j.vetev[i] + '|' + jmeno[i];
				if (pouzitaJmena.has(klicJmena)) continue;
				pouzitaJmena.add(klicJmena);
			}
			const misto = hlavni ? umistiPopisekVetve(c, i, volno) : umisti(c, i, volno);
			if (!misto) continue;
			const tlum = vybrany >= 0 ? (stav[i] >= 0.5 ? 0.9 : 0.25) : 1;
			c.globalAlpha = (0.7 + 0.3 * hladce((alfaPopisku[i] - POPISEK_OD) / (POPISEK_PLNY - POPISEK_OD))) * (slozka ? 0.95 : 0.85) * (0.9 + 0.1 * jasMlhy(ekrD[i])) * tlum;
			vypis(c, i, misto, slozka ? 0.55 : 0.7);
			zasahyPopisku.set(i, { x0: misto.x, y0: misto.y - misto.velikost * 0.6, x1: misto.x + misto.w, y1: misto.y + misto.velikost * 0.6 });
			nakresleno++;
		}
		c.globalAlpha = 1;
	}
	function umisti(c: CanvasRenderingContext2D, i: number, volno: Volno) {
		const velikost = j.velikostPopisku(i), pismo = j.pismoPopisku(i, velikost), w = j.sirkaTextu(c, jmeno[i], pismo), h = velikost * 0.65, y = ekrY[i] + 1;
		let x = ekrX[i] + ekrR[i] + 5;
		if (!volno(x - 3, y - h, x + w + 3, y + h)) { x = ekrX[i] - ekrR[i] - 5 - w; if (!volno(x - 3, y - h, x + w + 3, y + h)) return null; }
		return { x, y, velikost, pismo, w };
	}
	// popisek hlavní větve jako ve 2D: kotva na prodloužení větve za uzlem (směr k promítnutému těžišti podstromu, jinak od středu),
	// text přiléhá po směru větve, při kolizi se kotva posouvá dál ven, nikdy napříč; nebo zmenšený, nebo vůbec
	function umistiPopisekVetve(c: CanvasRenderingContext2D, i: number, volno: Volno) {
		const koren = promitniBod(rozlozeni.poz[0], rozlozeni.poz[1], rozlozeni.poz[2]), tez = promitniBod(rozlozeni.tez[i * 3], rozlozeni.tez[i * 3 + 1], rozlozeni.tez[i * 3 + 2]);
		const vx = ekrX[i], vy = ekrY[i], vr = ekrR[i];
		let ux = tez ? tez[0] - vx : 0, uy = tez ? tez[1] - vy : 0;
		if (Math.hypot(ux, uy) < vr + 4) { ux = koren ? vx - koren[0] : 1; uy = koren ? vy - koren[1] : 0; }
		const d = Math.hypot(ux, uy) || 1; ux /= d; uy /= d;
		const vodorovne = ux > 0.3 ? [0, 0.5, 1] : ux < -0.3 ? [1, 0.5, 0] : [0.5, 0, 1];
		const svisle = uy > 0.3 ? [-1, 0, 1] : uy < -0.3 ? [1, 0, -1] : [0, 1, -1];
		for (const [odstupOd, odstupDo] of [[0, ODSTUP_POPISKU_VETVE], [ODSTUP_POPISKU_VETVE, ODSTUP_POPISKU_NOUZE]]) for (let velikost = j.velikostPopisku(i); velikost >= 11; velikost -= 1.5) {
			const pismo = j.pismoPopisku(i, velikost), w = j.sirkaTextu(c, jmeno[i], pismo), h = velikost * 0.65;
			for (let odstup = 4 + velikost * odstupOd; odstup <= velikost * odstupDo; odstup += 4) {
				const pX = vx + ux * (vr + odstup), pY = vy + uy * (vr + odstup);
				for (const sv of svisle) for (const vo of vodorovne) {
					const x = pX - w * vo, y = pY - sv * h;
					if ((x + w / 2 - vx) * ux + (y - vy) * uy < 0) continue;
					if (volno(x - 3, y - h, x + w + 3, y + h)) return { x, y, velikost, pismo, w };
				}
			}
		}
		return null;
	}
	function vypis(c: CanvasRenderingContext2D, i: number, misto: MistoPopisku, zesvetleni: number) {
		c.font = misto.pismo;
		c.strokeText(jmeno[i], misto.x, misto.y);
		c.fillStyle = j.rgbNaCss(j.barvaRgb[i].map((ch: number) => Math.round(ch + (255 - ch) * zesvetleni)), 1);
		c.fillText(jmeno[i], misto.x, misto.y);
	}
	// zásah: popisek výběru, pak nejbližší promítnutý bod v toleranci (přednost větší a bližší), pak běžný popisek
	function zasah(x: number, y: number) {
		if (!rozlozeni || !stav) return -1;
		spocitejMatice(); promitniVse();
        for (const bod of zasahyTagu) if (Math.hypot(x - bod.x, y - bod.y) <= Math.max(14, bod.r + 6)) return bod.index;
		for (const [id, o] of zasahyPopiskuVyberu) if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1) return id;
		let nej = -1, nejD = Infinity;
		for (let i = 0; i < pocet; i++) {
			if (ekrD[i] <= 0 || stav[i] <= 0) continue;
			const d = Math.hypot(ekrX[i] - x, ekrY[i] - y), r = Math.min(ekrR[i], 40);
			if (d > Math.max(r + 6, 14)) continue;
			const cena = d - r * 0.3 + ekrD[i] * 1e-6;
			if (cena < nejD) { nejD = cena; nej = i; }
		}
		if (nej >= 0) return nej;
		for (const [id, o] of zasahyPopisku) if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1) return id;
		return -1;
	}

	// --- kreslení ---
	// pořadí nehraje roli (aditivní míchání je komutativní): opar, kmeny (jádro + záře), stopky a tenké čáry, závislosti, paprsky výběru, body, impulzy.
	// LOD 1 kreslí záři jen silným větvím, LOD 2 navíc tenké větve jako čáry a bez oparu.
	function kresliGl(cas: number, jenCary = false) {
		gl.viewport(0, 0, platnoGl.width, platnoGl.height);
		gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
		gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
		const [m0, m1] = mlha(), dk = vzdalenost(), blizko = [dk * BLIZKO_CAR[0], dk * BLIZKO_CAR[1]];
		if (!jenCary && lod < MAX_LOD && geometrie.opar.vrcholu) {
			gl.useProgram(progOpar.program);
			gl.uniformMatrix4fv(progOpar.u.uMv, false, mv); gl.uniformMatrix4fv(progOpar.u.uProj, false, proj); gl.uniform1f(progOpar.u.uMeritko, meritkoCss); gl.uniform2f(progOpar.u.uMlha, m0, m1);
			nahraj('oparAlfa', oparAlfa, true);
			pripojAtribut(progOpar, 'aPoz', 'oparPoz', 3); pripojAtribut(progOpar, 'aRoh', 'oparRoh', 2); pripojAtribut(progOpar, 'aVel', 'oparVel', 1); pripojAtribut(progOpar, 'aBarva', 'oparBarva', 3); pripojAtribut(progOpar, 'aSila', 'oparSila', 1); pripojAtribut(progOpar, 'aAlfa', 'oparAlfa', 1);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, geometrie.opar.vrcholu);
		}
		if (geometrie.pas.vrcholu) {
			gl.useProgram(progPasy.program);
			gl.uniformMatrix4fv(progPasy.u.uMv, false, mv); gl.uniformMatrix4fv(progPasy.u.uProj, false, proj); gl.uniform1f(progPasy.u.uMeritko, meritkoCss);
			gl.uniform2f(progPasy.u.uMlha, m0, m1); gl.uniform2f(progPasy.u.uBlizko, blizko[0], blizko[1]);
			pripojAtribut(progPasy, 'aPoz', 'pasPoz', 3); pripojAtribut(progPasy, 'aTecna', 'pasTecna', 3); pripojAtribut(progPasy, 'aStrana', 'pasStrana', 1); pripojAtribut(progPasy, 'aSirka', 'pasSirka', 1); pripojAtribut(progPasy, 'aBarva', 'pasBarva', 3); pripojAtribut(progPasy, 'aStav', 'pasStav', 1);
			const pruchod = (p: { nasobek: number; minPx: number; maxPx: number; alfa: number }, vrcholu: number) => { gl.uniform1f(progPasy.u.uNasobek, p.nasobek); gl.uniform1f(progPasy.u.uMinPx, p.minPx); gl.uniform1f(progPasy.u.uMaxPx, p.maxPx); gl.uniform1f(progPasy.u.uAlfa, p.alfa); gl.uniform1f(progPasy.u.uMekky, p === PAS_ZARE ? 1 : 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, vrcholu); };
			pruchod(PAS_JADRO, lod >= MAX_LOD ? geometrie.pas.silnychVrcholu : geometrie.pas.vrcholu);
			pruchod(PAS_ZARE, lod >= 1 ? geometrie.pas.silnychVrcholu : geometrie.pas.vrcholu);
		}
		gl.useProgram(progCary.program);
		gl.uniformMatrix4fv(progCary.u.uMvp, false, mvp); gl.uniformMatrix4fv(progCary.u.uMv, false, mv); gl.uniform2f(progCary.u.uMlha, m0, m1); gl.uniform2f(progCary.u.uBlizko, blizko[0], blizko[1]);
		const cary = (poz: string, barva: string, sila: string, st: string, vrcholu: number) => { if (!vrcholu) return; pripojAtribut(progCary, 'aPoz', poz, 3); pripojAtribut(progCary, 'aBarva', barva, 3); pripojAtribut(progCary, 'aSila', sila, 1); pripojAtribut(progCary, 'aStav', st, 1); gl.drawArrays(gl.LINES, 0, vrcholu); };
		cary('stopPoz', 'stopBarva', 'stopSila', 'stopStav', geometrie.stopky.vrcholu);
		if (lod >= MAX_LOD) cary('tenkePoz', 'tenkeBarva', 'tenkeSila', 'tenkeStav', geometrie.tenke.vrcholu);
		cary('zavPoz', 'zavBarva', 'zavSila', 'zavStav', pocetZavislostiVrcholu);
		cary('zvPoz', 'zvBarva', 'zvSila', 'zvStav', pocetZvyraznenychVrcholu);
		if (jenCary) return;
		gl.useProgram(progBody.program);
		gl.uniformMatrix4fv(progBody.u.uMvp, false, mvp); gl.uniformMatrix4fv(progBody.u.uMv, false, mv);
		gl.uniform1f(progBody.u.uMeritko, meritkoCss * dpr); gl.uniform2f(progBody.u.uMlha, m0, m1); gl.uniform1f(progBody.u.uMaxBod, maxBod); gl.uniform1f(progBody.u.uPevnePx, 0);
		pripojAtribut(progBody, 'aPoz', 'poz', 3); pripojAtribut(progBody, 'aBarva', 'barva', 3); pripojAtribut(progBody, 'aVel', 'vel', 1); pripojAtribut(progBody, 'aStav', 'stav', 1); pripojAtribut(progBody, 'aDruh', 'druh', 1);
		gl.drawArrays(gl.POINTS, 0, pocet);
		if (pocetBoduVyberu) {
			pripojAtribut(progBody, 'aPoz', 'vybPoz', 3); pripojAtribut(progBody, 'aBarva', 'vybBarva', 3); pripojAtribut(progBody, 'aVel', 'vybVel', 1); pripojAtribut(progBody, 'aStav', 'vybStav', 1); pripojAtribut(progBody, 'aDruh', 'vybDruh', 1);
			gl.drawArrays(gl.POINTS, 0, pocetBoduVyberu);
		}
		if (impulzy.length) kresliImpulzy(cas);
		if (nm) kresliPoznamkuGl();
	}
	// impulzy po čarách vazeb ve směru vazby (ven od vybraného, dovnitř k němu), velikost pevně 6 px
	function kresliImpulzy(cas: number) {
		let n = 0;
		for (const im of impulzy) n += im.pocet;
		const poz = new Float32Array(n * 3), barva = new Float32Array(n * 3), st = new Float32Array(n).fill(nm ? 0.9 * NOTE_MAP_3D.tlumeniVaultu : 0.9), vel = new Float32Array(n).fill(1), dr = new Float32Array(n);
		let q = 0;
		for (const im of impulzy) {
			const a = poziceUzlu(im.odStredu ? im.a : im.b), b = poziceUzlu(im.odStredu ? im.b : im.a);
			for (let k = 0; k < im.pocet; k++) {
				let t = ((cas / 2600) + im.faze + k / im.pocet) % 1;
				if (t < 0) t += 1;
				poz[q * 3] = a[0] + (b[0] - a[0]) * t; poz[q * 3 + 1] = a[1] + (b[1] - a[1]) * t; poz[q * 3 + 2] = a[2] + (b[2] - a[2]) * t;
				barva[q * 3] = im.rgb[0] / 255; barva[q * 3 + 1] = im.rgb[1] / 255; barva[q * 3 + 2] = im.rgb[2] / 255;
				q++;
			}
		}
		nahraj('impPoz', poz, true); nahraj('impBarva', barva, true); nahraj('impVel', vel, true); nahraj('impStav', st, true); nahraj('impDruh', dr, true);
		gl.uniform1f(progBody.u.uPevnePx, 2.2 * dpr);
		pripojAtribut(progBody, 'aPoz', 'impPoz', 3); pripojAtribut(progBody, 'aBarva', 'impBarva', 3); pripojAtribut(progBody, 'aVel', 'impVel', 1); pripojAtribut(progBody, 'aStav', 'impStav', 1); pripojAtribut(progBody, 'aDruh', 'impDruh', 1);
		gl.drawArrays(gl.POINTS, 0, n);
		gl.uniform1f(progBody.u.uPevnePx, 0);
	}
	function pozadujSnimek() {
		if (zniceno || !aktivni || !rozlozeni || j.jePozastaveno() || smyckaBezi) return;
		smyckaBezi = true;
		casPozadavku = okno.performance.now();
		idSnimku = okno.requestAnimationFrame(snimek);
	}
	// LOD z intervalu rAF: vzorek je snímek navazující na předchozí - pohyb, který si ho vyžádal, začal do LOD_MEZERA_MS po konci JS předchozího
	// snímku (řetěz animace žádá hned, gesto podle první sloučené události pointermove, kolečko podle události; prohlížeč s vstupem zarovnaným na
	// snímek doručí událost až s dalším snímkem, proto se bere začátek pohybu, ne doručení). Delší mezera = nečinnost mezi pohyby: snímek se
	// přeskočí, vzorky zůstanou. Od intervalu se odečte čekání na vstup, aby pomalý pohyb ruky s rychlými snímky stupeň nezvedl; dlouhý
	// snímek vzorky nikdy nemaže. Medián z LOD_VZORKU nad prahem stupeň zvýší, nic ho nesnižuje.
	function sledujLod(cas: number) {
		if (lodRucni || lod >= MAX_LOD || !(posledniCas > 0) || !(konecSnimku > 0)) return;
		const mezera = Math.max(0, Math.min(casPozadavku, vstupOd) - konecSnimku);
		if (mezera > LOD_MEZERA_MS) return;
		intervalyRaf.push(Math.max(0, cas - posledniCas - mezera));
		if (intervalyRaf.length < LOD_VZORKU) return;
		const serazene = intervalyRaf.slice().sort((p: number, q: number) => p - q);
		if (serazene[serazene.length >> 1] > LOD_PRAH_MS) lod++;
		intervalyRaf.length = 0;
	}
	// začátek vstupu, který si žádá snímek: u gesta první sloučená událost (getCoalescedEvents), jinak čas události
	function zaznamenejVstup(e: Event & { getCoalescedEvents?: () => PointerEvent[] }) {
		const sloucene = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
		const od = sloucene && sloucene.length ? sloucene[0].timeStamp : e.timeStamp;
		if (Number.isFinite(od) && od < vstupOd) vstupOd = od;
	}
	// smyčka běží jen při pohybu: přelet, let klávesami, kroužení, impulzy výběru; gesta si snímek vyžádají samy
	function snimek(cas: number) {
		idSnimku = 0;
		smyckaBezi = false;
		if (zniceno || !aktivni || j.jePozastaveno()) return;
		const zacatek = okno.performance.now();
		const dt = posledniCas ? Math.min(0.1, (cas - posledniCas) / 1000) : 0.016;
		let dalsi = j.krokHistorie?.(cas) ?? false;
		if (let_) { krokPreletu(cas); dalsi = true; }
		else if (letNm) { krokLetuNm(cas); dalsi = true; }
		else if (krokLetuKlavesami(dt)) dalsi = true;
		else if (krokKrouzeni(cas, dt)) dalsi = true;
		if (j.historie) { spinave = true; }
		sledujLod(cas);
		posledniCas = cas; vstupOd = Infinity;
		if (ztracen || !gl) { konecSnimku = okno.performance.now(); if (dalsi) pozadujSnimek(); return; }
		const klicVyberu = j.vybrany + '|' + j.hustotaVazeb;
		if (spinave || klicVyberu !== posledniKlicVyberu) { posledniKlicVyberu = klicVyberu; prebuduj(); }
		spocitejMatice();
		promitniVse();
  if (j.zavislostiZapnute) {
   const podpis = podpisKamery();
   if (podpis !== podpisKameryVazeb) { podpisKameryVazeb = podpis; posledniPohybVazeb = cas; cekaVyberVazeb = true; }
   if (cekaVyberVazeb && cas - posledniPohybVazeb >= KLID_KAMERY_MS && !kotvaKrouzeni && !let_) prebudujZavislosti();
   if (cekaVyberVazeb) dalsi = true;
  }
		spocitejAlfy();
		kresliGl(cas);
		kresliPopisky();
		if (nm) kresliPopiskyPoznamky();
  if (j.historie) {
   pctx.save(); pctx.globalCompositeOperation = 'lighter';
   for (let i = 0; i < pocet; i++) if (stav[i] > 0) {
    const nabeh = j.alfaHistorie?.(i) ?? 1;
    if (nabeh < 1) { const p = promitni(i); if (p) j.kresliZari?.(pctx, p.x, p.y, Math.max(6, ekrR[i] * 4), j.barvaRgb[i], j.cesta[i], true, Math.sin(nabeh * Math.PI)); }
   }
   pctx.restore();
  }
        if (kresliVrstvaTagu(cas)) dalsi = true;
		j.zmerSnimek?.(zacatek);
		if (impulzy.length) dalsi = true;
		snimku++;
		posledniSnimekMs = okno.performance.now() - zacatek;
		casySnimku.push(posledniSnimekMs);
		if (casySnimku.length > 240) casySnimku.shift();
		if (zpomaleniMs > 0) { const konec = okno.performance.now() + zpomaleniMs; while (okno.performance.now() < konec) { /* ladicí zpomalení snímku (kontrola LOD) */ } }
		konecSnimku = okno.performance.now();
		if (dalsi) pozadujSnimek();
	}

	// --- ovládání ---
	const ukazatele = new Map<number, { x: number; y: number }>();
	let gesto: ({ typ: string; pohyb: boolean; tap: boolean } & Record<'x' | 'y' | 'startX' | 'startY' | 'd' | 'mx' | 'my', number>) | null = null;
	function napojOvladani() {
		platnoP.tabIndex = 0;
		naslouchej(platnoP, 'pointerdown', (e) => {
			if (!aktivni || j.jePozastaveno() || j.uOkrajeObrazovky(e)) return;
			platnoP.setPointerCapture(e.pointerId);
			platnoP.focus({ preventScroll: true });
			ukazatele.set(e.pointerId, { x: e.clientX, y: e.clientY });
			j.zavriVysledky();
			vstup();
			if (ukazatele.size === 1) {
				gesto = { typ: (e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey) ? 'posun' : 'rotace', x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, pohyb: false, tap: e.button === 0 && !e.ctrlKey && !e.metaKey } as NonNullable<typeof gesto>;
			} else if (ukazatele.size === 2) {
				const [a, b] = [...ukazatele.values()];
				gesto = { typ: 'dvaPrsty', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, pohyb: true, tap: false } as NonNullable<typeof gesto>;
			} else gesto = null;
			platnoP.classList.add('tahnu');
			e.preventDefault();
		});
		naslouchej(platnoP, 'pointermove', (e) => {
			if (!ukazatele.has(e.pointerId)) return;
			ukazatele.set(e.pointerId, { x: e.clientX, y: e.clientY });
			if (!gesto) return;
			zaznamenejVstup(e);
			if (gesto.typ === 'dvaPrsty') {
                if (gesto.pohyb) j.rucniHistorie?.();
				if (ukazatele.size !== 2) return;
				const [a, b] = [...ukazatele.values()];
				const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
				if (gesto.d > 0 && d > 0) zoom(gesto.d / d);
				posun(mx - gesto.mx, my - gesto.my, RYCHLOST_POSUNU.dotyk);
				gesto.d = d; gesto.mx = mx; gesto.my = my;
			} else {
				if (ukazatele.size !== 1) return;
				const dx = e.clientX - gesto.x, dy = e.clientY - gesto.y;
				if (Math.hypot(e.clientX - gesto.startX, e.clientY - gesto.startY) > PRAH_TAPU) gesto.pohyb = true;
                if (gesto.pohyb) j.rucniHistorie?.();
				if (gesto.typ === 'rotace') otoc(dx, dy); else posun(dx, dy, e.pointerType === 'mouse' ? RYCHLOST_POSUNU.mys : RYCHLOST_POSUNU.dotyk);
				gesto.x = e.clientX; gesto.y = e.clientY;
			}
			vstup();
			pozadujSnimek();
		});
		const konec = (e: PointerEvent) => {
			if (!ukazatele.has(e.pointerId)) return;
			ukazatele.delete(e.pointerId);
			vstup();   // dřív než ťuknutí: to spouští přelet, který by vstup zrušil
			if (ukazatele.size === 0) {
				platnoP.classList.remove('tahnu');
				if (gesto && gesto.tap && !gesto.pohyb && e.type === 'pointerup') tapni(e.clientX, e.clientY);
				gesto = null;
			} else if (ukazatele.size === 1) {
				const [z] = [...ukazatele.values()];
				gesto = { typ: 'rotace', x: z.x, y: z.y, startX: z.x, startY: z.y, pohyb: true, tap: false } as NonNullable<typeof gesto>;
			} else if (ukazatele.size === 2) {
				// ze tří prstů zpět na dva: pinch/pan zbývajících dvou pokračuje od jejich současné polohy (bez skoku a bez ťuknutí)
				const [a, b] = [...ukazatele.values()];
				gesto = { typ: 'dvaPrsty', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, pohyb: true, tap: false } as NonNullable<typeof gesto>;
			}
		};
		naslouchej(platnoP, 'pointerup', konec);
		naslouchej(platnoP, 'pointercancel', konec);
		naslouchej(platnoP, 'contextmenu', (e) => e.preventDefault());
		naslouchej(platnoP, 'dblclick', (e) => e.preventDefault());
		naslouchej(platnoP, 'wheel', (e) => {
			e.preventDefault();
			// exponenciála: pro malé kroky jako dřívější 1 + x, ale kladná i pro velké záporné deltaY (rychlé točení kolečkem)
			// exponent sevřený, ať Math.exp nepodteče na 0 ani nepřeteče ; meze vzdálenosti hlídá zoom()
			const faktor = Math.exp(sevri(e.deltaY * (e.deltaMode === 2 ? 0.025 : e.deltaMode === 1 ? 0.01 : 0.00025) * RYCHLOST_ZOOMU, -20, 20));
			j.rucniHistorie?.();
			zoom(faktor);
			zaznamenejVstup(e);
			vstup();
			pozadujSnimek();
		}, { passive: false });
		naslouchej(platnoP, 'keydown', (e) => {
			if (!aktivni || j.jePozastaveno() || platnoP.ownerDocument.activeElement !== platnoP) return;
			const k = e.key.toLowerCase();
			if (e.ctrlKey || e.metaKey || e.altKey || !['w', 'a', 's', 'd', 'q', 'e', 'f', 'r', 'escape'].includes(k)) return;
			if (nm && (k === 'escape' || k === 'f' || k === 'r')) return;   // Esc s Note map: návrat do vaultu v mapa.ts; F a R by z ní vyletěly
			e.stopPropagation();
			shift = e.shiftKey;
			if ('wasdqe'.includes(k) && k.length === 1) { j.rucniHistorie?.(); stisknute.add(k); vstup(); pozadujSnimek(); e.preventDefault(); }
			else if (k === 'f') { if ((j.vybranyTag ?? -1) >= 0 || j.vybrany >= 0) j.rucniHistorie?.(); if ((j.vybranyTag ?? -1) >= 0) letNa(pocet + j.vybranyTag!); else if (j.vybrany >= 0) letNa(j.vybrany); e.preventDefault(); }
			else if (k === 'r') { j.rucniHistorie?.(); vstup(); celek(); e.preventDefault(); }
			else if (k === 'escape') { j.vyber(-1); e.preventDefault(); }
		});
		naslouchej(platnoP, 'keyup', (e) => { const k = e.key.toLowerCase(); if (stisknute.has(k)) e.stopPropagation(); shift = e.shiftKey; stisknute.delete(k); j.aktualizujCelek?.(); });
		naslouchej(platnoP, 'blur', () => { stisknute.clear(); j.aktualizujCelek?.(); });

	}
	function tapni(x: number, y: number) {
		const r = platnoP.getBoundingClientRect();
		if (nm) { j.vyberUzelPoznamky?.(nm.vysledek ? zasahNoteMap(nm.vysledek, x - r.left, y - r.top) : -1); pozadujSnimek(); return; }
		const i = zasah(x - r.left, y - r.top);
		// výběr až po startu přeletu: popisek Celek/Detail se během přeletu nemění, aktualizuje ho jeho konec 
		if (i >= 0) { j.rucniHistorie?.(); preletKUzlu(i); j.vyber(i); } else j.vyber(-1);
		pozadujSnimek();
	}

	// --- Note map ve 3D (C1) ---
	// Vlastní sada pásů a bodů v téže továrně: geometrie v jednotkách rozložení Note map (rozlozeni.ts, y nahoru) kolem posuvného
	// počátku, svět = bod poznámky + s × lokální. Kreslí se programy vaultu s vlastní maticí kamery přepočtenou k počátku, popisky
	// na plátně 2D s pravidly 2D (kresliPopiskyNoteMap) a rozpočtem podle přiblížení. Zavření uvolní všechny buffery Note map.
	function nahrajNm(klic: string, data: Float32Array, dynamicky = false) {
		if (!bufNm[klic]) bufNm[klic] = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, bufNm[klic]); gl.bufferData(gl.ARRAY_BUFFER, data, dynamicky ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
	}
	function pripojAtributNm(prog: Program3d, jmenoAtributu: string, klic: string, slozek: number) {
		const idx = prog.atributy.indexOf(jmenoAtributu);
		gl.bindBuffer(gl.ARRAY_BUFFER, bufNm[klic]); gl.enableVertexAttribArray(idx); gl.vertexAttribPointer(idx, slozek, gl.FLOAT, false, 0, 0);
	}
	// úklid při zavření, zničení a ztrátě kontextu (po ztrátě jsou objekty pryč samy, jen se zapomenou)
	function uvolniBufferyNm() {
		if (gl && !ztracen) for (const k of KLICE_NOTE_MAP) if (bufNm[k]) gl.deleteBuffer(bufNm[k]);
		for (const k of KLICE_NOTE_MAP) bufNm[k] = null;
	}
	// hloubka z uzlů podél větví jako rozlozZ2d (náklon rodiče se dědí, vlastní z hashe uzlu Note map), střed v z = 0,
	// rozsah z = NOTE_MAP_3D.hloubkaPodil delší strany rozložení
	function hloubkaNoteMap(strom: StromPoznamky, roz: RozlozeniNoteMap) {
		const n = strom.uzly.length, naklon = new Float64Array(n), z = new Float64Array(n);
		const rozptyl = (h: number) => ROZPTYL_NAKLONU[Math.min(h, ROZPTYL_NAKLONU.length - 1)];
		for (let u = 0; u < n; u++) {
			const r = roz.rodicVetve[u];
			if (r < 0 || r >= u) continue;
			const L = Math.hypot(roz.x[u] - roz.x[r], roz.y[u] - roz.y[r]);
			naklon[u] = sevri(naklon[r] * DEDENI_NAKLONU + odchylkaNoteMap(strom.cesta + '#' + u, 'naklon3d') * rozptyl(roz.hloubka[u]), -1, 1);
			z[u] = z[r] + L * naklon[u] * SKLON;
		}
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = 0, z1 = 0;
		for (let u = 0; u < n; u++) { x0 = Math.min(x0, roz.x[u]); x1 = Math.max(x1, roz.x[u]); y0 = Math.min(y0, roz.y[u]); y1 = Math.max(y1, roz.y[u]); z0 = Math.min(z0, z[u]); z1 = Math.max(z1, z[u]); }
		const k = z1 > z0 ? NOTE_MAP_3D.hloubkaPodil * Math.max(x1 - x0, y1 - y0, 1e-6) / (z1 - z0) : 0;
		for (let u = 0; u < n; u++) z[u] *= k;
		return z;
	}
	// geometrie Note map: pásy dendritů (body z bodyDendritu se solí cesta#uzel jako 2D, y nahoru, z lineárně mezi uzly; šířky
	// a zúžení jako kresliDendrit, meze px dělá shader pásů), body uzlů; vše posunuté o (bod poznámky − počátek) / s
	function sestavGeometriiNm() {
		const p = nm!, { strom, roz } = p, n = strom.uzly.length, z = p.zLok, db = p.buf;
		const P = poziceUzlu(p.uzel);
		p.pocatek = poziceUzlu(p.uzel);   // posuvný počátek: bod poznámky
		const ox = (P[0] - p.pocatek[0]) / p.s, oy = (P[1] - p.pocatek[1]) / p.s, oz = (P[2] - p.pocatek[2]) / p.s;
		const barvy = p.barvy(), barvyUzlu = Array.from({ length: n }, (_, u) => j.hexNaRgb(barvaUzluNoteMap(strom, barvy, u)).map((v: number) => v / 255));
		const poz: number[] = [], tecna: number[] = [], strana: number[] = [], sirkaV: number[] = [], barva: number[] = [], uzel: number[] = [];
		for (let u = 0; u < n; u++) {
			const r = roz.rodicVetve[u];
			if (r < 0) continue;
			const kusu = bodyDendritu(db, roz.x[r], roz.y[r], roz.hloubka[r] === 0 ? null : roz.smer[r], roz.x[u], roz.y[u], roz.smer[u], strom.cesta + '#' + u);
			if (kusu < 0) continue;
			const w1 = roz.tloustka[u], w0 = Math.max(w1, Math.min(roz.tloustka[r] * 0.85, w1 * 1.8)), [cr, cg, cb] = barvyUzlu[u];
			const bod = (q: number) => [ox + db.x[q], oy - db.y[q], oz + z[r] + (z[u] - z[r]) * q / kusu];
			const pridej = (q: number, st: number) => {
				const a = bod(q), b0 = bod(Math.max(0, q - 1)), b1 = bod(Math.min(kusu, q + 1));
				poz.push(a[0], a[1], a[2]); tecna.push(b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2]);
				strana.push(st); sirkaV.push(w0 + (w1 - w0) * q / kusu); barva.push(cr, cg, cb); uzel.push(u);
			};
			if (uzel.length) pridej(0, -1);   // degenerovaný přechod od předchozího pásu
			for (let q = 0; q <= kusu; q++) { pridej(q, -1); pridej(q, 1); }
			pridej(kusu, 1);
		}
		const pozBodu = new Float32Array(n * 3), barvaBodu = new Float32Array(n * 3), vel = new Float32Array(n);
		let dosah = 1;
		for (let u = 0; u < n; u++) {
			pozBodu[u * 3] = ox + roz.x[u]; pozBodu[u * 3 + 1] = oy - roz.y[u]; pozBodu[u * 3 + 2] = oz + z[u];
			barvaBodu.set(barvyUzlu[u], u * 3); vel[u] = roz.tloustka[u] * 0.55;
			dosah = Math.max(dosah, Math.hypot(roz.x[u], roz.y[u], z[u]));
		}
		p.verze++;
		p.pasUzel = new Int32Array(uzel); p.pasVrcholu = uzel.length; p.pozBodu = pozBodu; p.dosah = dosah * 1.3; p.viditelny = new Uint8Array(0);
		nahrajNm('nmPasPoz', new Float32Array(poz)); nahrajNm('nmPasTecna', new Float32Array(tecna)); nahrajNm('nmPasStrana', new Float32Array(strana));
		nahrajNm('nmPasSirka', new Float32Array(sirkaV)); nahrajNm('nmPasBarva', new Float32Array(barva)); nahrajNm('nmPasStav', new Float32Array(uzel.length), true);
		nahrajNm('nmBodPoz', pozBodu); nahrajNm('nmBodBarva', barvaBodu); nahrajNm('nmBodVel', vel); nahrajNm('nmBodStav', new Float32Array(n), true); nahrajNm('nmBodDruh', new Float32Array(n));
	}
	// sémantický zoom jako 2D: z = 0,42 × vzdálenost záběru otevření / vzdálenost kamery
	function zNm() { return prahyZoomu().otevreni * nm!.dOtevreni / Math.max(1e-12, vzdalenost()); }
	// viditelnost uzlů při z (věty až od prahu textu) na vrcholy pásů a body; nahrává se jen při změně
	function aktualizujViditelnostNm(z: number) {
		const p = nm!, vid = viditelneUzlyNoteMap(p.strom, p.roz, z), n = vid.length;
		if (p.viditelny.length === n && vid.every((v, u) => v === p.viditelny[u])) return;
		p.viditelny = vid;
		const pasStav = new Float32Array(p.pasVrcholu), bodStav = new Float32Array(n);
		for (let v = 0; v < p.pasVrcholu; v++) { const u = p.pasUzel[v]; pasStav[v] = vid[u] ? p.alfa[u] : 0; }
		for (let u = 0; u < n; u++) bodStav[u] = vid[u] && p.roz.hloubka[u] > 0 ? 1 : 0;
		nahrajNm('nmPasStav', pasStav, true); nahrajNm('nmBodStav', bodStav, true);
	}
	// ladění pixelů (ladeni.vzorekNoteMap): běžný snímek kresliGl jednou celý a jednou s vynechanou částí Note map; rozdíl pixelů
	// je příspěvek té části v běžném snímku. Mimo vzorek null (kreslí se vše, co pustí parametry pasy/body)
	let vynechatNm: 'pasy' | 'body' | null = null;
	// pasy/body = false: bez draw callů pásů / bodů (projekce popisků p.mvp a viditelnost zůstanou); běžný snímek kreslí obojí
	function kresliPoznamkuGl(pasy = true, body = true) {
		const p = nm!, s = p.s, dL = vzdalenost() / s, kreslitPasy = pasy && vynechatNm !== 'pasy', kreslitBody = body && vynechatNm !== 'body';
		// kamera přepočtená k posuvnému počátku: oko a cíl v jednotkách Note map relativně k bodu poznámky
		const mvL = pohledovaMatice(nasob(sub(kam, p.pocatek), 1 / s), nasob(sub(cil, p.pocatek), 1 / s), nahoru);
		const projL = perspektivniMatice(ZORNY_UHEL, sirka / Math.max(1, vyska), Math.max(1e-3, dL * 0.01), dL + p.dosah * 2);
		p.mvp = nasobMatice(projL, mvL);
		aktualizujViditelnostNm(zNm());
		if (kreslitPasy) {
		gl.useProgram(progPasy.program);
		gl.uniformMatrix4fv(progPasy.u.uMv, false, mvL); gl.uniformMatrix4fv(progPasy.u.uProj, false, projL); gl.uniform1f(progPasy.u.uMeritko, meritkoCss);
		gl.uniform2f(progPasy.u.uMlha, 1e9, 2e9); gl.uniform2f(progPasy.u.uBlizko, dL * BLIZKO_CAR[0], dL * BLIZKO_CAR[1]);
		pripojAtributNm(progPasy, 'aPoz', 'nmPasPoz', 3); pripojAtributNm(progPasy, 'aTecna', 'nmPasTecna', 3); pripojAtributNm(progPasy, 'aStrana', 'nmPasStrana', 1);
		pripojAtributNm(progPasy, 'aSirka', 'nmPasSirka', 1); pripojAtributNm(progPasy, 'aBarva', 'nmPasBarva', 3); pripojAtributNm(progPasy, 'aStav', 'nmPasStav', 1);
		for (const pr of [PAS_JADRO, PAS_ZARE]) {
			gl.uniform1f(progPasy.u.uNasobek, pr.nasobek); gl.uniform1f(progPasy.u.uMinPx, pr.minPx); gl.uniform1f(progPasy.u.uMaxPx, pr.maxPx); gl.uniform1f(progPasy.u.uAlfa, pr.alfa); gl.uniform1f(progPasy.u.uMekky, pr === PAS_ZARE ? 1 : 0);
			if (p.pasVrcholu) gl.drawArrays(gl.TRIANGLE_STRIP, 0, p.pasVrcholu);
		}
		}
		if (!kreslitBody) return;
		gl.useProgram(progBody.program);
		gl.uniformMatrix4fv(progBody.u.uMvp, false, p.mvp); gl.uniformMatrix4fv(progBody.u.uMv, false, mvL);
		gl.uniform1f(progBody.u.uMeritko, meritkoCss * dpr); gl.uniform2f(progBody.u.uMlha, 1e9, 2e9); gl.uniform1f(progBody.u.uMaxBod, maxBod); gl.uniform1f(progBody.u.uPevnePx, 0);
		pripojAtributNm(progBody, 'aPoz', 'nmBodPoz', 3); pripojAtributNm(progBody, 'aBarva', 'nmBodBarva', 3); pripojAtributNm(progBody, 'aVel', 'nmBodVel', 1);
		pripojAtributNm(progBody, 'aStav', 'nmBodStav', 1); pripojAtributNm(progBody, 'aDruh', 'nmBodDruh', 1);
		gl.drawArrays(gl.POINTS, 0, p.strom.uzly.length);
	}
	// popisky Note map: promítnutí z týchž dat jako GPU (Float32Array pozic a matice k počátku), pravidla a kolize jako 2D
	function kresliPopiskyPoznamky() {
		const p = nm!, m = p.mvp, n = p.strom.uzly.length, q = p.pozBodu;
		if (!m) return;
		stredPlochyNm();   // střed volné plochy pro převod záběru při změně velikosti
		for (let u = 0; u < n; u++) {
			const x = q[u * 3], y = q[u * 3 + 1], z = q[u * 3 + 2], w = m[3] * x + m[7] * y + m[11] * z + m[15];
			if (!(w > 0)) { p.bodX[u] = p.bodY[u] = NaN; continue; }
			p.bodX[u] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * sirka;
			p.bodY[u] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * vyska;
		}
		const z = zNm(), mPx = p.s * meritkoCss / Math.max(1e-12, vzdalenost()), c = pctx;
		const r = (u: number) => Math.min(7, Math.max(2, p.roz.tloustka[u] * mPx * 0.55));
		c.save();
		if (p.vybrany >= 0 && p.viditelny[p.vybrany] && Number.isFinite(p.bodX[p.vybrany])) {
			c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.globalAlpha = 1;
			c.beginPath(); c.arc(p.bodX[p.vybrany], p.bodY[p.vybrany], r(p.vybrany) + 3.5, 0, Math.PI * 2); c.stroke();
		}
		const rozpocet = Math.min(j.MAX_POPISKU, Math.round(j.rozpocetPopiskuZaklad(sirka, vyska) * Math.pow(Math.max(1, z / prahyZoomu().otevreni), j.RUST_POPISKU_SE_ZOOMEM)));
		const { popisky, vynechano } = kresliPopiskyNoteMap(c, { strom: p.strom, roz: p.roz, bodX: p.bodX, bodY: p.bodY, m: mPx, priblizeni: z / prahyZoomu().otevreni,
			barvy: p.barvy(), sirka, vyska, plochaPopisku: p.plocha(), vybrany: p.vybrany, buf: p.buf, sirkaTextu: j.sirkaTextu }, z, p.viditelny, rozpocet);
		c.restore();
		const body: { id: number; x: number; y: number; r: number }[] = [];
		for (let u = 0; u < n; u++) if (p.viditelny[u] && p.roz.hloubka[u] > 0 && Number.isFinite(p.bodX[u])) body.push({ id: u, x: p.bodX[u], y: p.bodY[u], r: Math.max(r(u) + 3.5, 6) });
		p.vysledek = { z, popisky, body, vynechano }; p.snimek = snimku; p.tKrouzeni = casKrouzeni;
		j.zPoznamky?.(z);
	}
	// --- lety Note map: vzdálenost kamery v ln mezi konci se stropem poměru za snímek, kotva (bod poznámky nebo cíl ponoru) se po
	// plátně posouvá lineárně (q = poloha v podílu meritkoCss, a = hloubka kotvy za cílem v podílu vzdálenosti), orientace slerpem
	function bazeKamery(k: Kamera3d) {
		const f = jednotkovy(sub(k.cil, k.kam));
		let bok = kriz(f, k.nahoru);
		if (delka(bok) < 1e-9) bok = kriz(f, Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
		bok = jednotkovy(bok);
		return { f, bok, up: kriz(bok, f) };
	}
	// hloubka bodu A před okem kamery k v podílu její vzdálenosti (≤ 0: v rovině oka nebo za ní)
	function hloubkaKotvy(k: Kamera3d, A: number[]) { return skalar(sub(A, k.kam), bazeKamery(k).f) / Math.max(1e-12, delka(sub(k.kam, k.cil))); }
	function bezpecnaKotva(k: Kamera3d, A: number[]) { return hloubkaKotvy(k, A) >= NOTE_MAP_3D.minHloubkaKotvy; }
	// kotva ve skutečné hloubce (volá se jen pro bezpečnou kotvu): interpolace pak v e = 0 i e = 1 dá přesně výchozí a cílovou kameru
	function kotvaVKamere(k: Kamera3d, A: number[]) {
		const { f, bok, up } = bazeKamery(k), d = delka(sub(k.kam, k.cil)), rel = sub(A, k.kam), hloubka = skalar(rel, f);
		return { q: [skalar(rel, bok) / hloubka, skalar(rel, up) / hloubka], a: (hloubka - d) / d };
	}
	function svetNm(u: number) { const p = nm!, P = poziceUzlu(p.uzel); return [P[0] + p.roz.x[u] * p.s, P[1] - p.roz.y[u] * p.s, P[2] + p.zLok[u] * p.s]; }
	// střed volné plochy jako poloha na plátně v podílu meritkoCss (y nahoru): záběr a ponor míří tam, ne do středu plátna
	function stredPlochyNm() { const [x0, y0, x1, y1] = nm!.plocha(), q = [((x0 + x1) / 2 - sirka / 2) / meritkoCss, -((y0 + y1) / 2 - vyska / 2) / meritkoCss]; nm!.stredPlochy = q; return q; }
	const kopieKamery = (k: Kamera3d): Kamera3d => ({ kam: k.kam.slice(), cil: k.cil.slice(), nahoru: k.nahoru.slice() });
	const posunKamery = (k: Kamera3d, o: number[]): Kamera3d => ({ kam: add(k.kam, o), cil: add(k.cil, o), nahoru: k.nahoru.slice() });
	// jeden úsek letu od kamery od ke kameře doK s kotvou A, která je v obou bezpečně před okem
	function usekLetuNm(od: Kamera3d, doK: Kamera3d, A: number[], dalsi: LetNoteMap3d['dalsi'], konec: LetNoteMap3d['konec'], navrat: boolean, poTe: LetNoteMap3d['poTe']): LetNoteMap3d {
		const dOd = delka(sub(od.kam, od.cil)), dDo = delka(sub(doK.kam, doK.cil));
		// rozsah letu v ln: vzdálenost kamery i skutečná hloubka kotvy (d · (1 + a)), podle většího se natáhne trvání
		const k0 = kotvaVKamere(od, A), k1 = kotvaVKamere(doK, A), rozsah = Math.max(Math.abs(Math.log(dDo / dOd)), Math.abs(Math.log(dDo * (1 + k1.a) / (dOd * (1 + k0.a)))));
		const l: LetNoteMap3d = { qDelka: Math.hypot(k1.q[0] - k0.q[0], k1.q[1] - k0.q[1]), start: okno.performance.now(), trvani: Math.max(NOTE_MAP_3D.trvaniMs, rozsah / Math.log(NOTE_MAP_3D.maxPomerSnimku) * NOTE_MAP_3D.snimekMs * 1.5), e: 0,
			lnOd: Math.log(dOd), lnDo: Math.log(dDo), dirOd: jednotkovy(sub(od.kam, od.cil)), dirDo: jednotkovy(sub(doK.kam, doK.cil)), nahoruOd: od.nahoru.slice(), nahoruDo: doK.nahoru.slice(),
			kotva: A.slice(), q0: k0.q, q1: k1.q, a0: k0.a, a1: k1.a, cilKamera: kopieKamery(doK), navrat, poTe, dalsi, konec, sledovane: [] };
		// vybraný uzel Note map (kotva pod prahem minHloubkaKotvy jde přes mezizáběr s kotvou v cíli kamery, vybraná věta u oka by
		// pak skočila měřítkem): sleduje se, když je před okem na celém úseku (vzorky po 1/32), jinak by strop kroku u roviny oka
		// let zastavil
		const B = nm && nm.vybrany >= 0 && nm.vybrany < nm.strom.uzly.length ? svetNm(nm.vybrany) : null;
		if (B) {
			let pred = true;
			for (let i = 0; i <= 32 && pred; i++) pred = hloubkaBodu(i === 0 ? od : i === 32 ? doK : kameraLetuNm(l, i / 32), B) > 0;
			if (pred) l.sledovane.push(B);
		}
		return l;
	}
	// Let ke kameře doK s kotvou A. Kotva bezpečně před okem na obou koncích = jeden úsek ve skutečné hloubce. Kotva u roviny oka
	// nebo za ní (po ruční rotaci nebo posunu) = bezpečný mezizáběr: směr a cíl cílové kamery, vzdálenost aspoň 1,25× rozestup
	// obou cílů, takže výchozí cíl leží před okem v ≥ 0,2 vzdálenosti. První úsek drží kotvu (nebo výchozí cíl), druhý kotvu (nebo
	// cílový cíl); oba konce každého úseku jsou skutečné kamery, let tak na začátku ani na konci neskočí.
	function zacniLetNm(doK: Kamera3d, A: number[], navrat: boolean, poTe: ((dokonceno: boolean) => void) | null, editorVedle = false) {
		let_ = null!; kotvaKrouzeni = null!;
		const od = { kam: kam.slice(), cil: cil.slice(), nahoru: nahoru.slice() }, konec = { kamera: kopieKamery(doK), kotva: A.slice(), editorVedle };
		if (bezpecnaKotva(od, A) && bezpecnaKotva(doK, A)) letNm = usekLetuNm(od, doK, A, null, konec, navrat, poTe);
		else {
			const dDo = delka(sub(doK.kam, doK.cil)), dm = Math.max(dDo, delka(sub(od.cil, doK.cil)) * 1.25);
			const mezi = dm > dDo * (1 + 1e-9) ? { kam: add(doK.cil, nasob(jednotkovy(sub(doK.kam, doK.cil)), dm)), cil: doK.cil.slice(), nahoru: doK.nahoru.slice() } : null;
			const k1 = mezi ?? doK, kotva1 = bezpecnaKotva(od, A) && bezpecnaKotva(k1, A) ? A : od.cil;
			const dalsi = mezi ? { doK: kopieKamery(doK), kotva: bezpecnaKotva(mezi, A) && bezpecnaKotva(doK, A) ? A.slice() : doK.cil.slice() } : null;
			letNm = usekLetuNm(od, k1, kotva1, dalsi, konec, navrat, poTe);
		}
		posledniVstup = okno.performance.now();
		pozadujSnimek();
	}
	// kamera letu l v průběhu e: vzdálenost v ln, kotva po plátně lineárně (q) v hloubce d · (1 + a) s lineárním a, směr slerpem
	function kameraLetuNm(l: LetNoteMap3d, e: number): Kamera3d {
		const cosT = sevri(skalar(l.dirOd, l.dirDo), -1, 1), theta = Math.acos(cosT);
		let osa = kriz(l.dirOd, l.dirDo);
		if (delka(osa) < 1e-9) osa = cosT < 0 ? jednotkovy(l.nahoruOd) : [0, 1, 0];
		osa = jednotkovy(osa);
		const dir = theta > 1e-9 ? jednotkovy(otocKolem(l.dirOd, osa, theta * e)) : l.dirOd;
		const nahRot = theta > 1e-9 ? otocKolem(l.nahoruOd, osa, theta * e) : l.nahoruOd;
		const nah = add(nasob(nahRot, 1 - e), nasob(l.nahoruDo, e));
		const f = nasob(dir, -1), bazeK = bazeKamery({ kam: dir, cil: [0, 0, 0], nahoru: delka(nah) > 1e-9 ? nah : l.nahoruDo });
		const d = Math.exp(l.lnOd + (l.lnDo - l.lnOd) * e), qx = l.q0[0] + (l.q1[0] - l.q0[0]) * e, qy = l.q0[1] + (l.q1[1] - l.q0[1]) * e;
		const a = (l.a0 + (l.a1 - l.a0) * e) * d, hloubka = d + a;
		const c = sub(sub(l.kotva, add(nasob(bazeK.bok, qx * hloubka), nasob(bazeK.up, qy * hloubka))), nasob(f, a));
		return { kam: add(c, nasob(dir, d)), cil: c, nahoru: bazeK.up };
	}
	// skutečná hloubka bodu A před okem kamery k (podél směru pohledu, světové jednotky; ≤ 0 v rovině oka nebo za ní)
	function hloubkaBodu(k: Kamera3d, A: number[]) { return skalar(sub(A, k.kam), bazeKamery(k).f); }
	function krokLetuNm(cas: number) {
		const l = letNm!, rozsah = Math.abs(l.lnDo - l.lnOd);
		let e = hladceKubicky(sevri((cas - l.start) / l.trvani, 0, 1));
		if (rozsah > 0) e = Math.min(e, l.e + Math.log(NOTE_MAP_3D.maxPomerSnimku) / rozsah);
		if (l.qDelka > 0) e = Math.min(e, l.e + NOTE_MAP_3D.maxPosunSnimku * Math.min(sirka, vyska) / meritkoCss / l.qDelka);
		// strop podle skutečné hloubky sledovaného bodu (kotvy): její hloubka v kameře nového snímku proti kameře minulého snímku
		// v poměru ≤ maxPomerSnimku (měřítko kotvy na plátně ~ 1 / hloubka). Kotva na ose se stejnou vzdáleností kamery na obou
		// koncích přeskočí oba stropy výše; zpožděný snímek (e skočí o půl letu) by bez tohoto stropu skočil měřítkem.
		// Stejně se hlídá vybraný uzel Note map před okem (l.sledovane): pod prahem kotvy je kotvou úseku cíl kamery, ne uzel.
		const akt = { kam, cil, nahoru }, meze = Math.log(NOTE_MAP_3D.maxPomerSnimku);
		const body = [l.kotva, ...l.sledovane].map((B) => ({ B, h0: hloubkaBodu(akt, B) })).filter((b) => b.h0 > 0);
		const vMezich = (x: number) => {
			const k = x >= 1 ? l.cilKamera : kameraLetuNm(l, x);
			return body.every(({ B, h0 }) => { const h = hloubkaBodu(k, B); return h > 0 && Math.abs(Math.log(h / h0)) <= meze + 1e-12; });
		};
		if (body.length && e > l.e && !vMezich(e)) {
			let lo = l.e, hi = e;
			for (let i = 0; i < 48; i++) { const s = (lo + hi) / 2; if (vMezich(s)) lo = s; else hi = s; }
			e = lo;
		}
		l.e = e;
		if (e >= 1) {
			kam = l.cilKamera.kam.slice(); cil = l.cilKamera.cil.slice(); nahoru = l.cilKamera.nahoru.slice();
			if (l.dalsi) { letNm = usekLetuNm(kopieKamery(l.cilKamera), l.dalsi.doK, l.dalsi.kotva, null, l.konec, l.navrat, l.poTe); return; }   // mezizáběr dosažen
			letNm = null; posledniVstup = cas; kotvaKrouzeni = null!;
			l.poTe?.(true); j.aktualizujCelek?.();
			return;
		}
		const k = kameraLetuNm(l, e);
		cil = k.cil; kam = k.kam; nahoru = k.nahoru;
	}
	function otevriPoznamku3d(v: VstupPoznamky3d) {
		if (zniceno || !aktivni || !rozlozeni || !gl || ztracen || !stav || !v || !v.strom || !v.strom.uzly.length || v.uzel < 0 || v.uzel >= pocet) return false;
		if (nm) zavriPoznamku3d(null);
		const n = v.strom.uzly.length, alfa = new Float32Array(n);
		for (let u = 0; u < n; u++) alfa[u] = v.strom.uzly[u].druh === 'veta' ? 0.5 : v.roz.hloubka[u] <= 1 ? 1 : 0.85;   // jako kresliNoteMapu
		nm = { uzel: v.uzel, strom: v.strom, roz: v.roz, barvy: v.barvy, plocha: v.plocha, s: NOTE_MAP_3D.polomer / Math.max(1, v.roz.polomer), pocatek: [0, 0, 0],
			zLok: hloubkaNoteMap(v.strom, v.roz), alfa, dosah: 1, pasUzel: new Int32Array(0), pasVrcholu: 0, pozBodu: new Float32Array(0), viditelny: new Uint8Array(0),
			dOtevreni: 1, vybrany: -1, navrat: false, mvp: null, bodX: new Float64Array(n).fill(NaN), bodY: new Float64Array(n).fill(NaN), vysledek: null, snimek: -1, tKrouzeni: 0, buf: vytvorBufferDendritu(), verze: 0,
			posun: [0, 0, 0], stredPlochy: null };
		sestavGeometriiNm();
		letOtevreniNm(nm, v.editorVedle);
		return true;
	}
	function letOtevreniNm(p: StavNoteMap3d, editorVedle = false) {
		// záběr otevření: zepředu (jako 2D), obal Note map do NOTE_MAP_3D.zaber volné plochy, střed obalu do středu volné plochy
		const P = poziceUzlu(p.uzel), [x0, y0, x1, y1] = p.roz.obal, [fx0, fy0, fx1, fy1] = p.plocha();
		const d = Math.max((x1 - x0) * p.s * meritkoCss / (NOTE_MAP_3D.zaber * Math.max(1, fx1 - fx0)), (y1 - y0) * p.s * meritkoCss / (NOTE_MAP_3D.zaber * Math.max(1, fy1 - fy0)));
		const [qx, qy] = stredPlochyNm(), c = [P[0] + (x0 + x1) / 2 * p.s - qx * d, P[1] - (y0 + y1) / 2 * p.s - qy * d, P[2]];
		p.dOtevreni = d;
		spinave = true;
		zacniLetNm({ kam: [c[0], c[1], c[2] + d], cil: c, nahoru: [0, 1, 0] }, P, false, null, editorVedle);
	}
	// ponor na úroveň sémantického zoomu (Headings / Bullets / Sentences): kotva = vybraný uzel Note map (jinak cíl kamery) do
	// středu volné plochy, vzdálenost podle z, směr pohledu zůstane
	function ponorPoznamky(z: number, uzelCile: number) {
		const p = nm;
		if (!p || p.navrat || !(z > 0) || !rozlozeni) return;
		const d = p.dOtevreni * prahyZoomu().otevreni / z, A = uzelCile >= 0 && uzelCile < p.strom.uzly.length ? svetNm(uzelCile) : cil.slice();
		const dir = jednotkovy(sub(kam, cil)), { bok, up } = bazeKamery({ kam, cil, nahoru }), [qx, qy] = stredPlochyNm();
		const c = sub(A, add(nasob(bok, qx * d), nasob(up, qy * d)));
		zacniLetNm({ kam: add(c, nasob(dir, d)), cil: c, nahoru: up }, A, false, null);
	}
	// Posuň kameru ve stejné orientaci. Měřítko bodu určuje vzdálenost kamery, polohu jeho skutečná hloubka.
	function ukazUzelPoznamky(u: number, plocha: ObdelnikPlatna, plochaCile: () => ObdelnikPlatna, karta: ObdelnikPlatna | null = null) {
		const p = nm;
		if (!p || p.navrat || !rozlozeni) return;
		if (!Number.isInteger(u) || u < 0 || u >= p.strom.uzly.length) return;
		klidVyberu = true;
		kotvaKrouzeni = null!;
		const z = zNm(), prahy = prahyZoomu(), d = vzdalenost(), A = svetNm(u);
		const kamera = { kam, cil, nahoru }, { f, bok, up } = bazeKamery(kamera);
		const rel = sub(A, kam), h = skalar(rel, f), s = skalar(rel, bok), t = skalar(rel, up);
		const x = sirka / 2 + s * meritkoCss / h, y = vyska / 2 - t * meritkoCss / h;
		const vZaberu = h > Math.max(1e-3 * p.s, d * 0.01) && h < d + p.dosah * p.s * 2;
		const kresliSe = viditelneUzlyNoteMap(p.strom, p.roz, z)[u];
		if (vZaberu && kresliSe && bodVObdelniku(x, y, plocha) && (!karta || !bodVObdelniku(x, y, karta))) {
			letNm = null; // let by viditelný bod odvezl
			let_ = null!;
			return;
		}

		const zCile = p.strom.uzly[u].druh === 'veta' && !kresliSe ? Math.max(z, prahy.text * (1 + 1e-9)) : z;
		const dCile = zCile === z ? d : p.dOtevreni * prahy.otevreni / zCile;
		const hPoZoomu = h + dCile - d;
		const bezpecnaHloubka = hPoZoomu > Math.max(1e-3 * p.s, dCile * NOTE_MAP_3D.minHloubkaKotvy) &&
			hPoZoomu < dCile + p.dosah * p.s * 2;
		const ramCile = plochaCile(), [leva, horni, prava, dolni] = ramCile;
		const hCile = bezpecnaHloubka ? hPoZoomu : dCile;
		const [xCile, yCile] = cilMimoKartu(
			bezpecnaHloubka ? sirka / 2 + s * meritkoCss / hCile : (leva + prava) / 2,
			bezpecnaHloubka ? vyska / 2 - t * meritkoCss / hCile : (horni + dolni) / 2, ramCile, karta);
		const odOsovehoBodu = add(nasob(bok, -(xCile - sirka / 2) * hCile / meritkoCss),
			nasob(up, (yCile - vyska / 2) * hCile / meritkoCss));
		const c = add(bezpecnaHloubka ? add(cil, add(nasob(bok, s), nasob(up, t))) : A, odOsovehoBodu);
		zacniLetNm({ kam: sub(c, nasob(f, dCile)), cil: c, nahoru: up }, A, false, null);
	}
	// Esc a Back to vault: let zpět na kameru z doby otevření s kotvou ve vybraném uzlu Note map (jinak v cíli kamery uprostřed
	// plátna), takže sledovaný uzel nejede za bodem poznámky mimo plátno; poTe(true) po doletu, poTe(false) při přerušení
	function navratPoznamky(kamera: unknown, poTe: (dokonceno: boolean) => void) {
		const p = nm, k = platnaKamera3d(kamera);
		if (!p || !k || !rozlozeni) return false;
		p.navrat = true;
		zacniLetNm(posunKamery(k, p.posun), p.vybrany >= 0 ? svetNm(p.vybrany) : cil.slice(), true, poTe);
		return true;
	}
	// zavření: buffery Note map pryč, vault zpět bez ztlumení; platná kamera (obnova z doby otevření) se nastaví bez letu
	function zavriPoznamku3d(kamera: unknown) {
		if (!nm) return;
		uvolniBufferyNm();
		const posun = nm.posun;
		nm = null; letNm = null;
		klidVyberu = false;
		naplanujKlid();
		const k0 = platnaKamera3d(kamera), k = k0 ? posunKamery(k0, posun) : null;   // kamera z doby otevření posunutá s poznámkou (otočení)
		if (k && rozlozeni) { kam = k.kam; cil = k.cil; nahoru = k.nahoru; let_ = null!; kotvaKrouzeni = null!; }
		spinave = true;
		pozadujSnimek();
	}
	// Otočení, natažení nebo změna velikosti s otevřenou Note map: bod poznámky se v novém rozložení posune (delta, geometrii už
	// přestavěl prepocitejRozlozeni), plátno a volná plocha mají nový rozměr. Kamera i cíl letu se převedou kolem referenčního bodu
	// v jeho skutečné hloubce: aktuální kamera kolem sledovaného bodu (kotva běžícího letu, jinak vybraný uzel Note map), cílová
	// kamera letu kolem koncové kotvy; bez něj (nebo v rovině oka a za ní) bod v rovině cíle pod středem staré volné plochy. Bod se
	// posune s poznámkou, jeho poloha v px vůči středu volné plochy i měřítko v px zůstanou (hloubka × k), sémantický zoom taky
	// (vzdálenost cíle i dOtevreni × k, k = poměr meritkoCss; 2D drží k). Kamera vaultu k návratu se jen posune s poznámkou
	// (navratPoznamky, zavriPoznamku3d). Rozběhnutý let pokračuje z převedené kamery k převedenému cíli.
	// Vybraný uzel, který byl na starém plátně vidět, se navíc omezí do nové volné plochy (odsazení 4 % kratší strany): posune se
	// jen kamera do strany, hloubka a měřítko v px zůstanou.
	function prevedNoteMapPoZmene(pred: { m: number; q: number[]; P: number[]; w: number; h: number }) {
		const p = nm!, delta = sub(p.pocatek, pred.P), k = meritkoCss / pred.m, q = stredPlochyNm();
		// jen jiný rozměr plátna (meritkoCss, střed volné plochy i bod stejné): běžící let i kroužení beze změny, bez letu jen sevření
		// vybraného uzlu do nové volné plochy níž
		const jenRozmer = shodnyBod(delta, [0, 0, 0]) && Math.abs(k - 1) <= 1e-12 && shodnyBod(q, pred.q);
		// Editor se dělí až po startu letu. Při zúžení může záběr poprvé omezit šířka.
		const prepocitat = letNm?.konec.editorVedle && pred.w !== sirka;
		if (!prepocitat && jenRozmer && (letNm || (pred.w === sirka && pred.h === vyska))) return;
		p.posun = add(p.posun, delta); p.dOtevreni *= k;
		// B = referenční bod ve starých souřadnicích (null = bod v rovině cíle pod středem staré volné plochy)
		const prevod = (c: Kamera3d, B: number[] | null, omez = false): Kamera3d => {
			const { f, bok, up } = bazeKamery(c), d = delka(sub(c.kam, c.cil)), d2 = d * k;
			const hB = B ? skalar(sub(B, c.kam), f) : 0;
			const R = B && hB > 1e-6 * d ? B : add(add(c.cil, nasob(bok, pred.q[0] * d)), nasob(up, pred.q[1] * d));
			const r = sub(R, c.kam), h = skalar(r, f), h2 = h * k;
			const s2 = [q[0] + (skalar(r, bok) / h - pred.q[0]) / k, q[1] + (skalar(r, up) / h - pred.q[1]) / k];
			if (omez && R === B) {
				const x0 = pred.w / 2 + skalar(r, bok) / h * pred.m, y0 = pred.h / 2 - skalar(r, up) / h * pred.m;
				if (x0 >= 0 && x0 <= pred.w && y0 >= 0 && y0 <= pred.h) {   // byl vidět: výsledek do nové volné plochy
					const [fx0, fy0, fx1, fy1] = p.plocha(), o = 0.04 * Math.max(0, Math.min(fx1 - fx0, fy1 - fy0));
					const x = sevri(sirka / 2 + s2[0] * meritkoCss, fx0 + o, Math.max(fx0 + o, fx1 - o)), y = sevri(vyska / 2 - s2[1] * meritkoCss, fy0 + o, Math.max(fy0 + o, fy1 - o));
					s2[0] = (x - sirka / 2) / meritkoCss; s2[1] = -(y - vyska / 2) / meritkoCss;
				}
			}
			const kam2 = sub(add(R, delta), add(add(nasob(f, h2), nasob(bok, s2[0] * h2)), nasob(up, s2[1] * h2)));
			return { kam: kam2, cil: add(kam2, nasob(f, d2)), nahoru: c.nahoru.slice() };
		};
		const sledovany = letNm ? letNm.kotva : p.vybrany >= 0 && p.vybrany < p.strom.uzly.length ? sub(svetNm(p.vybrany), delta) : null;
		const t = prevod({ kam, cil, nahoru }, sledovany, !letNm && sledovany !== null);
		kam = t.kam; cil = t.cil; nahoru = t.nahoru;
		if (!jenRozmer) kotvaKrouzeni = null!;   // sevření posune kameru i cíl stejně, kotva kroužení (kam − cil) platí dál
		if (letNm) {
			const l = letNm;
			letNm = null;
			if (prepocitat) letOtevreniNm(p, true);
			else zacniLetNm(l.navrat ? posunKamery(l.konec.kamera, delta) : prevod(l.konec.kamera, l.konec.kotva), add(l.konec.kotva, delta), l.navrat, l.poTe, l.konec.editorVedle);
		}
		spinave = true;
	}
	function nastavStromPoznamky3d(strom: StromPoznamky, roz: RozlozeniNoteMap) {
		const p = nm;
		if (!p || !strom || !strom.uzly.length || !gl || ztracen) return;
		const n = strom.uzly.length, alfa = new Float32Array(n);
		for (let u = 0; u < n; u++) alfa[u] = strom.uzly[u].druh === 'veta' ? 0.5 : roz.hloubka[u] <= 1 ? 1 : 0.85;
		Object.assign(p, { strom, roz, alfa, s: NOTE_MAP_3D.polomer / Math.max(1, roz.polomer), zLok: hloubkaNoteMap(strom, roz), bodX: new Float64Array(n).fill(NaN), bodY: new Float64Array(n).fill(NaN), vysledek: null });
		if (p.vybrany >= n) p.vybrany = -1;
		sestavGeometriiNm();
		pozadujSnimek();
	}

	// --- zapnutí a vypnutí pohledu ---
	let napojeno = false;
	function zapni() {
		if (zniceno || !podporovano) return false;
		aktivni = true;
		if (j.jePozastaveno()) return true;
		posledniCas = 0; konecSnimku = 0; vstupOd = Infinity;
		if (!rozlozeni) {
			j.hlaska(texty.pocitam3d);
			// mimo hlavní snímek: až se hláška vykreslí
			casovacStartu = okno.setTimeout(() => {
				casovacStartu = null;
				if (zniceno || j.jePozastaveno() || !aktivni) { j.hlaska(null); return; }
				try {
					if (!gl && !ziskejKontext()) throw new Error(duvodNepodpory);
					zmenVelikost();   // dřív než zdroje (strop bodu podle dpr) a než úvodní kamera (vzdálenost podle poměru stran)
					prepocitejRozlozeni();
					dZakladni = vychoziZaber().d;
					obnovKameru(cekajiciKamera);
					if (!napojeno) { napojOvladani(); napojeno = true; }
				} catch (chyba: unknown) {
					podporovano = false; duvodNepodpory = texty.selhalWebgl + (chyba as Error).message;
					j.hlaska(null); j.vypadek3d(duvodNepodpory);
					return;
				}
				j.hlaska(null);
				vstup();
				pozadujSnimek();
			}, 0);
			return true;
		}
		zmenVelikost();
		spinave = true;
		vstup();
		pozadujSnimek();
		return true;
	}
	function zrusGesto() {
		for (const id of ukazatele.keys()) if (platnoP.hasPointerCapture(id)) platnoP.releasePointerCapture(id);
		ukazatele.clear(); gesto = null; platnoP.classList.remove('tahnu');
	}
	function pozastav() {
		if (idSnimku) okno.cancelAnimationFrame(idSnimku);
		idSnimku = 0; smyckaBezi = false;
		if (casovacStartu !== null) okno.clearTimeout(casovacStartu);
		casovacStartu = null;
		if (casovacKlidu !== null) okno.clearTimeout(casovacKlidu);
		casovacKlidu = null;
		stisknute.clear(); shift = false; let_ = null!; kotvaKrouzeni = null!;
		zrusGesto();
	}
	function vypni() { aktivni = false; pozastav(); j.hlaska(null); }
	function obnovVelikost() {
		if (zniceno || !aktivni) return;
		if (j.jePozastaveno()) { pozastav(); return; }
		if (!rozlozeni) { if (casovacStartu === null) zapni(); return; }
		const [w, h] = j.rozmery();
		if (w !== sirka || h !== vyska) { zrusGesto(); stisknute.clear(); shift = false; }
		zmenVelikost(); j.aktualizujCelek?.(); posledniCas = 0; naplanujKlid(); pozadujSnimek();
	}
	function destroy() {
		if (zniceno) return;
		zniceno = true; vypni();
		if (nm) zavriPoznamku3d(null);
		for (const p of posluchace) p.cil.removeEventListener(p.typ, p.fn, p.volby);
		posluchace.length = 0;
		uvolniZdroje();
		if (gl) gl.getExtension('WEBGL_lose_context')?.loseContext();
		gl = null!; rozlozeni = null!; geometrie = null!;
		for (const c of [platnoGl, platnoP]) { c.width = c.height = 0; }
	}

	function zneplatni() { spinave = true; pozadujSnimek(); }
	function zmenData(noveJadro: unknown, { jenVazby = false } = {}) {
		j = noveJadro as Jadro3d;
		if (jenVazby) { spinave = true; pozadujSnimek(); return; }
		({ pocet, rodic, typ, vaha, jmeno, cesta, hloubka, potomci } = j);
		vstup(); stav = null!; impulzy = []; zasahyPopisku.clear(); zasahyPopiskuVyberu.clear();
		if (rozlozeni && aktivni) {
			try { prepocitejRozlozeni(); dZakladni = vychoziZaber().d; }
			catch (chyba: unknown) { podporovano = false; duvodNepodpory = texty.selhalWebgl + (chyba as Error).message; j.vypadek3d(); }
		} else { uvolniZdroje(); rozlozeni = null!; geometrie = null!; }
		spinave = true; pozadujSnimek();
	}
	function nastavKrouzeni(zapnout: boolean) { krouzeniZapnute = Boolean(zapnout); if (!krouzeniZapnute) kotvaKrouzeni = null!; naplanujKlid(); }

	podporovano = sondaWebgl();

	return {
		get podporovano() { return podporovano; }, get duvodNepodpory() { return duvodNepodpory; }, get aktivni() { return aktivni; },
		jeCelek: () => !!rozlozeni && vzdalenost() >= dZakladni * 0.99, detailZmeniZaber,
		// Note map ve 3D (C1)
		otevriPoznamku: otevriPoznamku3d, ponorPoznamky, ukazUzelPoznamky, navratPoznamky, zavriPoznamku: zavriPoznamku3d, nastavStromPoznamky: nastavStromPoznamky3d,
		vyberUzelPoznamky(u: number) { if (nm) { nm.vybrany = u >= 0 && u < nm.strom.uzly.length ? u : -1; pozadujSnimek(); } },
		obnovUzelPoznamky(u: number) { if (nm) nm.uzel = u; },
		get poznamkaOtevrena() { return nm !== null; },
		stavKamery, obnovKameru, zapni, vypni, destroy, pozastav, obnovVelikost, zneplatni, zmenData, letNa, celek, pozadujSnimek, zmenVelikost, nastavKrouzeni, get krouzeni() { return krouzeniZapnute; },
		// Diagnostika patří instanci, bez vazby na hash celého okna.
		ladeni: {
			get tagy() { return { body: bodyTagu, zasahy: zasahyTagu }; },
			// Note map ve 3D: poslední vykreslený snímek (z, body a popisky na plátně), posuvný počátek, záběr otevření a strop přiblížení
			get poznamka() {
				if (!nm) return { otevrena: false };
				const p = nm, v = p.vysledek;
				return { otevrena: true, uzel: p.uzel, z: v ? v.z : null, d: rozlozeni ? vzdalenost() : 0, dOtevreni: p.dOtevreni, dMin: p.dOtevreni / NOTE_MAP_3D.maxPriblizeni, s: p.s,
					pocatek: p.pocatek.slice(), snimek: p.snimek, tKrouzeni: p.tKrouzeni, navrat: p.navrat, vybrany: p.vybrany, uzlu: p.strom.uzly.length, pasVrcholu: p.pasVrcholu, verze: p.verze,
					bodyVsech: [Array.from(p.bodX), Array.from(p.bodY)], popisky: v ? v.popisky.map((o) => ({ ...o })) : [], body: v ? v.body.map((b) => ({ ...b })) : [], vynechano: v ? v.vynechano : 0 };
			},
			// světová poloha uzlu Note map (bod poznámky + lokální × s), null bez otevřené Note map
			svetUzluPoznamky(u: number) { return nm && rozlozeni && u >= 0 && u < nm.strom.uzly.length ? svetNm(u) : null; },
			get pozice() { return rozlozeni ? Array.from(rozlozeni.poz) : null; },
			get pripraveno() { return aktivni && !!rozlozeni && !!stav; }, get rozlozeniMs() { return rozlozeniMs; }, get R() { return rozlozeni ? rozlozeni.R : 0; },
			get kamera() { return { kam: kam.slice(), cil: cil.slice(), nahoru: nahoru.slice(), vzdalenost: rozlozeni ? vzdalenost() : 0 }; },
			get leti() { return !!let_ || !!letNm; }, get krouzi() { return !!kotvaKrouzeni; }, get snimku() { return snimku; }, get posledniSnimekMs() { return posledniSnimekMs; },
			get casySnimku() { return casySnimku.slice(); }, vynulujCasy() { casySnimku.length = 0; },
			get popisky() { return [...zasahyPopisku].map(([id, o]) => ({ id, ...o })); }, get popiskyVyberu() { return [...zasahyPopiskuVyberu].map(([id, o]) => ({ id, ...o })); },
			get zavislosti() { return { ...pocetZavislosti, pary: vybraneParyVazeb, prepocet: prepocetVazeb, prepocetMs: prepocetVazebMs }; }, get impulzu() { return impulzy.length; }, get skrytych() { let n = 0; if (skryty) for (let i = 0; i < pocet; i++) n += skryty[i]; return n; },
			promitni, zasah, poziceUzlu: (i: number) => rozlozeni ? poziceUzlu(i) : null, polomerSveta: (i: number) => rozlozeni ? rozlozeni.polomerSveta[i] : 0,
			nastavKrouzeni,
			nastavKlid(ms: number) { posledniVstup = okno.performance.now() - ms; kotvaKrouzeni = null!; naplanujKlid(); pozadujSnimek(); },
			ztratKontext() { const ext = gl && gl.getExtension('WEBGL_lose_context'); if (!ext) return false; ext.loseContext(); return true; },
			get dpr() { return dpr; }, get rozmer() { return [sirka, vyska]; },
			get prstu() { return ukazatele.size; }, get gesto() { return gesto ? gesto.typ : null; },
			viditelnaKotva, vzdalenostDosednuti: (i: number) => rozlozeni ? vzdalenostDosednuti(viditelnaKotva(i)) : 0, polomerPodstromu: (i: number) => rozlozeni ? polomerPodstromu(i) : 0,
			get rozpocetPopisku() { return rozlozeni ? rozpocetPopisku() : 0; }, get priblizeni() { return rozlozeni ? priblizeni() : 1; }, get dZakladni() { return dZakladni; },
			//  rozsahy rozložení (x, y ze 2D, z hloubka) a počty vrcholů geometrie, LOD (čtení i ruční nastavení), kamera podle azimutu a elevace
			get rozsah() { return rozlozeni ? { ...rozlozeni.rozsah, podilZ: rozlozeni.rozsah.z / Math.max(rozlozeni.rozsah.x, rozlozeni.rozsah.y), otoceno: rozlozeni.otoceno, natazeni: rozlozeni.natazeni } : null; },
			get geometrie() { return geometrie ? { pasVrcholu: geometrie.pas.vrcholu, pasSilnychVrcholu: geometrie.pas.silnychVrcholu, tenkeVrcholu: geometrie.tenke.vrcholu, stopekVrcholu: geometrie.stopky.vrcholu, oparVrcholu: geometrie.opar.vrcholu } : null; },
			get lod() { return lod; }, nastavLod(n: number, rucni: boolean = true) { lod = sevri(Math.round(n), 0, MAX_LOD); lodRucni = rucni; intervalyRaf.length = 0; pozadujSnimek(); },
			//  počet nasbíraných vzorků LOD; umělé zpomalení každého snímku (ms, 0 vypne) pro kontrolu LOD; barevné buffery částí geometrie s uzlem vrcholu a barvy uzlů 2D
			get lodVzorku() { return intervalyRaf.length; }, zpomalSnimek(ms: number) { zpomaleniMs = Math.max(0, Number(ms) || 0); },
			castiGeometrie() { return geometrie ? { pas: { buffer: buf.pasBarva, uzel: geometrie.pas.uzel }, tenke: { buffer: buf.tenkeBarva, uzel: geometrie.tenke.uzel }, stopky: { buffer: buf.stopBarva, uzel: geometrie.stopky.uzel }, opar: { buffer: buf.oparBarva, uzel: geometrie.opar.uzel } } : null; },
			get barvyUzlu() { return j.barvaRgb; },
			// promítnuté pozice uzlů v aktuální kameře (CSS px) pro srovnání tvaru s 2D
			promitnutePozice(ids: number[]) { if (!rozlozeni) return null; spocitejMatice(); promitniVse(); return ids.map((i: number) => ekrD[i] > 0 ? [ekrX[i], ekrY[i]] : null); },
			// kamera ve vzdálenosti d (výchozí aktuální) kolem cíle: azimut kolem svislé osy, elevace nad rovinou xz; nahoru = y
			nastavKameru(azimutDeg: number, elevaceDeg: number, d: number) {
				if (!rozlozeni) return; const r = d || vzdalenost(), az = azimutDeg * Math.PI / 180, el = elevaceDeg * Math.PI / 180;
				kam = add(cil, [r * Math.cos(el) * Math.sin(az), r * Math.sin(el), r * Math.cos(el) * Math.cos(az)]); nahoru = [0, 1, 0]; let_ = null!; kotvaKrouzeni = null!; pozadujSnimek();
			},
			// obal promítnutých viditelných bodů v CSS px [x0, y0, x1, y1]
			obalBodu() { if (!rozlozeni) return null; spocitejMatice(); promitniVse(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < pocet; i++) { if (ekrD[i] <= 0 || (stav && stav[i] <= 0)) continue; x0 = Math.min(x0, ekrX[i]); y0 = Math.min(y0, ekrY[i]); x1 = Math.max(x1, ekrX[i]); y1 = Math.max(y1, ekrY[i]); } return [x0, y0, x1, y1]; },
			// paprsky výběru (čáry vazeb) na plátně: průměrná délka ořezaná na plátno v podílu půlky úhlopříčky a podíl paprsků delších než půlka úhlopříčky
			delkyPaprsku() {
				if (!rozlozeni || !zvPozPosledni) return null;
				if (spinave) prebuduj();
				spocitejMatice();
				const m = mvp, W = sirka, H = vyska, polDiag = Math.hypot(W, H) / 2, zv = zvPozPosledni, blizko = 0.5;
				const klip = (x: number, y: number, z: number) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[3] * x + m[7] * y + m[11] * z + m[15]];
				let n = 0, soucet = 0, dlouhych = 0, koncuMimo = 0;
				for (let q = 0; q + 5 < zv.length; q += 6) {
					let a = klip(zv[q], zv[q + 1], zv[q + 2]), b = klip(zv[q + 3], zv[q + 4], zv[q + 5]);
					n++;
					// vzdálený konec paprsku (druhý vrchol) za kamerou nebo mimo plátno: takový paprsek protne celé plátno bez cíle v záběru
					if (b[2] < blizko || Math.abs(b[0] / b[2]) > 1 || Math.abs(b[1] / b[2]) > 1) koncuMimo++;
					if (a[2] < blizko && b[2] < blizko) continue;
					if (a[2] < blizko || b[2] < blizko) { const t = (blizko - a[2]) / (b[2] - a[2]), pr = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, blizko]; if (a[2] < blizko) a = pr; else b = pr; }
					const x0 = (a[0] / a[2] * 0.5 + 0.5) * W, y0 = (0.5 - a[1] / a[2] * 0.5) * H, x1 = (b[0] / b[2] * 0.5 + 0.5) * W, y1 = (0.5 - b[1] / b[2] * 0.5) * H;
					const dx = x1 - x0, dy = y1 - y0;
					let t0 = 0, t1 = 1, ok = true;
					for (const [pp, qq] of [[-dx, x0], [dx, W - x0], [-dy, y0], [dy, H - y0]]) {
						if (pp === 0) { if (qq < 0) { ok = false; break; } continue; }
						const r = qq / pp;
						if (pp < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
					}
					const L = ok ? Math.hypot(dx, dy) * (t1 - t0) : 0;
					soucet += L; if (L > polDiag) dlouhych++;
				}
				return { paprsku: n, prumerPodil: n ? soucet / n / polDiag : 0, podilDlouhych: n ? dlouhych / n : 0, podilKoncuMimo: n ? koncuMimo / n : 0 };
			},
			// Note map ve 3D (C1, kolo 3): příspěvek zvolené části Note map ('pasy' nebo 'body') v běžném snímku. Týž snímek WebGL jako
			// smyčka (prebuduj, matice, promítnutí, alfy, kresliGl se stejným časem) se nakreslí dvakrát: celý a s vynechanou částí
			// (vynechatNm uvnitř kresliPoznamkuGl, které volá kresliGl). Rozsvíceno = pixely, kde celý snímek proti snímku bez části
			// přidá součet RGB nad prah; pro body počet viditelných uzlů a z nich těch s takovým pixelem do 2 px od promítnutého
			// středu. Běžné volání bez draw callů (kresliPoznamkuGl(false, false) v kresliGl) dá rozdíl 0. Pak se překreslí celý snímek.
			vzorekNoteMap(cast: 'pasy' | 'body', prah: number = 30) {
				if (!nm || !gl || !rozlozeni || ztracen || (cast !== 'pasy' && cast !== 'body')) return null;
				const p = nm, cas = okno.performance.now(), w = platnoGl.width, h = platnoGl.height;
				const snimekGl = (vynech: 'pasy' | 'body' | null) => {
					vynechatNm = vynech;
					try {
						if (spinave) prebuduj();
						spocitejMatice(); promitniVse(); spocitejAlfy();
						kresliGl(cas);
					} finally { vynechatNm = null; }
					const px = new Uint8Array(w * h * 4);
					gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
					return px;
				};
				const plny = snimekGl(null), bez = snimekGl(cast);
				const sviti = (x: number, y: number) => { if (x < 0 || y < 0 || x >= w || y >= h) return false; const o = (y * w + x) * 4; return plny[o] + plny[o + 1] + plny[o + 2] - bez[o] - bez[o + 1] - bez[o + 2] > prah; };
				let rozsviceno = 0;
				for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sviti(x, y)) rozsviceno++;
				const m = p.mvp, q = p.pozBodu;
				let bodu = 0, bodySviti = 0;
				for (let u = 0; u < p.strom.uzly.length && m; u++) {
					if (!p.viditelny[u] || p.roz.hloubka[u] <= 0) continue;
					const x = q[u * 3], y = q[u * 3 + 1], z = q[u * 3 + 2], ww = m[3] * x + m[7] * y + m[11] * z + m[15];
					if (!(ww > 0)) continue;
					const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / ww * 0.5 + 0.5) * w, sy = ((m[1] * x + m[5] * y + m[9] * z + m[13]) / ww * 0.5 + 0.5) * h;
					if (sx < 2 || sy < 2 || sx > w - 3 || sy > h - 3) continue;
					bodu++;
					let ok = false;
					for (let dy = -2; dy <= 2 && !ok; dy++) for (let dx = -2; dx <= 2 && !ok; dx++) ok = sviti(Math.round(sx) + dx, Math.round(sy) + dy);
					if (ok) bodySviti++;
				}
				spinave = true; pozadujSnimek();
				return { rozsviceno, pixelu: w * h, bodu, bodySviti };
			},
			// podíl rozsvícených vzorků plátna WebGL po jednom nakreslení (každý krok-tý pixel; jas = součet RGB nad prahem)
			vzorekJasu(krok: number = 6, prah: number = 90, jenCary: boolean = false) { if (!gl || !rozlozeni || ztracen) return null; if (spinave) prebuduj(); spocitejMatice(); promitniVse(); spocitejAlfy(); kresliGl(okno.performance.now(), jenCary); const w = platnoGl.width, h = platnoGl.height, px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0, svetle = 0; for (let y = 0; y < h; y += krok) for (let x = 0; x < w; x += krok) { const o = (y * w + x) * 4; n++; if (px[o] + px[o + 1] + px[o + 2] > prah) svetle++; } return { podil: svetle / n, vzorku: n }; }
		}
	};
}
return { tovarna, rozlozZ2d, sestavGeometrii };
}
