// Webový obal mapy (druhý vstup buildu, #18): hostitel sdíleného jádra src/jadro/mapa.ts v prohlížeči. Obal dodává jen to, co
// je věc hostitele: data přes fetch, volby v localStorage, otevření poznámky přes obsidian://, texty podle jazyka prohlížeče
// (#22), stav načítání a chyby HTTP, odkaz na přehled a jméno vaultu, pro Note map (B4) strom poznámky ze souboru obsahu a levý panel
// s jejím textem jen ke čtení. Rozložení, kreslení a ovládání mapy jsou celé v jádru.
// V repu pluginu nesmí být nic o nasazení (cesta na disku, role, seznam složek): adresy se počítají relativně ke skriptu.
import { vytvorPrvek } from '../src/dom-prvky.ts';
import type { DataMapy } from '../src/adapter.ts';
import { usekVetve } from '../src/jadro/poznamka/usek.ts';
export { usekVetve };
import { platneBezDetailu } from '../src/jadro/poznamka/rust.ts';
import { jazykWebu, textyWebu, type TextyObaluWebu, type TextyWebu } from '../src/i18n.ts';
import { vytvorMapu, type InstanceMapy } from '../src/jadro/mapa.ts';
import { poziceObsahu } from '../src/jadro/poznamka/parser.ts';
import { sestavStrom, type PoziceMD, type StromPoznamky, type UzelPoznamky } from '../src/jadro/poznamka/strom.ts';

import { nadpisyPanelu, platnyNadpis, vytvorPanelTextu } from '../src/panel-textu.ts';
export { vytvorPanelTextu, zastupneVlozeni, zastupneVlozeniSMapou, blokyMarkdownu, radekPanelu, radkyPanelu, uzlyRadku, type RadekPanelu, type BlokMD } from '../src/panel-textu.ts';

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

type OtiskDat = { sha256: string; generated: string | null; generace: string | null };

export async function nactiData(
	stahni: typeof fetch, adresa: string, varuj?: (zprava: string) => void, ulozOtisk?: (otisk: OtiskDat) => void, okno?: Window,
): Promise<DataMapy> {
	const odpoved = await stahni(adresa, { cache: 'no-store' });
	if (!odpoved.ok) throw new ChybaHttp(odpoved.status);
	if (!ulozOtisk) return pripravData(await odpoved.json(), varuj);
	const { crypto } = okno ?? window;
	if (!crypto?.subtle) throw new Error('SHA-256 requires HTTPS or a loopback origin');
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
		stromyVPameti: function* (this: void) {
			for (const {strom} of lru.values()) {
				const i = uzelCesty.get(strom.cesta);
				if (i !== undefined) yield [i, strom] as const;
			}
		},
		textNadpisu: (cesta: string, uzel: UzelPoznamky) => {
			const polozka = lru.get(klicPro(cesta) ?? '');
			return polozka ? nadpisyPanelu(polozka.soubor).get(uzel.radekOd) ?? uzel.text : uzel.text;
		},
		pripniStromy: (cesty: string[]) => { pripnute = new Map(cesty.map((c,i) => [c,i])); },
		pripniPanel(cesta: string | null) { cestaPanelu = cesta; },
		nactiStrom: (cesta: string) => pozadujStrom(cesta, 'klik', new AbortController().signal),
		soubor: (cesta: string) => precti(klicPro(cesta) ?? '')?.soubor ?? null,
	};
}

/** Start obalu nad dokumentem z web/index.html (prvky #mapa a #stav). */
export function spustObal(okno: typeof window, adresaSkriptu: string): void {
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
	nactiData(okno.fetch.bind(okno), adresaDat, varuj, otisk => { otiskDat = otisk; }, okno).then((data) => {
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
		const prehled = vytvorPrvek(dokument, 'a'), nadpis = vytvorPrvek(dokument, 'h1');
		prehled.className = 'obal-prehled'; prehled.href = adresaPrehledu; prehled.textContent = `‹ ${texty.obal.prehled}`;
		prehled.setAttribute('aria-label', texty.obal.prehledPopis);
		nadpis.className = 'obal-nadpis'; nadpis.textContent = texty.obal.nadpis;
		lista.prepend(prehled, nadpis);
	}
	if (nastaveni) {
		const pole = vytvorPrvek(dokument, 'label'), vstup = vytvorPrvek(dokument, 'input'), napoveda = vytvorPrvek(dokument, 'span');
		pole.className = 'pole obal-vault';
		vstup.type = 'text'; vstup.autocomplete = 'off'; vstup.spellcheck = false; vstup.value = volba.zadane(); vstup.placeholder = volba.vychozi;
		napoveda.className = 'napoveda'; napoveda.textContent = texty.obal.jmenoVaultuNapoveda(volba.vychozi);
		vstup.addEventListener('change', () => { vstup.value = volba.nastav(vstup.value); });
		pole.append(texty.obal.jmenoVaultu, vstup, napoveda);
		nastaveni.append(pole);
		if (otisk) {
			const prehled = vytvorPrvek(dokument, 'div');
			prehled.className = 'pole obal-otisk-dat';
			prehled.append(texty.obal.otiskDat);
			for (const [klic, hodnota] of Object.entries(otisk)) {
				if (hodnota === null) continue;
				const radek = vytvorPrvek(dokument, 'span'), hodnotaPrvku = vytvorPrvek(dokument, 'code');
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
