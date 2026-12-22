// Webový obal mapy (druhý vstup buildu, #18): hostitel sdíleného jádra src/jadro/mapa.ts v prohlížeči. Obal dodává jen to, co
// je věc hostitele: data přes fetch, volby v localStorage, otevření poznámky přes obsidian://, texty podle jazyka prohlížeče
// (#22), stav načítání a chyby HTTP, odkaz na přehled a jméno vaultu, pro Note map (B4) strom poznámky ze souboru obsahu a levý panel
// s jejím textem jen ke čtení. Rozložení, kreslení a ovládání mapy jsou celé v jádru.
// V repu pluginu nesmí být nic o nasazení (cesta na disku, role, seznam složek): adresy se počítají relativně ke skriptu.
import type { DataMapy } from '../src/adapter.ts';
import { platneBezDetailu } from '../src/jadro/poznamka/rust.ts';
import { jazykWebu, textyWebu, type TextyObaluWebu, type TextyWebu } from '../src/i18n.ts';
import { vytvorMapu, type InstanceMapy } from '../src/jadro/mapa.ts';
import { poziceObsahu } from '../src/jadro/poznamka/parser.ts';
import { ikonaPrilohy, konecCile, konecObrazku, konecPopisu, sestavStrom, VLOZENI_WIKI, type PoziceMD, type StromPoznamky, type UzelPoznamky } from '../src/jadro/poznamka/strom.ts';

const KLIC_VAULTU = 'mozek.vault';
// Klíč dat, kterým nasazení může dodat výchozí jméno vaultu pro zařízení; export pluginu ani dnešní data ho nemají.
const KLIC_VYCHOZIHO_VAULTU = 'vaultDefault';
const PREDPONA_VOLEB = 'mozek.';
const ZANIKLE_VOLBY = new Set(['mozek.vstupPoznamky', 'mozek.prahPoznamky']);
const UPOZORNENI_MS = 5000;
// odstup záběru Note map od panelu s textem poznámky (CSS px)
const MEZERA_PANELU = 8;
// na úzké obrazovce nechá panel textu pod sebou (nad panelem výběru jádra) aspoň tuto část výšky plochy pro záběr Note map
const MIN_PAS_MAPY = 0.25;
// panel textu má běžně aspoň PANEL_TEXTU_MIN px (min-height v CSS); když by s ní pás pro záběr neměl ani MIN_PAS_PX (nízká plocha,
// vysoký panel výběru), panel ustoupí až na PANEL_TEXTU_NOUZE (název a řádek textu), aby pás vznikl; pod tím jádro bere celou osu
const PANEL_TEXTU_MIN = 80, PANEL_TEXTU_NOUZE = 36, MIN_PAS_PX = 48;
// na úzké obrazovce drží panel textu výšku STROP_TEXTU_UZKE okna (dřív CSS 36vh); když karta pod ním uvolní místo (sbalení), dostane
// panel nejvýš PODIL_TEXTU_UZKE výšky mezi svým vrchem a kartou a zbytek připadne pásu záběru Note map (ladeni2 k2)
const STROP_TEXTU_UZKE = 0.36, PODIL_TEXTU_UZKE = 0.5;

/** Chyba načtení dat se stavem HTTP; obal ji překládá na text ve své jazykové větvi. */
export class ChybaHttp extends Error {
	constructor(readonly stav: number) { super(`HTTP ${stav}`); }
}

/** Volby v úložišti prohlížeče. Nedostupné úložiště (soukromý režim, zákaz) nesmí mapu shodit: volba pak platí jen do obnovení. */
export function vytvorPamet(uloziste: () => Storage) {
	return {
		nacti(klic: string): string | null { try { return uloziste().getItem(klic); } catch { return null; } },
		uloz(klic: string, hodnota: string): void { try { uloziste().setItem(klic, hodnota); } catch { /* bez úložiště volba platí jen do obnovení */ } },
		zapomen(klic: string): void { try { uloziste().removeItem(klic); } catch { /* bez úložiště není co mazat */ } },
		/** Všechny uložené volby mozek.*: jádro si z nich vybere klíče, které zná, obal nedrží jejich druhý seznam. */
		volby(): Record<string, string> {
			const hodnoty: Record<string, string> = {};
			try {
				const sklad = uloziste();
				for (let i = 0; i < sklad.length; i++) {
					const klic = sklad.key(i);
					if (!klic?.startsWith(PREDPONA_VOLEB) || ZANIKLE_VOLBY.has(klic)) continue;
					const hodnota = sklad.getItem(klic);
					if (klic && hodnota !== null) hodnoty[klic] = hodnota;
				}
			} catch { return {}; }
			return hodnoty;
		},
	};
}

/** Odkaz do aplikace Obsidian; poznámka se předává bez přípony .md, ostatní soubory celou cestou. */
export function odkazObsidian(vault: string, cesta: string): string {
	return `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(cesta.replace(/\.md$/i, ''))}`;
}

/** Jméno vaultu pro odkazy obsidian:// a pole v Nastavení. */
export interface VolbaVaultu {
	/** Jméno, které platí při prázdném poli (z nasazení pro toto zařízení, jinak jméno vaultu z dat). */
	readonly vychozi: string;
	/** Jméno zadané v poli; prázdné = platí výchozí. */
	zadane(): string;
	/** Jméno, které dostane odkaz. */
	jmeno(): string;
	/** Nové jméno z pole (ořízne mezery); vrací, co platí jako zadané. */
	nastav(jmeno: string): string;
}

/**
 * Zadané jméno drží instance: platí hned a po celou návštěvu, i když ho úložiště nepřijme (soukromý režim, zákaz). Úložiště
 * ho jen nese do další návštěvy; uložené jméno má přednost před výchozím.
 */
export function vytvorVolbuVaultu(pamet: Pick<ReturnType<typeof vytvorPamet>, 'nacti' | 'uloz' | 'zapomen'>, vychozi: string): VolbaVaultu {
	let zadane = (pamet.nacti(KLIC_VAULTU) ?? '').trim();
	return {
		vychozi,
		zadane: () => zadane,
		jmeno: () => zadane || vychozi,
		nastav(jmeno) {
			zadane = jmeno.trim();
			if (zadane) pamet.uloz(KLIC_VAULTU, zadane); else pamet.zapomen(KLIC_VAULTU);
			return zadane;
		},
	};
}

/**
 * Výchozí jméno vaultu pro toto zařízení, když ho nasazení dodá v datech pod klíčem vaultDefault: buď jedno jméno, nebo
 * { phone, other } podle druhu zařízení (vault se na telefonu může jmenovat jinak než na počítači). Bez klíče null a platí
 * jméno vaultu z dat; jiný tvar obal vynechá s varováním v konzoli jako u vznik a tags.
 */
export function vychoziVault(data: unknown, telefon: boolean, varuj: (zprava: string) => void = () => {}): string | null {
	const hodnota = data && typeof data === 'object' ? (data as Record<string, unknown>)[KLIC_VYCHOZIHO_VAULTU] : undefined;
	if (hodnota === undefined || hodnota === null) return null;
	const jmeno = typeof hodnota === 'object' ? (hodnota as Record<string, unknown>)[telefon ? 'phone' : 'other'] : hodnota;
	if (typeof jmeno === 'string' && jmeno.trim()) return jmeno.trim();
	varuj('data.vaultDefault is not a name or {phone, other} with a name for this device, the vault name from the data is used');
	return null;
}

/** Telefon = dotykové zařízení s kratší stranou obrazovky pod 600 CSS px (pravidlo dosavadního webu); bez matchMedia ne. */
function jeTelefon(okno: Window): boolean {
	try { return okno.matchMedia('(pointer: coarse)').matches && Math.min(okno.screen.width, okno.screen.height) < 600; } catch { return false; }
}

/**
 * Volitelná pole exportu: vznik (souběžné s nodes) a tags jádru projdou, jen když mají tvar, se kterým počítá; jinak je obal
 * vynechá s varováním v konzoli a mapa běží jako bez nich. Povinný tvar (nodes, links) ověřuje jádro a chybu ukáže samo.
 */
export function pripravData(vstup: unknown, varuj: (zprava: string) => void = () => {}): DataMapy {
	if (!vstup || typeof vstup !== 'object') return vstup as DataMapy;
	const data = { ...(vstup as DataMapy) };
	if (data.vznik !== undefined && !(Array.isArray(data.vznik) && Array.isArray(data.nodes) && data.vznik.length === data.nodes.length)) {
		varuj('data.vznik is not an array aligned with nodes, the history is off');
		delete data.vznik;
	}
	if (data.tags !== undefined && !(Array.isArray(data.tags) && data.tags.every((tag) => tag && typeof tag.key === 'string' && typeof tag.name === 'string' && Array.isArray(tag.notes)))) {
		varuj('data.tags is not a list of {key, name, notes}, tags are off');
		delete data.tags;
	}
	if (data.kostra !== undefined && !(Array.isArray(data.kostra) && data.kostra.length === data.nodes?.length &&
		data.kostra.every(n => n === null || (Number.isSafeInteger(n) && n >= 0)))) {
		varuj('Invalid kostra: shoots disabled');
		delete data.kostra;
	}
	if (data.bezDetailu !== undefined && !(Array.isArray(data.nodes) && platneBezDetailu(data.bezDetailu, data.nodes.length))) {
		varuj('Invalid bezDetailu: automatic detail disabled');
		delete data.bezDetailu;
	}
	return data;
}

interface OtiskDat { sha256: string; generated: string | null; generace: string | null }

export async function nactiData(
	stahni: typeof fetch, adresa: string, varuj?: (zprava: string) => void, ulozOtisk?: (otisk: OtiskDat) => void,
): Promise<DataMapy> {
	const odpoved = await stahni(adresa, { cache: 'no-store' });
	if (!odpoved.ok) throw new ChybaHttp(odpoved.status);
	if (!ulozOtisk) return pripravData(await odpoved.json(), varuj);
	if (!globalThis.crypto?.subtle) throw new Error('SHA-256 requires HTTPS or a loopback origin');
	const bajty = await odpoved.arrayBuffer();
	const digest = await crypto.subtle.digest('SHA-256', bajty);
	const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
	const vstup: unknown = JSON.parse(new TextDecoder().decode(bajty));
	const generated = (vstup as { generated?: unknown } | null)?.generated;
	ulozOtisk({
		sha256,
		generated: typeof generated === 'string' ? generated : null,
		generace: obsahDat(vstup)?.generace ?? null,
	});
	return pripravData(vstup, varuj);
}

/** Důvod neúspěšného načtení v jazyce obalu. Co která odpověď znamená pro oprávnění, je věc nasazení, ne obalu. */
export function duvodChyby(chyba: unknown, texty: TextyWebu): string {
	if (chyba instanceof ChybaHttp) return chyba.stav === 403 ? texty.obal.http403 : chyba.stav === 404 ? texty.obal.http404 : texty.obal.httpJine(chyba.stav);
	return chyba instanceof Error ? chyba.message : String(chyba);
}

/** Soubor obsahu jedné poznámky z generátoru webu (SouborObsahuWeb): text jen na řádcích, na které ukazují pozice. */
export interface SouborObsahu { cesta: string; verze: string; jenNadpisy: boolean; text: string[]; pozice: PoziceMD }

// generace i id souboru jdou do adresy: jen písmena, číslice, podtržítko a pomlčka (generátor dává g<hex> a n<číslo>)
const BEZPECNE_ID = /^[\w-]+$/;

/** Odkaz na obsah v datech mapy, nebo null, když chybí nebo nemá tvar generace + id souboru po uzlech (stejná délka jako nodes). */
function obsahDat(data: unknown): { generace: string; soubory: unknown[] } | null {
	if (!data || typeof data !== 'object') return null;
	const { obsah, nodes } = data as { obsah?: unknown; nodes?: unknown };
	if (!obsah || typeof obsah !== 'object' || !Array.isArray(nodes)) return null;
	const { generace, soubory } = obsah as { generace?: unknown; soubory?: unknown };
	return typeof generace === 'string' && BEZPECNE_ID.test(generace) && Array.isArray(soubory) && soubory.length === nodes.length ? { generace, soubory } : null;
}

function platnyNadpis(h: PoziceMD['headings'][number], radku: number) {
	return h && Number.isInteger(h.line) && h.line >= 0 && h.line < radku && Number.isInteger(h.level)
		&& h.level >= 1 && h.level <= 6 && typeof h.heading === 'string';
}
function platnySoubor(vstup: unknown): vstup is SouborObsahu {
	if (!vstup || typeof vstup !== 'object') return false;
	const { text, jenNadpisy, pozice } = vstup as Partial<SouborObsahu>;
	const p = (pozice && typeof pozice === 'object' ? pozice : {}) as Partial<PoziceMD>;
	return Array.isArray(text) && text.every((radek) => typeof radek === 'string') && typeof jenNadpisy === 'boolean'
		&& Array.isArray(p.headings) && p.headings.every(h => platnyNadpis(h, text.length)) && Array.isArray(p.listItems) && Array.isArray(p.sections) && Array.isArray(p.embeds);
}

type Duvod = 'rust' | 'klik';
interface UlozenyStrom { soubor: SouborObsahu; strom: StromPoznamky; bajty: number }
interface Cekatel {
	duvod: Duvod;
	doruc(strom: StromPoznamky): void;
	selhal(chyba: unknown): void;
	odpoj(): void;
}
interface UlohaStromu {
	klic: string; cesta: string; revize: number; ridic: AbortController;
	cekatele: Set<Cekatel>; spustena: boolean;
}

export function vytvorNacitaniStromu(data: unknown, adresaDat: string, stahni: typeof fetch, texty: TextyObaluWebu) {
	let obsah = obsahDat(data), revize = 0, soubeh = 0, velikost = 0;
	const uzelCesty = new Map<string, number>();
	const maxBajtu = 8_000_000, maxPolozek = 24;
	const lru = new Map<string, UlozenyStrom>();
	const ulohy = new Map<string, UlohaStromu>();
	let pripnute = new Map<string, number>(), cestaPanelu: string | null = null;
	const zruseno = () => new DOMException('Aborted', 'AbortError');

	function nastavData(nova: unknown) {
		const dalsi = obsahDat(nova);
		const zmenaGenerace = obsah?.generace !== dalsi?.generace;
		if (zmenaGenerace) {
			revize++;
			for (const uloha of ulohy.values()) {
				uloha.ridic.abort();
				for (const c of uloha.cekatele) { c.odpoj(); c.selhal(zruseno()); }
				uloha.cekatele.clear();
			}
			ulohy.clear(); lru.clear(); pripnute.clear(); cestaPanelu = null; velikost = 0;
		}
		obsah = dalsi;
		uzelCesty.clear();
		if (obsah) (nova as DataMapy).nodes.forEach((uzel, i) => uzelCesty.set(uzel[4], i));
		return zmenaGenerace;
	}
	function klicPro(cesta: string) {
		const i = uzelCesty.get(cesta), id = i === undefined ? null : obsah?.soubory[i];
		return obsah && typeof id === 'string' && BEZPECNE_ID.test(id) ? obsah.generace + '/' + id : null;
	}
	function precti(klic: string) {
		const polozka = lru.get(klic);
		if (polozka) { lru.delete(klic); lru.set(klic, polozka); }
		return polozka;
	}
	function uloz(klic: string, polozka: UlozenyStrom) {
		// Jediný soubor větší než strop nelze připnout ani udržet pro panel.
		if (polozka.bajty > maxBajtu) throw new Error(texty.obsahVadny);
		let uvolnit = velikost - (lru.get(klic)?.bajty ?? 0) + polozka.bajty - maxBajtu;
		let pocet = lru.size + (lru.has(klic) ? 0 : 1);
		const odebrat: string[] = [];
		for (const [k, stary] of lru) {
			if (pocet <= maxPolozek && uvolnit <= 0) break;
			if (k === klic || stary.strom.cesta === cestaPanelu || pripnute.has(stary.strom.cesta)) continue;
			odebrat.push(k); pocet--; uvolnit -= stary.bajty;
		}
		if (pocet > maxPolozek || uvolnit > 0) throw new Error(texty.obsahPametPlna);
		for (const k of [...odebrat, klic]) {
			velikost -= lru.get(k)?.bajty ?? 0; lru.delete(k);
		}
		lru.set(klic, polozka); velikost += polozka.bajty;
	}
	async function proved(uloha: UlohaStromu) {
		let odpoved: Response;
		try {
			odpoved = await stahni(new URL('obsah/' + uloha.klic + '.json', adresaDat).href, { signal: uloha.ridic.signal });
		} catch { throw new Error(texty.obsahSit); }
		if (!odpoved.ok) throw new Error(odpoved.status === 403 ? texty.obsah403 : odpoved.status === 404 ? texty.obsah404 : texty.obsahJine(odpoved.status));
		const telo = await odpoved.arrayBuffer();
		if (revize !== uloha.revize) throw zruseno();
		if (!uloha.cekatele.size) {
			const novejsi = lru.get(uloha.klic);
			if (novejsi) return novejsi.strom;
		}
		let polozka: UlozenyStrom;
		try {
			const vstup: unknown = JSON.parse(new TextDecoder().decode(telo));
			if (!platnySoubor(vstup)) throw new Error();
			// Jediný rozbor pro strom i čtenáře panelu v LRU.
			const soubor = { ...vstup, pozice: poziceObsahu(vstup) };
			const strom = sestavStrom(soubor.text.join('\n'), soubor.pozice, { cesta: uloha.cesta, jenNadpisy: soubor.jenNadpisy });
			polozka = {soubor, strom, bajty: telo.byteLength};
		} catch { throw new Error(texty.obsahVadny); }
		uloz(uloha.klic, polozka);
		return polozka.strom;
	}
	function pustFrontu() {
		while (soubeh < 2) {
			let dalsi: UlohaStromu | undefined, poradi = Infinity;
			for (const uloha of ulohy.values()) {
				if (uloha.spustena) continue;
				const vzdalenost = pripnute.get(uloha.cesta) ?? Infinity;
				if (!dalsi || vzdalenost < poradi) { dalsi = uloha; poradi = vzdalenost; }
				if ([...uloha.cekatele].some(c => c.duvod === 'klik')) { dalsi = uloha; break; }
			}
			if (!dalsi) return;
			const uloha = dalsi;
			uloha.spustena = true; soubeh++;
			void dorucOdpoved(uloha);
		}
	}
	async function dorucOdpoved(uloha: UlohaStromu) {
		try {
			const strom = await proved(uloha);
			for (const c of uloha.cekatele) { c.odpoj(); c.doruc(strom); }
		} catch (chyba) {
			for (const c of uloha.cekatele) { c.odpoj(); c.selhal(chyba); }
		} finally {
			// Odhlášení a uvolnění místa proběhne před další mikrotaskou čekatele.
			soubeh--;
			if (ulohy.get(uloha.klic) === uloha) ulohy.delete(uloha.klic);
			pustFrontu();
		}
	}
	async function pozadujStrom(cesta: string, duvod: Duvod, signal: AbortSignal): Promise<StromPoznamky> {
		if (signal.aborted) throw zruseno();
		const klic = klicPro(cesta);
		if (!klic) throw new Error(obsah ? texty.obsahChybi : texty.obsahNeni);
		const polozka = precti(klic);
		if (polozka) return polozka.strom;
		const uloha = ulohy.get(klic) ?? {
			klic, cesta, revize, ridic: new AbortController(), cekatele: new Set<Cekatel>(), spustena: false,
		};
		ulohy.set(klic, uloha);
		return new Promise((doruc, selhal) => {
			const odhlas = () => {
				uloha.cekatele.delete(cekatel);
				selhal(zruseno());
				if (uloha.cekatele.size === 0) {
					uloha.ridic.abort();
					ulohy.delete(klic);
				}
			};
			const cekatel: Cekatel = {duvod, doruc, selhal, odpoj: () => signal.removeEventListener('abort', odhlas)};
			uloha.cekatele.add(cekatel);
			signal.addEventListener('abort', odhlas, {once:true});
			pustFrontu();
		});
	}
	nastavData(data);
	return { pozadujStrom, nastavData,
		*stromyVPameti() {
			for (const {strom} of lru.values()) {
				const i = uzelCesty.get(strom.cesta);
				if (i !== undefined) yield [i, strom] as const;
			}
		},
		textNadpisu(cesta: string, uzel: UzelPoznamky) {
			const polozka = lru.get(klicPro(cesta) ?? '');
			return polozka ? nadpisyPanelu(polozka.soubor).get(uzel.radekOd) ?? uzel.text : uzel.text;
		},
		pripniStromy(cesty: string[]) { pripnute = new Map(cesty.map((c,i) => [c,i])); },
		pripniPanel(cesta: string | null) { cestaPanelu = cesta; },
		nactiStrom: (cesta: string) => pozadujStrom(cesta, 'klik', new AbortController().signal),
		soubor: (cesta: string) => precti(klicPro(cesta) ?? '')?.soubor ?? null,
	};
}

/** Náhrada úseku zdroje [od, po): vykreslí se predpona a za ní beze změny zdrojové znaky [vOd, vPo) (popis obrázku, cíl vložení). */
interface Nahrada { od: number; po: number; predpona: string; vOd: number; vPo: number }
/** Zástupný symbol vložení ve vykresleném textu: [od, do) bez mezery za ním. */
type SymbolVlozeni = [number, number];
/**
 * Text po náhradách a mapa hranic: mapa[p] (p = 0..délka zdroje) je poloha ve vykresleném textu. Znaky popisu se mapují na tytéž
 * znaky za symbolem, zbytek konstrukce před popisem na začátek náhrady (před symbol) a za popisem na její konec; mapa neklesá.
 * skryte[p] (p = 0..délka zdroje - 1) = symbol náhrady, když znak p leží v její skryté části (adresa, titulek, závorky), jinak null.
 */
function sNahradami(zdroj: string, nahrady: Nahrada[]): { text: string; mapa: number[]; skryte: (SymbolVlozeni | null)[] } {
	const mapa = new Array<number>(zdroj.length + 1), skryte = new Array<SymbolVlozeni | null>(zdroj.length).fill(null);
	let text = '', i = 0;
	for (const n of nahrady) {
		for (let p = i; p < n.od; p++) mapa[p] = text.length + (p - i);
		text += zdroj.slice(i, n.od);
		const zacatek = text.length, symbol: SymbolVlozeni = [zacatek, zacatek + n.predpona.trimEnd().length];
		text += n.predpona;
		for (let p = n.od; p < n.vOd; p++) { mapa[p] = zacatek; skryte[p] = symbol; }
		for (let p = n.vOd; p < n.vPo; p++) mapa[p] = text.length + (p - n.vOd);
		text += zdroj.slice(n.vOd, n.vPo);
		for (let p = n.vPo; p < n.po; p++) { mapa[p] = text.length; skryte[p] = symbol; }
		i = n.po;
	}
	for (let p = i; p <= zdroj.length; p++) mapa[p] = text.length + (p - i);
	return { text: text + zdroj.slice(i), mapa, skryte };
}
// ![[cíl|alias]] → 🖼/📎 cíl
function vlozeniWiki(radek: string): Nahrada[] {
	const nahrady: Nahrada[] = [];
	for (const nalez of radek.matchAll(VLOZENI_WIKI)) {
		const cil = nalez[1], od = nalez.index ?? 0, vOd = od + 3 + (cil.length - cil.trimStart().length);
		nahrady.push({ od, po: od + nalez[0].length, predpona: `${ikonaPrilohy(cil) === 'obrazek' ? '🖼' : '📎'} `, vOd, vPo: vOd + cil.trim().length });
	}
	return nahrady;
}
// obrázek Markdownu ve všech tvarech: ![popis](adresa), ![popis][odkaz], ![popis][] i ![popis] → 🖼 popis
function vlozeniObrazku(text: string): Nahrada[] {
	const nahrady: Nahrada[] = [];
	let i = 0;
	for (let start = text.indexOf('![', i); start >= 0; start = text.indexOf('![', i)) {
		const zaPopisem = konecPopisu(text, start + 1);
		if (zaPopisem < 0) break;
		const konec = konecObrazku(text, zaPopisem);
		if (konec < 0) { i = zaPopisem + 1; continue; }
		const surovy = text.slice(start + 2, zaPopisem), popis = surovy.trim(), vOd = start + 2 + (surovy.length - surovy.trimStart().length);
		nahrady.push({ od: start, po: konec + 1, predpona: popis ? '🖼 ' : '🖼', vOd, vPo: vOd + popis.length });
		i = konec + 1;
	}
	return nahrady;
}
/**
 * Řádek pro levý panel s mapou zdrojových znaků na vykreslené (ladeni1b k3): vložený obrázek nebo příloha jen jako zástupný symbol
 * s názvem, nikdy adresa ani prvek obrázku (#9); mapa[p] = poloha hranice p zdroje ve vykresleném textu (znakový rozsah věty);
 * skryte[p] = zástupný symbol vložení, ve kterém zdrojový znak p leží ve skryté části (adresa, titulek obrázku), jinak null (k4).
 */
export function zastupneVlozeniSMapou(radek: string, kod?: readonly [number, number][]): { text: string; mapa: number[]; skryte: (SymbolVlozeni | null)[] } {
	// kod = úseky inline kódu ve znacích řádku spočtené nad celým odstavcem (kód přes dva řádky, k3), bez něj jen nad řádkem
	const wiki = sNahradami(radek, mimoKod(vlozeniWiki(radek), radek, kod));
	const obrazky = sNahradami(wiki.text, mimoKod(vlozeniObrazku(wiki.text), wiki.text, kod && kod.map(([od, po]): [number, number] => [wiki.mapa[od], wiki.mapa[po]])));
	const skryte = wiki.skryte.map((s, p): SymbolVlozeni | null => s ? [obrazky.mapa[s[0]], obrazky.mapa[s[1]]] : obrazky.skryte[wiki.mapa[p]] ?? null);
	return { text: obrazky.text, mapa: wiki.mapa.map((p) => obrazky.mapa[p]), skryte };
}
/**
 * Úseky inline kódu [od, po) včetně zpětných apostrofů: stejné párování jako inlineMarkdown (běh ` stejné délky, escapovaný znak
 * kód neotevře). Zápis vložení uvnitř kódu je text, ne vložení (ladeni2 k2).
 */
function useckyKodu(t: string): [number, number][] {
	const usecky: [number, number][] = [];
	for (let i = 0; i < t.length; i++) {
		if (t[i] === '\\' && i + 1 < t.length && MD_INTERPUNKCE.test(t[i + 1])) { i++; continue; }
		if (t[i] !== '`') continue;
		let n = 1;
		while (i + n < t.length && t[i + n] === '`') n++;
		let zaver = -1;
		for (let j = i + n; j < t.length; j++) {
			if (t[j] !== '`') continue;
			let m = 1;
			while (j + m < t.length && t[j + m] === '`') m++;
			if (m === n) { zaver = j; break; }
			j += m - 1;
		}
		if (zaver < 0) { i += n - 1; continue; }
		usecky.push([i, zaver + n]);
		i = zaver + n - 1;
	}
	return usecky;
}
/** Náhrady vložení mimo inline kód textu t (úseky kódu dané, nebo spočtené nad t). */
function mimoKod(nahrady: Nahrada[], t: string, dane?: readonly [number, number][]): Nahrada[] {
	if (!nahrady.length) return nahrady;
	const kod = dane ?? useckyKodu(t);
	return nahrady.filter((n) => !kod.some(([od, po]) => n.od < po && n.po > od));
}
/** Řádek bez náhrad (blok kódu): text doslova, mapa zdrojových sloupců beze změny. */
function doslovne(radek: string): { text: string; mapa: number[]; skryte: (SymbolVlozeni | null)[] } {
	return { text: radek, mapa: Array.from({ length: radek.length + 1 }, (_, p) => p), skryte: new Array<SymbolVlozeni | null>(radek.length).fill(null) };
}
/** SymbolVlozeni vložení, ve kterém leží první skrytý znak zdrojového rozsahu [od, po), nebo null. */
function skrytySymbol(skryte: (SymbolVlozeni | null)[], od: number, po: number): SymbolVlozeni | null {
	for (let p = od; p < po; p++) if (skryte[p]) return skryte[p];
	return null;
}
/** Řádek pro levý panel: vložení zástupně (zastupneVlozeniSMapou bez mapy). */
export function zastupneVlozeni(radek: string): string { return zastupneVlozeniSMapou(radek).text; }

// --- Markdown levého panelu (ladeni2): vykreslený text bez syntaxe, každý neprázdný řádek zdroje = jeden blok panelu ---
// Žádné HTML ze zdroje: blok se staví z textových uzlů a prvků createElement (strong, em, code, s, mark, span). Všechny znaky řádku
// (po zástupných vloženích) v bloku zůstávají a syntaxe (#, **, `, odkaz na adresu …) leží v úsecích md-skryte (CSS display: none),
// takže textContent bloku je řádek se zástupnými vloženími a znakové rozsahy vět z jádra (zastupneVlozeniSMapou) platí beze změny.
const MD_SKRYTE = 1, MD_TUCNE = 2, MD_KURZIVA = 4, MD_KOD = 8, MD_ODKAZ = 16, MD_PRESKRTNUTE = 32, MD_ZVYRAZNENE = 64;
const MD_INTERPUNKCE = /[!-/:-@[-`{-~]/;
/**
 * Blok řádku: třídy prvku, úroveň zanoření (seznam, citace), skrytý začátek [0, skryteDo) a konec [skryteOd, délka) ve znacích zdroje;
 * cislo = vykreslené číslo položky číslovaného seznamu (pořadí v seznamu a úrovni, ne číslo ze zdroje: Markdown 1. 1. 1. = 1. 2. 3.),
 * odstavec = první řádek odstavce, do kterého řádek patří (inline Markdown se rozpoznává nad celým odstavcem, radkyPanelu).
 */
export interface BlokMD { tridy: string[]; uroven: number; skryteDo: number; skryteOd: number; inline: boolean; cislo?: string; odstavec?: number }

/** Sloupec po úvodních mezerách a tabulátorech (tabulátor do násobku 4) a počet těchto znaků. */
function odsazeniMD(radek: string): { sloupec: number; znaku: number } {
	let sloupec = 0, i = 0;
	for (; i < radek.length && (radek[i] === ' ' || radek[i] === '\t'); i++) sloupec = radek[i] === '\t' ? sloupec + 4 - (sloupec % 4) : sloupec + 1;
	return { sloupec, znaku: i };
}
/** Počet znaků úvodního odsazení, které pokryjí nejvýš sloupcu sloupců (prefix kontejneru položky seznamu). */
function znakuOdsazeni(radek: string, sloupcu: number): number {
	let sloupec = 0, i = 0;
	for (; i < radek.length && (radek[i] === ' ' || radek[i] === '\t'); i++) {
		const dalsi = radek[i] === '\t' ? sloupec + 4 - (sloupec % 4) : sloupec + 1;
		if (dalsi > sloupcu) break;
		sloupec = dalsi;
	}
	return i;
}
const CITACE_MD = /^ {0,3}>(?:[ \t]?>)*[ \t]?/, PODTRZENI_MD = /^ {0,3}(=+|-+)[ \t]*$/;
/** Délka prefixu právě n značek citace (každá > s nejvýš třemi mezerami před a jednou za), -1 = řádek jich nemá n (k4: >>> v kódu zůstane). */
function prefixCitace(radek: string, n: number): number {
	let i = 0;
	for (let k = 0; k < n; k++) {
		const m = /^ {0,3}>[ \t]?/.exec(radek.slice(i));
		if (!m) return -1;
		i += m[0].length;
	}
	return i;
}
/** Otevřená položka seznamu: sloupec značky, sloupec obsahu (kontejner bloků uvnitř), poslední číslo a oddělovač (. nebo ), u odrážky znak). */
interface PolozkaMD { sloupec: number; obsah: number; cislo: number | null; oddelovac: string }

/**
 * Bloky všech řádků souboru (null u prázdných): nadpis ATX i setext (podtržení se skryje; s pozicemi parseru podle rozsahu sekce
 * heading, bez nich pravidlem „= nebo - pod odstavcem"), blok kódu mezi ``` / ~~~ i v citaci a v položce seznamu (prefix kontejneru
 * se odečte a skryje, uvnitř bez syntaxe, # tam nadpis není), vodorovná čára, citace (i callout bez [!typ]), odrážky -, *, + s úrovní
 * podle odsazení, úkoly, číslované seznamy (číslo podle pořadí v seznamu), pokračování položky; ostatní odstavec. nadpisy = řádek →
 * úroveň z pozic parseru (stejný zdroj jako strom Note map), sekceNadpisu = řádek nadpisu → poslední řádek jeho sekce; regulární
 * výraz ATX je záloha pro soubor bez nich.
 */
export function blokyMarkdownu(radky: readonly string[], nadpisy: ReadonlyMap<number, number> = new Map(), sekceNadpisu: ReadonlyMap<number, number> = new Map(),
	blokyGeneratoru: ReadonlyMap<number, 'kod' | 'cara'> = new Map(), polozkyGeneratoru?: ReadonlySet<number>): (BlokMD | null)[] {
	const bloky: (BlokMD | null)[] = new Array(radky.length).fill(null);
	// další řádky víceřádkového nadpisu podle sekce parseru (setext: podtržení je poslední řádek sekce)
	const castNadpisu = new Map<number, { uroven: number; podtrzeni: boolean }>();
	for (const [radek, konec] of sekceNadpisu) {
		const uroven = nadpisy.get(radek);
		if (uroven === undefined || !(konec > radek)) continue;
		// podtržení se hodnotí bez prefixu citace (setext v citaci, k3)
		for (let r = radek + 1; r <= Math.min(konec, radky.length - 1); r++) castNadpisu.set(r, { uroven, podtrzeni: r === konec && PODTRZENI_MD.test(radky[r].slice(CITACE_MD.exec(radky[r])?.[0].length ?? 0)) });
	}
	let plot: { znak: string; delka: number; citace: number; odsazeni: number; uroven: number; tridy: string[] } | null = null;
	// odstavec.polozka = odstavec patří položce seznamu (líné pokračování bez odsazení ji nezavře, k3)
	let odstavecNad = -1, odstavec: { zacatek: number; posledni: number; citace: boolean; polozka: boolean } | null = null;
	// seznam = otevřené položky jednoho kontejneru: seznamCitace = úroveň citace, ve které seznam leží (jiná úroveň = jiný seznam, k3)
	const seznam: PolozkaMD[] = [];
	let seznamCitace = 0;
	radky.forEach((radek, r) => {
		const delka = radek.length, blok = (tridy: string[], skryteDo = 0, inline = true, uroven = 0, skryteOd = delka): BlokMD => ({ tridy, uroven, skryteDo, skryteOd, inline });
		// prázdný řádek ukončí citaci, a tím i seznam uvnitř ní
		if (!radek.trim()) { odstavecNad = -1; odstavec = null; if (seznamCitace > 0) { seznam.length = 0; seznamCitace = 0; } return; }
		const predchozi = odstavec;
		odstavec = null;
		if (plot) {
			// kontejner bloku kódu trvá: citace má na řádku značku >, položka seznamu odsazení obsahu; jinak blok kódu končí s ním
			// právě tolik značek citace, kolik jich otevřelo kontejner plotu: další > jsou obsah kódu (>>> print, k4)
			const kontejner = plot.citace ? prefixCitace(radek, plot.citace) : 0;
			const zbytek = kontejner >= 0 ? radek.slice(kontejner) : '';
			if (kontejner >= 0 && (plot.odsazeni === 0 || odsazeniMD(zbytek).sloupec >= plot.odsazeni)) {
				const vnitrek = znakuOdsazeni(zbytek, plot.odsazeni), zaver = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(zbytek.slice(vnitrek));
				if (zaver && zaver[1][0] === plot.znak && zaver[1].length >= plot.delka) { bloky[r] = blok([...plot.tridy, 'plot'], delka, false, plot.uroven); plot = null; }
				else bloky[r] = blok([...plot.tridy, 'kod'], kontejner + vnitrek, false, plot.uroven);
				return;
			}
			plot = null;
		}
		// blok nejvyšší úrovně podle sekce parseru: odsazený kód (doslova, skryté jen 4 sloupce odsazení) a vodorovná čára (k3)
		const zGeneratoru = blokyGeneratoru.get(r);
		if (zGeneratoru) {
			bloky[r] = zGeneratoru === 'kod' ? blok(['kod'], znakuOdsazeni(radek, 4), false) : blok(['cara'], delka, false);
			odstavecNad = -1; seznam.length = 0; seznamCitace = 0; return;
		}
		const cast = castNadpisu.get(r);
		if (cast) {
			// další řádek nadpisu (setext) i v citaci: prefix citace se skryje, podtržení celé (k3)
			const vCitaci = CITACE_MD.exec(radek), prefix = vCitaci ? vCitaci[0].length : 0, urovenC = vCitaci ? (vCitaci[0].match(/>/g) ?? []).length : 0;
			const tridyC = vCitaci ? ['citace'] : [];
			bloky[r] = cast.podtrzeni ? blok([...tridyC, 'podtrzeni'], delka, false, urovenC) : blok([...tridyC, 'nadpis', `h${cast.uroven}`], prefix + odsazeniMD(radek.slice(prefix)).znaku, true, urovenC);
			odstavecNad = -1; seznam.length = 0; seznamCitace = 0; return;
		}
		// citace: jedna nebo více značek >, za nimi případně odrážka, callout [!typ] nebo plot bloku kódu
		const citace = CITACE_MD.exec(radek);
		const zacatek = citace ? citace[0].length : 0, zbytek = radek.slice(zacatek);
		const tridyCitace = citace ? ['citace'] : [], urovenCitace = citace ? (citace[0].match(/>/g) ?? []).length : 0;
		const odsazeni = odsazeniMD(zbytek);
		// seznam patří kontejneru: řádek v jiné úrovni citace začíná jiný seznam (citace odsazená pod obsah položky je uvnitř položky)
		const citaceVPolozce = citace !== null && seznamCitace === 0 && seznam.length > 0 && odsazeniMD(radek).sloupec >= seznam[seznam.length - 1].obsah;
		if (!citaceVPolozce && urovenCitace !== seznamCitace) { seznam.length = 0; seznamCitace = urovenCitace; }
		// plot uvnitř položky seznamu: odečte se odsazení obsahu položky (prefix kontejneru), pak jako na nejvyšší úrovni 0-3 mezery
		const polozka = seznam.length ? seznam[seznam.length - 1] : null, vPolozce = polozka !== null && odsazeni.sloupec >= polozka.obsah;
		const posun = vPolozce ? polozka.obsah : 0, vnitrek = znakuOdsazeni(zbytek, posun);
		const otevreni = /^ {0,3}(`{3,}|~{3,})/.exec(zbytek.slice(vnitrek));
		if (otevreni && !(otevreni[1][0] === '`' && zbytek.slice(vnitrek + otevreni[0].length).includes('`'))) {
			const uroven = (vPolozce ? seznam.length : 0) + urovenCitace;
			plot = { znak: otevreni[1][0], delka: otevreni[1].length, citace: urovenCitace, odsazeni: posun, uroven, tridy: tridyCitace };
			bloky[r] = blok([...tridyCitace, 'plot'], delka, false, uroven);
			if (!citace && !vPolozce) seznam.length = 0;
			odstavecNad = -1; return;
		}
		// odsazený blok kódu v kontejneru (citace, položka seznamu): 4 sloupce za prefixem kontejneru, ne uvnitř odstavce (k3)
		const pokracujeOdstavec = predchozi !== null && predchozi.posledni === r - 1 && predchozi.citace === !!citace;
		if ((citace || vPolozce) && !pokracujeOdstavec && odsazeni.sloupec >= posun + 4) {
			bloky[r] = blok([...tridyCitace, 'kod'], zacatek + znakuOdsazeni(zbytek, posun + 4), false, (vPolozce ? seznam.length : 0) + urovenCitace);
			odstavecNad = -1; return;
		}
		// setextový nadpis bez pozic: = nebo - hned pod odstavcem (stejné pravidlo jako jeOddelovac ve stromu)
		const podtrzeni = PODTRZENI_MD.exec(radek);
		// jen pod existujícím odstavcem: na řádku 0 je odstavecNad -1 = r - 1, ale odstavec nad ním není (- na začátku, k4)
		if (podtrzeni && r > 0 && odstavecNad === r - 1 && bloky[r - 1]) {
			const nad = bloky[r - 1]!, uroven = nadpisy.get(r - 1) ?? (podtrzeni[1][0] === '=' ? 1 : 2);
			nad.tridy = ['nadpis', `h${uroven}`]; delete nad.odstavec;
			bloky[r] = blok(['podtrzeni'], delka, false); odstavecNad = -1; return;
		}
		odstavecNad = -1;
		// čára i v citaci (k3): vzor nad řádkem bez prefixu citace
		if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(zbytek)) { bloky[r] = blok([...tridyCitace, 'cara'], delka, false, urovenCitace); if (!citace) seznam.length = 0; return; }
		const atx = /^ {0,3}(#{1,6})(?:[ \t]+|$)/.exec(zbytek);
		if (atx || nadpisy.has(r)) {
			// nadpis i v citaci: prefix citace se skryje (k3)
			const uroven = nadpisy.get(r) ?? atx![1].length, zaver = atx ? /[ \t]+#+[ \t]*$|^#+[ \t]*$/.exec(zbytek.slice(atx[0].length)) : null;
			bloky[r] = blok([...tridyCitace, 'nadpis', `h${uroven}`], zacatek + (atx ? atx[0].length : odsazeni.znaku), true, urovenCitace, zaver ? zacatek + atx![0].length + zaver.index : delka);
			seznam.length = 0; return;
		}
		// položka jen tam, kde ji vidí parser (pozice.listItems): 2. za odstavcem je jeho pokračování, ne položka (k4)
		const znacka = !polozkyGeneratoru || polozkyGeneratoru.has(r) ? /^([-*+]|\d{1,9}[.)])([ \t]+|$)/.exec(zbytek.slice(odsazeni.znaku)) : null;
		if (znacka) {
			// sourozenec = položka téže úrovně (stejný sloupec značky) těsně nad: číslovaný seznam pokračuje jejím číslem + 1
			let sourozenec: PolozkaMD | null = null;
			while (seznam.length && seznam[seznam.length - 1].sloupec >= odsazeni.sloupec) { const v = seznam.pop()!; sourozenec = v.sloupec === odsazeni.sloupec ? v : null; }
			const uroven = seznam.length, cislo = /\d/.test(znacka[1][0]), oddelovac = cislo ? znacka[1].slice(-1) : znacka[1];
			const poradi = !cislo ? null : sourozenec && sourozenec.cislo !== null && sourozenec.oddelovac === oddelovac ? sourozenec.cislo + 1 : parseInt(znacka[1], 10);
			const zaZnackou = odsazeni.sloupec + znacka[1].length, sloupecTextu = odsazeniMD(' '.repeat(zaZnackou) + znacka[2]).sloupec;
			seznam.push({ sloupec: odsazeni.sloupec, obsah: sloupecTextu - zaZnackou >= 1 && sloupecTextu - zaZnackou <= 4 ? sloupecTextu : zaZnackou + 1, cislo: poradi, oddelovac });
			const poZnacce = zacatek + odsazeni.znaku + znacka[0].length;
			// pět a více sloupců za značkou a text: obsah začíná sloupec za značkou a zbytek je odsazený kód položky (k4)
			if (sloupecTextu - zaZnackou > 4 && radek.slice(poZnacce).trim()) {
				const mezery = znakuOdsazeni(' '.repeat(zaZnackou) + znacka[2], zaZnackou + 5) - zaZnackou;
				bloky[r] = { ...blok([...tridyCitace, cislo ? 'cislovany' : 'odrazka', 'kod'], zacatek + odsazeni.znaku + znacka[1].length + mezery, false, uroven + urovenCitace), ...(poradi !== null ? { cislo: String(poradi) + oddelovac } : {}) };
				odstavecNad = -1; return;
			}
			// plot hned za značkou (10. ```): položka s číslem, blok kódu v jejím obsahu (k3)
			const plotZaZnackou = /^(`{3,}|~{3,})/.exec(radek.slice(poZnacce));
			if (plotZaZnackou && !(plotZaZnackou[1][0] === '`' && radek.slice(poZnacce + plotZaZnackou[0].length).includes('`'))) {
				plot = { znak: plotZaZnackou[1][0], delka: plotZaZnackou[1].length, citace: urovenCitace, odsazeni: seznam[seznam.length - 1].obsah, uroven: seznam.length + urovenCitace, tridy: tridyCitace };
				bloky[r] = { ...blok([...tridyCitace, cislo ? 'cislovany' : 'odrazka'], delka, false, uroven + urovenCitace), ...(poradi !== null ? { cislo: String(poradi) + oddelovac } : {}) };
				odstavecNad = -1; return;
			}
			const ukol = cislo ? null : /^\[([ xX])\][ \t]+/.exec(radek.slice(poZnacce));
			const tridy = [...tridyCitace, cislo ? 'cislovany' : 'odrazka', ...(ukol ? [ukol[1] === ' ' ? 'ukol' : 'hotovo'] : [])];
			// značka zdroje (i číslo) se skryje; číslo položky vykreslí CSS z --md-cislo (textContent bloku zůstává řádkem zdroje)
			bloky[r] = { ...blok(tridy, poZnacce + (ukol ? ukol[0].length : 0), true, uroven + urovenCitace), ...(poradi !== null ? { cislo: `${poradi}${oddelovac}` } : {}), odstavec: r };
			odstavec = { zacatek: r, posledni: r, citace: !!citace, polozka: true };
			return;
		}
		// líné pokračování: řádek bez odsazení těsně pod odstavcem položky patří do položky a seznam nezavře (k3)
		const line = pokracujeOdstavec && predchozi!.polozka && seznam.length > 0;
		if (odsazeni.sloupec === 0 && !citace && !line) seznam.length = 0;
		const callout = citace ? /^\[![\w-]+\][+-]?[ \t]*/.exec(zbytek) : null;
		const pokracovani = seznam.length > 0 && (odsazeni.sloupec > 0 || line);
		// řádek navazuje na odstavec (i líné pokračování položky), pokud těsně nad ním odstavec téhož druhu (v citaci / mimo) skončil
		const zacatekOdstavce = predchozi && predchozi.posledni === r - 1 && predchozi.citace === !!citace && !callout ? predchozi.zacatek : r;
		bloky[r] = { ...blok([...tridyCitace, pokracovani ? 'pokracovani' : 'odstavec'], zacatek + (callout ? callout[0].length : odsazeni.znaku), true, (pokracovani ? seznam.length - 1 : 0) + urovenCitace), odstavec: zacatekOdstavce };
		odstavec = { zacatek: zacatekOdstavce, posledni: r, citace: !!citace, polozka: pokracovani };
		if (!citace && !pokracovani) odstavecNad = r;
	});
	return bloky;
}

/**
 * Příznaky znaků vykresleného textu t v rozsahu [od, po) podle řádkové syntaxe Markdownu: inline kód a escapované znaky mají
 * přednost (uvnitř nic dalšího), pak odkazy [[cíl|alias]], [text](adresa) a <adresa> (vidět jen text nebo alias, bez navigace),
 * ~~přeškrtnuté~~, ==zvýrazněné== a nakonec * / _ zdůraznění zjednodušeným algoritmem oddělovačů CommonMark (_ ne uvnitř slova).
 */
function inlineMarkdown(t: string, od: number, po: number, p: Uint8Array): void {
	const chraneno = new Uint8Array(t.length);
	const skryj = (a: number, b: number) => { for (let i = a; i < b; i++) { p[i] |= MD_SKRYTE; chraneno[i] = 1; } };
	const oznac = (a: number, b: number, priznak: number, chran = false) => { for (let i = a; i < b; i++) { p[i] |= priznak; if (chran) chraneno[i] = 1; } };
	for (let i = od; i < po; i++) {
		if (t[i] === '\\' && i + 1 < po && MD_INTERPUNKCE.test(t[i + 1])) { skryj(i, i + 1); chraneno[i + 1] = 1; i++; continue; }
		if (t[i] !== '`') continue;
		let n = 1;
		while (i + n < po && t[i + n] === '`') n++;
		let zaver = -1;
		for (let j = i + n; j < po; j++) {
			if (t[j] !== '`') continue;
			let m = 1;
			while (j + m < po && t[j + m] === '`') m++;
			if (m === n) { zaver = j; break; }
			j += m - 1;
		}
		if (zaver < 0) { i += n - 1; continue; }
		skryj(i, i + n); oznac(i + n, zaver, MD_KOD, true); skryj(zaver, zaver + n);
		i = zaver + n - 1;
	}
	for (let i = od; i < po; i++) {
		if (chraneno[i]) continue;
		if (t.startsWith('[[', i)) {
			const k = t.indexOf(']]', i + 2);
			if (k > i + 2 && k + 2 <= po) {
				const svislice = t.slice(i + 2, k).indexOf('|');
				skryj(i, i + 2); if (svislice >= 0) skryj(i + 2, i + 3 + svislice);
				oznac(i + 2, k, MD_ODKAZ, true); skryj(k, k + 2); i = k + 1; continue;
			}
		}
		if (t[i] === '[') {
			const z = konecPopisu(t, i), k = z > i && t[z + 1] === '(' ? konecCile(t, z + 1) : -1;
			if (k > 0 && k < po) { skryj(i, i + 1); oznac(i + 1, z, MD_ODKAZ); skryj(z, k + 1); continue; }
		}
		if (t[i] === '<') {
			const auto = /^<(?:https?:\/\/[^\s<>]+|[^\s<>@]+@[^\s<>@]+)>/.exec(t.slice(i, po));
			if (auto) { const k = i + auto[0].length - 1; skryj(i, i + 1); oznac(i + 1, k, MD_ODKAZ, true); skryj(k, k + 1); i = k; }
		}
	}
	for (const [znacka, priznak] of [['~~', MD_PRESKRTNUTE], ['==', MD_ZVYRAZNENE]] as const) {
		let otevreno = -1;
		for (let i = od; i + 1 < po; i++) {
			if (chraneno[i] || chraneno[i + 1] || !t.startsWith(znacka, i)) continue;
			if (otevreno < 0) { if (i + 2 < po && /\S/.test(t[i + 2])) { otevreno = i; i++; } }
			else if (/\S/.test(t[i - 1])) { skryj(otevreno, otevreno + 2); oznac(otevreno + 2, i, priznak); skryj(i, i + 2); otevreno = -1; i++; }
		}
	}
	const zasobnik: { znak: string; pozice: number; delka: number }[] = [];
	const pismeno = (znak: string) => /[\p{L}\p{N}]/u.test(znak);
	for (let i = od; i < po; i++) {
		const znak = t[i];
		if ((znak !== '*' && znak !== '_') || chraneno[i]) continue;
		let delka = 1;
		while (i + delka < po && t[i + delka] === znak && !chraneno[i + delka]) delka++;
		const pred = i > od ? t[i - 1] : ' ', za = i + delka < po ? t[i + delka] : ' ';
		let otvira = /\S/.test(za), zavira = /\S/.test(pred);
		if (znak === '_') { otvira = otvira && !pismeno(pred); zavira = zavira && !pismeno(za); }
		let zbyva = delka, poz = i;
		if (zavira) {
			for (let k = zasobnik.length - 1; k >= 0 && zbyva > 0; k--) {
				const o = zasobnik[k];
				if (o.znak !== znak) continue;
				while (zbyva > 0 && o.delka > 0) {
					const pouzij = zbyva >= 2 && o.delka >= 2 ? 2 : 1, vnitrek = o.pozice + o.delka;
					skryj(vnitrek - pouzij, vnitrek); skryj(poz, poz + pouzij);
					oznac(vnitrek, poz, pouzij === 2 ? MD_TUCNE : MD_KURZIVA);
					o.delka -= pouzij; zbyva -= pouzij; poz += pouzij;
				}
				zasobnik.splice(o.delka === 0 ? k : k + 1);
			}
		}
		if (zbyva > 0 && otvira) zasobnik.push({ znak, pozice: poz, delka: zbyva });
		i += delka - 1;
	}
}

/** Řádek panelu: vykreslený text (zástupná vložení), mapa a skryté části vložení (zastupneVlozeniSMapou) a příznaky Markdownu po znacích. */
export interface RadekPanelu { text: string; mapa: number[]; skryte: (SymbolVlozeni | null)[]; priznaky: Uint8Array }
// základ řádku: blok kódu doslova (vložení ani jiné náhrady, zdrojové sloupce beze změny), jinak se zástupnými vloženími; skrytý
// začátek a konec bloku; [od, po) = viditelná část pro inline Markdown
function zakladRadku(zdroj: string, blok: BlokMD, kod?: readonly [number, number][]): { radek: RadekPanelu; od: number; po: number } {
	const { text, mapa, skryte } = blok.inline ? zastupneVlozeniSMapou(zdroj, kod) : doslovne(zdroj), priznaky = new Uint8Array(text.length);
	const od = mapa[Math.min(blok.skryteDo, zdroj.length)], po = mapa[Math.min(Math.max(blok.skryteOd, blok.skryteDo), zdroj.length)];
	priznaky.fill(MD_SKRYTE, 0, od); priznaky.fill(MD_SKRYTE, po);
	return { radek: { text, mapa, skryte, priznaky }, od, po };
}
/** Jeden řádek panelu (inline Markdown jen nad ním); panel bere radkyPanelu. */
export function radekPanelu(zdroj: string, blok: BlokMD): RadekPanelu {
	const { radek, od, po } = zakladRadku(zdroj, blok);
	if (blok.inline) inlineMarkdown(radek.text, od, po, radek.priznaky);
	return radek;
}
/**
 * Řádky panelu všech bloků: inline Markdown se rozpozná nad celým odstavcem (BlokMD.odstavec) - viditelné části jeho řádků se
 * spojí přes '\n', rozpoznají jednou (tučné nebo kód přes dva řádky) a příznaky se vrátí na řádky; textContent řádku se nemění.
 */
export function radkyPanelu(radky: readonly string[], bloky: readonly (BlokMD | null)[]): Map<number, RadekPanelu> {
	const vysledek = new Map<number, RadekPanelu>(), odstavce = new Map<number, { radek: RadekPanelu; od: number; po: number }[]>();
	// úseky inline kódu ve zdroji: párování ` nad viditelnými částmi celého odstavce (kód přes dva řádky), vrácené na řádky (k3);
	// zápis vložení uvnitř nich zůstane doslova
	const zdrojOdstavcu = new Map<number, { r: number; od: number; po: number }[]>(), kodRadku = new Map<number, [number, number][]>();
	radky.forEach((zdroj, r) => {
		const blok = bloky[r];
		if (!blok || !blok.inline || !zdroj.trim()) return;
		const od = Math.min(blok.skryteDo, zdroj.length), po = Math.min(Math.max(blok.skryteOd, blok.skryteDo), zdroj.length), klic = blok.odstavec ?? r;
		kodRadku.set(r, []);
		const skupina = zdrojOdstavcu.get(klic);
		if (skupina) skupina.push({ r, od, po }); else zdrojOdstavcu.set(klic, [{ r, od, po }]);
	});
	for (const casti of zdrojOdstavcu.values()) {
		const spojeny = casti.map((c) => radky[c.r].slice(c.od, c.po)).join('\n');
		let zaklad = 0;
		for (const c of casti) {
			for (const [a, b] of useckyKodu(spojeny)) {
				const od = Math.max(a, zaklad), po = Math.min(b, zaklad + c.po - c.od);
				if (od < po) kodRadku.get(c.r)!.push([c.od + od - zaklad, c.od + po - zaklad]);
			}
			zaklad += c.po - c.od + 1;
		}
	}
	radky.forEach((zdroj, r) => {
		const blok = bloky[r];
		if (!blok || !zdroj.trim()) return;
		const zaklad = zakladRadku(zdroj, blok, kodRadku.get(r));
		vysledek.set(r, zaklad.radek);
		if (!blok.inline) return;
		const klic = blok.odstavec ?? r, skupina = odstavce.get(klic);
		if (skupina) skupina.push(zaklad); else odstavce.set(klic, [zaklad]);
	});
	for (const casti of odstavce.values()) {
		const spojeny = casti.map((c) => c.radek.text.slice(c.od, c.po)).join('\n'), priznaky = new Uint8Array(spojeny.length);
		inlineMarkdown(spojeny, 0, spojeny.length, priznaky);
		let posun = 0;
		for (const c of casti) {
			for (let i = c.od; i < c.po; i++) c.radek.priznaky[i] |= priznaky[posun + i - c.od];
			posun += c.po - c.od + 1;
		}
	}
	return vysledek;
}
/** Uzly DOM úseku [od, po) řádku: souvislé běhy stejných příznaků jako textový uzel ve vnořených prvcích (nikdy HTML ze zdroje). */
export function uzlyRadku(dokument: Document, radek: RadekPanelu, od: number, po: number): Node[] {
	const uzly: Node[] = [];
	for (let i = Math.max(0, od), konec = Math.min(po, radek.text.length); i < konec;) {
		const f = radek.priznaky[i];
		let j = i + 1;
		while (j < konec && radek.priznaky[j] === f) j++;
		let uzel: Node = dokument.createTextNode(radek.text.slice(i, j));
		const obal = (znacka: 'code' | 'em' | 'strong' | 's' | 'mark' | 'span', trida?: string) => { const prvek = dokument.createElement(znacka); if (trida) prvek.className = trida; prvek.append(uzel); uzel = prvek; };
		if (f & MD_KOD) obal('code');
		if (f & MD_KURZIVA) obal('em');
		if (f & MD_TUCNE) obal('strong');
		if (f & MD_PRESKRTNUTE) obal('s');
		if (f & MD_ZVYRAZNENE) obal('mark');
		if (f & MD_ODKAZ) obal('span', 'md-odkaz');
		if (f & MD_SKRYTE) obal('span', 'md-skryte');
		uzly.push(uzel);
		i = j;
	}
	return uzly;
}
/** Je v úseku [od, po) vykresleného řádku vidět aspoň jeden znak (ne mezera, ne skrytá syntaxe)? */
function viditelnyUsek(radek: RadekPanelu, od: number, po: number): boolean {
	for (let i = od; i < po; i++) if (!(radek.priznaky[i] & MD_SKRYTE) && /\S/.test(radek.text[i])) return true;
	return false;
}

/**
 * Úsek větve v řádcích souboru pro čárku panelu (ladeni1b): nadpis sahá až před další nadpis stejné nebo vyšší úrovně, jinak do
 * konce dokumentu, takže do úseku patří i oddělovač, prázdné řádky a bloky, které strom nenese; ostatní uzly radekOd..radekDo
 * (uzel s potomky). Vrací [od, do] včetně, nebo null u kořene.
 */
export function usekVetve(strom: StromPoznamky, uzel: UzelPoznamky, pocetRadku: number): [number, number] | null {
	if (uzel.druh === 'koren') return null;
	if (uzel.druh !== 'nadpis') return [uzel.radekOd, Math.max(uzel.radekDo, uzel.vlastniDo)];
	let konec = Math.max(pocetRadku - 1, uzel.radekDo, uzel.vlastniDo);
	for (const dalsi of strom.uzly) {
		if (dalsi.druh === 'nadpis' && dalsi.radekOd > uzel.radekOd && dalsi.uroven <= uzel.uroven && dalsi.radekOd - 1 < konec) konec = dalsi.radekOd - 1;
	}
	return [uzel.radekOd, konec];
}

// Mapa a panel čtou stejné exportované nadpisy a stejný rozbor Markdownu.
// Čísla řádků zůstanou platná pro klik na větev i u chybně označeného plného souboru.
const omezeneSoubory = new WeakMap<SouborObsahu, SouborObsahu>();
function souborProNadpisy(zdroj: SouborObsahu) {
	if (zdroj.jenNadpisy) return zdroj;
	const ulozeny = omezeneSoubory.get(zdroj);
	if (ulozeny) return ulozeny;
	const text = new Array<string>(zdroj.text.length).fill('');
	const headings = zdroj.pozice.headings.filter(h => platnyNadpis(h, text.length));
	for (const h of headings) text[h.line] = '#'.repeat(h.level) + ' ' + h.heading;
	const soubor = {...zdroj, jenNadpisy: true, text, pozice: {headings, listItems: [], sections: [], embeds: []}};
	omezeneSoubory.set(zdroj, soubor);
	return soubor;
}

function sekceNadpisuPanelu(soubor: SouborObsahu | null) {
	const sekce = new Map<number, number>();
	for (const s of soubor?.pozice.sections ?? []) if (s?.type === 'heading' && Number.isInteger(s.line) && Number.isInteger(s.endLine)) sekce.set(s.line, s.endLine);
	return sekce;
}

const popiskySouboru = new WeakMap<SouborObsahu, Map<number, string>>();
function nadpisyPanelu(zdroj: SouborObsahu) {
	const soubor = souborProNadpisy(zdroj), ulozene = popiskySouboru.get(soubor);
	if (ulozene) return ulozene;
	const text = soubor.text, headings = soubor.pozice.headings;
	const bloky = blokyMarkdownu(text, new Map(headings.map(h => [h.line, h.level])), sekceNadpisuPanelu(soubor));
	const popisky = new Map<number, string>();
	for (const [i, radek] of radkyPanelu(text, bloky)) {
		let popisek = '';
		for (let j = 0; j < radek.text.length; j++) if (!(radek.priznaky[j] & MD_SKRYTE)) popisek += radek.text[j];
		popisky.set(i, popisek);
	}
	popiskySouboru.set(soubor, popisky);
	return popisky;
}
/** Zásah znaku včetně skryté syntaxe; kurzor prohlížeče vrací nejbližší hranici, ne znak pod klikem. */
function kliknutyZnak(dokument: Document, radek: HTMLElement, x: number, y: number): number | null {
	const caret = dokument.caretPositionFromPoint?.(x, y);
	const starsi = caret ? null : dokument.caretRangeFromPoint?.(x, y);
	const uzel = caret?.offsetNode ?? starsi?.startContainer, offset = caret?.offset ?? starsi?.startOffset;
	const rozsah = dokument.createRange();
	type Vzdalenost = { dy: number; dx: number };
	const porovnej = (a: Vzdalenost, b: Vzdalenost) => a.dy - b.dy || a.dx - b.dx;
	const mereni: { nejblizsi?: { text: Text; i: number; vzdalenost: Vzdalenost } } = {};
	const vzdalenostRozsahu = (text: Text, od: number, doZnaku: number) => {
		rozsah.setStart(text, od);
		rozsah.setEnd(text, doZnaku);
		let nejblizsi: Vzdalenost | null = null;
		for (const b of rozsah.getClientRects()) {
			if (!b.height) continue;
			const v = { dy: Math.max(b.top - y, y - b.bottom, 0), dx: Math.max(b.left - x, x - b.right, 0) };
			if (!nejblizsi || porovnej(v, nejblizsi) < 0) nejblizsi = v;
		}
		return nejblizsi;
	};
	const zmer = (text: Text, i: number) => {
		if (i < 0 || i >= text.length) return;
		const vzdalenost = vzdalenostRozsahu(text, i, i + 1), nejblizsi = mereni.nejblizsi;
		if (vzdalenost && (!nejblizsi || porovnej(vzdalenost, nejblizsi.vzdalenost) < 0)) mereni.nejblizsi = { text, i, vzdalenost };
	};
	if (uzel?.nodeType === 3 && offset !== undefined && radek.contains(uzel) && !uzel.parentElement?.closest('.md-skryte')) {
		zmer(uzel as Text, offset);
		zmer(uzel as Text, offset - 1);
	}
	// V prázdné části zalomeného řádku může prohlížeč vrátit hranici jiného řádku nebo samotný blok.
	const kandidat = mereni.nejblizsi;
	if (!kandidat || kandidat.vzdalenost.dy > 0) {
		const texty = dokument.createTreeWalker(radek, NodeFilter.SHOW_TEXT);
		let nejblizsi: { text: Text; vzdalenost: Vzdalenost } | null = null;
		for (let n = texty.nextNode(); n; n = texty.nextNode()) {
			if (n.parentElement?.closest('.md-skryte')) continue;
			const text = n as Text, vzdalenost = vzdalenostRozsahu(text, 0, text.length);
			if (vzdalenost && (!nejblizsi || porovnej(vzdalenost, nejblizsi.vzdalenost) < 0)) nejblizsi = { text, vzdalenost };
		}
		if (nejblizsi) {
			const { text, vzdalenost } = nejblizsi;
			// Obdélníky podrozsahu dávají dolní mez vzdálenosti. Nejbližší polovinu projdi první,
			// aby ani jediný dlouhý textový uzel nevyžadoval měření každého znaku.
			const hledej = (od: number, doZnaku: number, mez: Vzdalenost | null) => {
				if (!mez || od >= doZnaku) return;
				const pred = mereni.nejblizsi;
				if (pred) {
					const rozdil = porovnej(mez, pred.vzdalenost);
					if (rozdil > 0 || (rozdil === 0 && (pred === kandidat || od >= pred.i))) return;
				}
				if (od + 1 === doZnaku) {
					mereni.nejblizsi = { text, i: od, vzdalenost: mez };
					return;
				}
				const pul = od + Math.floor((doZnaku - od) / 2);
				const leva = vzdalenostRozsahu(text, od, pul), prava = vzdalenostRozsahu(text, pul, doZnaku);
				if (leva && prava && porovnej(prava, leva) < 0) {
					hledej(pul, doZnaku, prava);
					hledej(od, pul, leva);
				} else {
					hledej(od, pul, leva);
					hledej(pul, doZnaku, prava);
				}
			};
			hledej(0, text.length, vzdalenost);
		}
	}
	const zasah = mereni.nejblizsi;
	if (!zasah) return null;
	rozsah.setStart(radek, 0);
	rozsah.setEnd(zasah.text, zasah.i);
	return rozsah.toString().length;
}
function zdrojovyZnak(radek: RadekPanelu, i: number): number {
	// Viditelný popis má přesnou inverzi. Symbol obrázku zastupuje začátek zápisu vložení.
	const j = radek.mapa.findIndex((p, k) => p === i && !radek.skryte[k]);
	if (j >= 0) return j;
	return radek.skryte.findIndex(s => s !== null && s[0] <= i && i <= s[1]);
}
/**
 * Levý panel s textem otevřené poznámky jen ke čtení (B4): neprázdné řádky souboru obsahu, každý jako jeden blok vykresleného
 * Markdownu (blokyMarkdownu, uzlyRadku - textové uzly, žádné HTML ze zdroje, ladeni2), vložení zástupně. Výběr uzlu v mapě zvýrazní jeho řádky (radekOd..vlastniDo), u věty jen její znakový rozsah (znakOd na radekOd až
 * znakDo na radekDo, části řádku jako span přes textContent); svislá čárka vlevo ohraničí celý úsek větve (usekVetve, u věty jen
 * výšku věty) a panel odroluje tak, aby první řádek uzlu byl nahoře (ladeni1); zavření Note map panel skryje a zahodí text.
 */
export function vytvorPanelTextu(dokument: Document, texty: TextyObaluWebu, vyberRadek?: (radek: number, znak: number) => void) {
	const panel = dokument.createElement('aside'), nazev = dokument.createElement('h2'), poznamka = dokument.createElement('p'), telo = dokument.createElement('div');
	panel.className = 'obal-text'; panel.hidden = true; panel.setAttribute('aria-label', texty.panelTextu);
	nazev.className = 'obal-text-nazev';
	poznamka.className = 'obal-text-pozn'; poznamka.textContent = texty.jenNadpisy;
	telo.className = 'obal-text-telo';
	panel.append(nazev, poznamka, telo);
	// čárka úseku větve: jeden prvek přes celou výšku úseku (řádky mají mezi sebou odstupy, stín řádků by se přerušil)
	const carka = dokument.createElement('div');
	carka.className = 'obal-text-carka'; carka.hidden = true; carka.setAttribute('aria-hidden', 'true');
	let radky = new Map<number, HTMLElement>(), surove = new Map<number, string>(), rozbory = new Map<number, RadekPanelu>(), rozdelene: number[] = [];
	let usek: [HTMLElement, HTMLElement] | null = null, strom: StromPoznamky | null = null, pocetRadku = 0;
	if (vyberRadek) {
		let stisk: { id: number; x: number; y: number; scroll: number } | null = null;
		telo.addEventListener('pointerdown', e => {
			stisk = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, scroll: panel.scrollTop } : null;
		});
		telo.addEventListener('pointermove', e => {
			if (stisk?.id === e.pointerId && Math.hypot(e.clientX - stisk.x, e.clientY - stisk.y) > 5) stisk = null;
		});
		telo.addEventListener('pointercancel', () => { stisk = null; });
		panel.addEventListener('scroll', () => { if (stisk && panel.scrollTop !== stisk.scroll) stisk = null; });
		telo.addEventListener('click', e => {
			const pred = stisk;
			stisk = null;
			if (!pred || pred.scroll !== panel.scrollTop || !strom || panel.hidden ||
				Math.hypot(e.clientX - pred.x, e.clientY - pred.y) > 5 || dokument.getSelection()?.isCollapsed === false) return;
			const prvek = (e.target as Element | null)?.closest('.radek');
			if (!prvek || prvek.matches('.cara, .plot, .podtrzeni')) return;
			for (const [r, radek] of radky) {
				if (radek !== prvek) continue;
				const rozbor = rozbory.get(r), i = kliknutyZnak(dokument, radek, e.clientX, e.clientY);
				if (!rozbor || i === null || (rozbor.priznaky[i] & MD_SKRYTE)) return;
				const znak = zdrojovyZnak(rozbor, i);
				if (znak >= 0) vyberRadek(r, znak);
				return;
			}
		});
	}
	const umistiCarku = () => {
		if (!usek) { carka.hidden = true; return; }
		// poloha z obdélníků (span věty je řádkový prvek, offsetTop by u zalomení nesedl); rozdíl k tělu nezávisí na rolování
		const zaklad = telo.getBoundingClientRect().top, od = usek[0].getBoundingClientRect(), po = usek[1].getBoundingClientRect();
		carka.style.top = `${od.top - zaklad}px`;
		carka.style.height = `${Math.max(0, po.bottom - od.top)}px`;
		carka.hidden = false;
	};
	// šířka panelu se mění s oknem (zalomení řádků): čárku přepočítat
	if (typeof ResizeObserver !== 'undefined') new ResizeObserver(umistiCarku).observe(telo);
	// řádek zpět na celý text (po výběru věty)
	const obnov = () => {
		for (const r of rozdelene) { const radek = radky.get(r), rozbor = rozbory.get(r); if (radek && rozbor) radek.replaceChildren(...uzlyRadku(dokument, rozbor, 0, rozbor.text.length)); }
		rozdelene = [];
	};
	// část řádku r ve zdrojových sloupcích od..do jako span (zbytek řádku textové uzly): hranice se převedou mapou na vykreslený
	// řádek, takže věta, která začíná nebo končí v popisu obrázku, zvýrazní jen svou část zástupného textu; když z věty ve
	// vykresleném textu nic nezbyde (věta jen ve skryté části vložení - titulek obrázku, adresa), jen zástupný symbol toho vložení
	// (k4); celý řádek jen tehdy, když rozsah nemá ani viditelný, ani skrytý znak. Úsek věty nese uvnitř formátování Markdownu
	// (uzlyRadku nad týmiž příznaky), skrytá syntaxe v něm zůstává skrytá (ladeni2)
	const castRadku = (r: number, od: number, po: number): HTMLElement | null => {
		const radek = radky.get(r), text = surove.get(r), rozbor = rozbory.get(r);
		if (!radek || text === undefined || !rozbor) return null;
		const omez = (p: number) => Math.max(0, Math.min(p, text.length));
		let z = rozbor.mapa[omez(od)], k = rozbor.mapa[omez(po)];
		if (!viditelnyUsek(rozbor, z, k)) {
			const symbol = skrytySymbol(rozbor.skryte, omez(od), omez(po));
			if (!symbol) { radek.classList.add('vybrany'); return radek; }
			[z, k] = symbol;
		}
		const span = dokument.createElement('span');
		span.className = 'vybrana-cast'; span.append(...uzlyRadku(dokument, rozbor, z, k));
		radek.replaceChildren(...uzlyRadku(dokument, rozbor, 0, z), span, ...uzlyRadku(dokument, rozbor, k, rozbor.text.length));
		rozdelene.push(r);
		return span;
	};
	return {
		prvek: panel,
		nacita(cesta: string): void {
			nazev.textContent = cesta;
			poznamka.hidden = true;
			telo.replaceChildren();
			usek = null; strom = null;
			panel.hidden = false;
		},
		ukaz(novyStrom: StromPoznamky, soubor: SouborObsahu | null): void {
			if (novyStrom.jenNadpisy && soubor) soubor = souborProNadpisy(soubor);
			nazev.textContent = novyStrom.uzly[0]?.text ?? '';
			poznamka.hidden = !novyStrom.jenNadpisy;
			strom = novyStrom; pocetRadku = soubor ? soubor.text.length : 0;
			radky = new Map(); surove = new Map(); rozbory = new Map(); rozdelene = [];
			let nouze = false;
			try {
				let predchozi = -1;
				// úrovně nadpisů ze stejného rozboru jako strom Note map
				const nadpisy = new Map<number, number>();
				for (const n of soubor ? soubor.pozice.headings : []) if (n && Number.isInteger(n.line) && Number.isInteger(n.level)) nadpisy.set(n.line, Math.min(6, Math.max(1, n.level)));
				// rozsah sekce nadpisu: setext nadpis má podtržení na posledním řádku sekce (skryje se, ani doslova, ani jako čára)
				const sekceNadpisu = sekceNadpisuPanelu(soubor);
				const zdroj = soubor ? soubor.text : [];
				// typ a rozsah bloků nejvyšší úrovně ze sekcí parseru (k3): code bez plotu na prvním řádku = odsazený kód, thematicBreak = čára
				const blokyGeneratoru = new Map<number, 'kod' | 'cara'>();
				for (const s of soubor ? soubor.pozice.sections : []) {
					if (!s || !Number.isInteger(s.line) || !Number.isInteger(s.endLine) || s.line < 0 || s.endLine >= zdroj.length || s.endLine < s.line) continue;
					if (s.type === 'thematicBreak') blokyGeneratoru.set(s.line, 'cara');
					else if (s.type === 'code' && !/^ {0,3}(`{3,}|~{3,})/.test(zdroj[s.line])) for (let r = s.line; r <= s.endLine; r++) blokyGeneratoru.set(r, 'kod');
				}
				// řádky položek seznamu z parseru (k4): značka mimo ně je text odstavce
				const polozky = soubor ? new Set<number>() : undefined;
				for (const o of soubor ? soubor.pozice.listItems : []) if (o && Number.isInteger(o.line)) polozky!.add(o.line);
				const bloky = blokyMarkdownu(zdroj, nadpisy, sekceNadpisu, blokyGeneratoru, polozky), rozboryRadku = radkyPanelu(zdroj, bloky);
				zdroj.forEach((text, r) => {
					const blok = bloky[r], rozbor = rozboryRadku.get(r);
					if (!text.trim() || !blok || !rozbor) return;
					const radek = dokument.createElement('div');
					radek.className = ['radek', ...blok.tridy].join(' ');
					if (blok.uroven) radek.style.setProperty('--md-uroven', String(blok.uroven));
					// číslo položky jako řetězec CSS pro ::before (spočtené číslo a oddělovač . nebo ), nic ze zdroje)
					if (blok.cislo) radek.style.setProperty('--md-cislo', JSON.stringify(blok.cislo));
					if (predchozi >= 0 && r > predchozi + 1) radek.classList.add('odstup');
					radek.append(...uzlyRadku(dokument, rozbor, 0, rozbor.text.length));
					radky.set(r, radek); surove.set(r, text); rozbory.set(r, rozbor);
					predchozi = r;
				});
			} catch (chyba) {
				// záchranná síť (k4): vykreslení Markdownu spadlo, panel ukáže neprázdné řádky jako prostý text (textContent), ne prázdno
				nouze = true;
				radky = new Map(); surove = new Map(); rozbory = new Map();
				let pred = -1;
				(soubor ? soubor.text : []).forEach((text, r) => {
					if (typeof text !== 'string' || !text.trim()) return;
					const radek = dokument.createElement('div');
					radek.className = 'radek';
					if (pred >= 0 && r > pred + 1) radek.classList.add('odstup');
					radek.textContent = text;
					radky.set(r, radek); surove.set(r, text); rozbory.set(r, { ...doslovne(text), priznaky: new Uint8Array(text.length) });
					pred = r;
				});
				console.warn('Note map: text panel rendered as plain text', chyba);
			}
			telo.classList.toggle('obal-text-nouze', nouze);
			usek = null; carka.hidden = true;
			telo.replaceChildren(...radky.values(), carka);
			panel.hidden = false;
		},
		vyber(uzel: UzelPoznamky | null, rolovat = true): void {
			const scroll = panel.scrollTop;
			obnov();
			for (const radek of radky.values()) radek.classList.remove('vybrany');
			const rozsah = uzel && strom ? usekVetve(strom, uzel, pocetRadku) : null;
			usek = null;
			if (!uzel || !rozsah) { umistiCarku(); return; }
			let prvni: HTMLElement | null = null, posledni: HTMLElement | null = null;
			if (uzel.druh === 'veta' && uzel.znakOd !== undefined && uzel.znakDo !== undefined) {
				// věta: jen její znaky (dvě věty na jednom řádku se nepřekrývají), čárka jen přes výšku věty
				for (let r = uzel.radekOd; r <= uzel.radekDo; r++) {
					const text = surove.get(r);
					if (text === undefined) continue;
					const cast = castRadku(r, r === uzel.radekOd ? uzel.znakOd : 0, r === uzel.radekDo ? uzel.znakDo : text.length);
					if (cast) { if (!prvni) prvni = cast; posledni = cast; }
				}
			} else {
				for (const [r, radek] of radky) {
					if (r >= uzel.radekOd && r <= uzel.vlastniDo) radek.classList.add('vybrany');
					if (r >= rozsah[0] && r <= rozsah[1]) { if (!prvni) prvni = radek; posledni = radek; }
				}
			}
			usek = prvni && posledni ? [prvni, posledni] : null;
			umistiCarku();
			if (!rolovat) panel.scrollTop = scroll;
			if (!prvni || !rolovat) return;
			// první řádek uzlu nahoru do viditelné oblasti (malé odsazení); na konci dokumentu panel dál nesroluje
			const odsazeni = 8, horni = panel.getBoundingClientRect().top + panel.clientTop;
			panel.scrollTop = Math.max(0, panel.scrollTop + prvni.getBoundingClientRect().top - horni - odsazeni);
		},
		skryj(): void { panel.hidden = true; telo.replaceChildren(); radky = new Map(); surove = new Map(); rozbory = new Map(); rozdelene = []; usek = null; strom = null; carka.hidden = true; },
	};
}

/** Start obalu nad dokumentem z web/index.html (prvky #mapa a #stav). */
export function spustObal(okno: Window & typeof globalThis, adresaSkriptu: string): void {
	const dokument = okno.document;
	const texty = textyWebu(jazykWebu(okno.navigator.language));
	const pamet = vytvorPamet(() => okno.localStorage);
	const kontejner = dokument.getElementById('mapa'), stav = dokument.getElementById('stav');
	if (!kontejner || !stav) throw new Error('web/index.html: #mapa or #stav is missing');
	dokument.documentElement.lang = texty.jazyk;
	dokument.title = texty.obal.titulek;

	let mapa: InstanceMapy | null = null, casovacStavu = 0;
	let otiskDat: OtiskDat | undefined;
	const nepripraveno = { pripraveno: false };
	// harnessy čtou vždy aktuální ladicí getter instance (po chybném startu a nových datech je to jiný objekt)
	Object.defineProperty(okno, 'mozekLadeni', { configurable: true, get: () => {
		if (!mapa) return nepripraveno;
		const ladeni = mapa.ladeni;
		ladeni.otiskDat = otiskDat;
		return ladeni;
	} });

	const ukazStav = (text: string, chyba: boolean, docasne = false) => {
		okno.clearTimeout(casovacStavu);
		stav.textContent = text;
		stav.classList.toggle('chyba', chyba);
		stav.hidden = false;
		if (docasne) casovacStavu = okno.setTimeout(() => { stav.hidden = true; }, UPOZORNENI_MS);
	};

	ukazStav(texty.mapa.nacitam, false);
	const varuj = (zprava: string) => okno.console.warn(zprava);
	const adresaDat = new URL('data.json', adresaSkriptu).href;
	nactiData(okno.fetch.bind(okno), adresaDat, varuj, otisk => { otiskDat = otisk; }).then((data) => {
		const volbaVaultu = vytvorVolbuVaultu(pamet, vychoziVault(data, jeTelefon(okno), varuj) ?? data.vault);
		const nacitani = vytvorNacitaniStromu(data, adresaDat, okno.fetch.bind(okno), texty.obal);
		const panelTextu = vytvorPanelTextu(dokument, texty.obal, (radek, znak) => mapa?.vyberRadek(radek, znak));
		stav.hidden = true;
		mapa = vytvorMapu(kontejner, data, {
			hodnoty: pamet.volby(),
			texty: texty.mapa,
			textyHistorie: texty.historie,
			uloz: (klic, hodnota) => pamet.uloz(klic, hodnota),
			zapomen: (klic) => pamet.zapomen(klic),
			otevri: (cesta) => okno.location.assign(odkazObsidian(volbaVaultu.jmeno(), cesta)),
			upozorni: (zprava) => ukazStav(zprava, false, true),
			textyNoteMap: texty.noteMap,
			jeTelefon: () => jeTelefon(okno),
			castTelefonu: cast => {
				if (cast) panelTextu.prvek.dataset.castTelefonu = cast;
				else delete panelTextu.prvek.dataset.castTelefonu;
				odsadPanelTextu();
			},
			pozadujStrom: nacitani.pozadujStrom,
			stromyVPameti: nacitani.stromyVPameti,
			textNadpisu: nacitani.textNadpisu,
			pripniStromy: nacitani.pripniStromy,
			novaDataStromu: nacitani.nastavData,
			nacitaPoznamku: cesta => { nacitani.pripniPanel(cesta); panelTextu.nacita(cesta); odsadPanelTextu(); },
			otevrenaPoznamka: (strom) => {
				nacitani.pripniPanel(strom?.cesta ?? null);
				if (strom) { panelTextu.ukaz(strom, nacitani.soubor(strom.cesta)); odsadPanelTextu(); } else panelTextu.skryj();
			},
			// záběr Note map vedle panelu textu: na šířce leží vlevo (záběr vpravo od něj, panel výběru je pod ním ve stejném sloupci),
			// na úzké obrazovce přes celou šířku nahoře (záběr pod ním a nad panelem výběru jádra, který tam leží dole přes celou šířku)
			zakrytoNoteMap: vyberZTextu => {
				const panel = panelTextu.prvek.getBoundingClientRect(), plocha = kontejner.getBoundingClientRect();
				const cast = panelTextu.prvek.dataset.castTelefonu;
				if (cast === 'text' || cast === 'map') {
					// I při čtení míří let na místo, kde se po přepnutí ukáže mapa.
					const lista = kontejner.querySelector('.notemap-casti')?.getBoundingClientRect();
					return { nahore: lista ? lista.bottom - plocha.top + MEZERA_PANELU : 0, dole: vyberZTextu ? 0 : zakrytoDole(plocha) };
				}
				if (panelTextu.prvek.hidden || panel.width <= 0 || panel.height <= 0) return null;
				if (!panelNahore(panel, plocha)) {
					const vlevo = panel.right - plocha.left + MEZERA_PANELU;
					return { vlevo };
				}
				return { nahore: panel.bottom - plocha.top + MEZERA_PANELU, dole: vyberZTextu ? 0 : zakrytoDole(plocha) };
			},
			kartaVyberuNoteMap: () => {
				const karta = obdelnikKarty();
				if (!karta) return null;
				const plocha = kontejner.getBoundingClientRect();
				return [karta.left - plocha.left - MEZERA_PANELU, karta.top - plocha.top - MEZERA_PANELU,
					karta.right - plocha.left + MEZERA_PANELU, karta.bottom - plocha.top + MEZERA_PANELU];
			},
			// výška panelu textu napřed: jádro už kartu naplnilo (řádek s textem uzlu ji zvýší), jinak by rolování na uzel narazilo
			// na maximum panelu před zmenšením (ladeni2: vyšší panel textu na tabletu)
			vybranUzelPoznamky: (uzel, zdroj) => { odsadPanelTextu(); panelTextu.vyber(uzel, zdroj !== 'text'); },
		});
		doplnObal(dokument, kontejner, texty, new URL('..', adresaSkriptu).href, volbaVaultu, otiskDat);
		// panel textu leží vlevo nad mapou; spodek drží nad panelem výběru jádra (vlevo dole), jehož výška se mění s výběrem
		const panelVyberu = kontejner.querySelector<HTMLElement>('.mozek-koren .panel');
		// na úzké obrazovce leží panel textu přes celou šířku nahoře a záběr Note map dostane pás pod ním a nad panelem výběru jádra
		const panelNahore = (panel: DOMRect, plocha: DOMRect) => panel.width > plocha.width / 2;
		const obdelnikKarty = () => {
			const karta = panelVyberu && !panelVyberu.hidden ? panelVyberu.getBoundingClientRect() : null;
			return karta && karta.height > 0 && karta.width > 0 ? karta : null;
		};
		const zakrytoDole = (plocha: DOMRect) => {
			const karta = obdelnikKarty();
			return karta ? plocha.bottom - karta.top + MEZERA_PANELU : 0;
		};
		const odsadPanelTextu = () => {
			const ram = panelVyberu && !panelVyberu.hidden ? panelVyberu.getBoundingClientRect() : null;
			panelTextu.prvek.style.setProperty('--obal-text-dole', `${ram && ram.height > 0 ? Math.max(12, okno.innerHeight - ram.top + 8) : 12}px`);
			// na úzké obrazovce omezí výšku panelu textu tak, aby pás pro záběr Note map měl aspoň MIN_PAS_MAPY výšky plochy (a aspoň
			// MIN_PAS_PX); panel přitom drží PANEL_TEXTU_MIN, dokud pás má MIN_PAS_PX, pak ustoupí až na PANEL_TEXTU_NOUZE (CSS min-height
			// bere menší z 80 px a --obal-text-max). Menší pás jádro vyplní záběrem i pod dolní mezí zoomu vaultu.
			const panel = panelTextu.prvek.getBoundingClientRect(), plocha = kontejner.getBoundingClientRect();
			if (!panelTextu.prvek.hidden && panel.height > 0 && panelNahore(panel, plocha)) {
				const dostupne = plocha.bottom - zakrytoDole(plocha) - MEZERA_PANELU - panel.top;
				const pas = Math.max(plocha.height * MIN_PAS_MAPY, MIN_PAS_PX);
				let vyska = Math.min(dostupne - pas, Math.max(okno.innerHeight * STROP_TEXTU_UZKE, dostupne * PODIL_TEXTU_UZKE));
				if (vyska < PANEL_TEXTU_MIN) vyska = Math.max(PANEL_TEXTU_NOUZE, Math.min(PANEL_TEXTU_MIN, dostupne - MIN_PAS_PX));
				panelTextu.prvek.style.setProperty('--obal-text-max', `${Math.floor(vyska)}px`);
			} else panelTextu.prvek.style.removeProperty('--obal-text-max');
		};
		if (panelVyberu && typeof okno.ResizeObserver === 'function') new okno.ResizeObserver(odsadPanelTextu).observe(panelVyberu);
		okno.addEventListener('resize', odsadPanelTextu);
		dokument.addEventListener('keydown', e => {
			if (e.key === 'Escape' && !panelTextu.prvek.hidden && mapa?.ladeni.rezim === '2d' &&
				(e.target === dokument.body || panelTextu.prvek.contains(e.target as Node))) mapa.zavriPoznamku();
		});
		dokument.body.append(panelTextu.prvek);
	}).catch((chyba: unknown) => {
		ukazStav(texty.mapa.nacteniSelhalo(duvodChyby(chyba, texty)), true);
	});
}

/**
 * Prvky hostitele uvnitř DOM jádra: odkaz na přehled a nadpis na začátku lišty, pole se jménem vaultu na konci panelu Nastavení.
 * Mapa musí držet celou plochu stránky (parita rozložení s pluginem), proto obal nemá vlastní pruh nad ní.
 */
function doplnObal(dokument: Document, kontejner: HTMLElement, texty: TextyWebu, adresaPrehledu: string, volba: VolbaVaultu, otisk?: OtiskDat): void {
	const lista = kontejner.querySelector('.mozek-koren .lista'), nastaveni = kontejner.querySelector('.mozek-koren .nastaveni');
	if (lista) {
		const prehled = dokument.createElement('a'), nadpis = dokument.createElement('h1');
		prehled.className = 'obal-prehled'; prehled.href = adresaPrehledu; prehled.textContent = `‹ ${texty.obal.prehled}`;
		prehled.setAttribute('aria-label', texty.obal.prehledPopis);
		nadpis.className = 'obal-nadpis'; nadpis.textContent = texty.obal.nadpis;
		lista.prepend(prehled, nadpis);
	}
	if (nastaveni) {
		const pole = dokument.createElement('label'), vstup = dokument.createElement('input'), napoveda = dokument.createElement('span');
		pole.className = 'pole obal-vault';
		vstup.type = 'text'; vstup.autocomplete = 'off'; vstup.spellcheck = false; vstup.value = volba.zadane(); vstup.placeholder = volba.vychozi;
		napoveda.className = 'napoveda'; napoveda.textContent = texty.obal.jmenoVaultuNapoveda(volba.vychozi);
		vstup.addEventListener('change', () => { vstup.value = volba.nastav(vstup.value); });
		pole.append(texty.obal.jmenoVaultu, vstup, napoveda);
		nastaveni.append(pole);
		if (otisk) {
			const prehled = dokument.createElement('div');
			prehled.className = 'pole obal-otisk-dat';
			prehled.append(texty.obal.otiskDat);
			for (const [klic, hodnota] of Object.entries(otisk)) {
				if (hodnota === null) continue;
				const radek = dokument.createElement('span'), hodnotaPrvku = dokument.createElement('code');
				hodnotaPrvku.dataset.otisk = klic;
				hodnotaPrvku.textContent = hodnota;
				radek.append(`${klic === 'sha256' ? 'SHA-256' : klic === 'generace' ? 'obsah.generace' : klic} `, hodnotaPrvku);
				prehled.append(radek);
			}
			nastaveni.append(prehled);
		}
	}
}

// Start jen v dokumentu (bundle v prohlížeči); testy importují čisté funkce bez něj.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
	spustObal(window, (document.currentScript as HTMLScriptElement | null)?.src || document.baseURI);
}
