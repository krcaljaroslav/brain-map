// Webový obal mapy (druhý vstup buildu, #18): hostitel sdíleného jádra src/jadro/mapa.ts v prohlížeči. Obal dodává jen to, co
// je věc hostitele: data přes fetch, volby v localStorage, otevření poznámky přes obsidian://, texty podle jazyka prohlížeče
// (#22), stav načítání a chyby HTTP, odkaz na přehled a jméno vaultu, pro Note map (B4) strom poznámky ze souboru obsahu a levý panel
// s jejím textem jen ke čtení. Rozložení, kreslení a ovládání mapy jsou celé v jádru.
// V repu pluginu nesmí být nic o nasazení (cesta na disku, role, seznam složek): adresy se počítají relativně ke skriptu.
import type { DataMapy } from '../src/adapter.ts';
import { jazykWebu, textyWebu, type TextyObaluWebu, type TextyWebu } from '../src/i18n.ts';
import { vytvorMapu, type InstanceMapy } from '../src/jadro/mapa.ts';
import { ikonaPrilohy, sestavStrom, type PoziceMD, type StromPoznamky, type UzelPoznamky } from '../src/jadro/poznamka/strom.ts';

const KLIC_VAULTU = 'mozek.vault';
// Klíč dat, kterým nasazení může dodat výchozí jméno vaultu pro zařízení; export pluginu ani dnešní data ho nemají.
const KLIC_VYCHOZIHO_VAULTU = 'vaultDefault';
const PREDPONA_VOLEB = 'mozek.';
const UPOZORNENI_MS = 5000;
// odstup záběru Note map od panelu s textem poznámky (CSS px)
const MEZERA_PANELU = 8;
// na úzké obrazovce nechá panel textu pod sebou (nad panelem výběru jádra) aspoň tuto část výšky plochy pro záběr Note map
const MIN_PAS_MAPY = 0.25;
// panel textu má běžně aspoň PANEL_TEXTU_MIN px (min-height v CSS); když by s ní pás pro záběr neměl ani MIN_PAS_PX (nízká plocha,
// vysoký panel výběru), panel ustoupí až na PANEL_TEXTU_NOUZE (název a řádek textu), aby pás vznikl; pod tím jádro bere celou osu
const PANEL_TEXTU_MIN = 80, PANEL_TEXTU_NOUZE = 36, MIN_PAS_PX = 48;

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
					const klic = sklad.key(i), hodnota = klic?.startsWith(PREDPONA_VOLEB) ? sklad.getItem(klic) : null;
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
	return data;
}

export async function nactiData(stahni: typeof fetch, adresa: string, varuj?: (zprava: string) => void): Promise<DataMapy> {
	const odpoved = await stahni(adresa, { cache: 'no-store' });
	if (!odpoved.ok) throw new ChybaHttp(odpoved.status);
	return pripravData(await odpoved.json(), varuj);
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
		&& Array.isArray(p.headings) && Array.isArray(p.listItems) && Array.isArray(p.sections) && Array.isArray(p.embeds);
}

/**
 * Načítání stromu poznámky pro Note map (B4): soubor obsahu se stáhne až na vyžádání (tlačítko Note map, #16), vždy z generace,
 * kterou uvádí právě načtený data.json (starší generace server maže až po přepnutí). Chyba = Error s hláškou obalu, jádro ji ukáže
 * přes upozorni a mapa běží dál. Co z poznámky na web smí (allowlist, sken tajemství), rozhodl generátor; obal respektuje jenNadpisy.
 */
export function vytvorNacitaniStromu(data: unknown, adresaDat: string, stahni: typeof fetch, texty: TextyObaluWebu) {
	const obsah = obsahDat(data);
	const uzelCesty = new Map<string, number>();
	if (obsah) (data as DataMapy).nodes.forEach((uzel, i) => uzelCesty.set(uzel[4], i));
	const nactene = new Map<string, SouborObsahu>();
	return {
		async nactiStrom(cesta: string): Promise<StromPoznamky> {
			if (!obsah) throw new Error(texty.obsahNeni);
			const i = uzelCesty.get(cesta), id = i === undefined ? null : obsah.soubory[i];
			if (typeof id !== 'string' || !BEZPECNE_ID.test(id)) throw new Error(texty.obsahChybi);
			let odpoved: Response;
			try { odpoved = await stahni(new URL(`obsah/${obsah.generace}/${id}.json`, adresaDat).href); } catch { throw new Error(texty.obsahSit); }
			if (!odpoved.ok) throw new Error(odpoved.status === 403 ? texty.obsah403 : odpoved.status === 404 ? texty.obsah404 : texty.obsahJine(odpoved.status));
			let soubor: unknown, strom: StromPoznamky;
			try {
				soubor = await odpoved.json();
				if (!platnySoubor(soubor)) throw new Error('soubor obsahu nemá tvar SouborObsahuWeb');
				strom = sestavStrom(soubor.text.join('\n'), soubor.pozice, { cesta, jenNadpisy: soubor.jenNadpisy });
			} catch { throw new Error(texty.obsahVadny); }
			nactene.set(cesta, soubor);
			return strom;
		},
		/** Poslední načtený soubor obsahu poznámky (text pro levý panel), null = zatím nenačten. */
		soubor: (cesta: string): SouborObsahu | null => nactene.get(cesta) ?? null,
	};
}

const VLOZENI_WIKI = /!\[\[([^\]|#]*)(?:[#|][^\]]*)?\]\]/g;
/** Index ']', který uzavírá '[' na indexu od (vnořené hranaté závorky se párují, '\' escapuje znak); -1 = neuzavřeno. */
function konecPopisu(radek: string, od: number): number {
	let hloubka = 0;
	for (let i = od; i < radek.length; i++) {
		if (radek[i] === '\\') i++;
		else if (radek[i] === '[') hloubka++;
		else if (radek[i] === ']' && --hloubka === 0) return i;
	}
	return -1;
}
/**
 * Index ')', který uzavírá cíl obrázku od '(' na indexu od: adresa v <lomených závorkách>, vyvážené kulaté závorky v adrese
 * (diagram(v2).png) a titulek v uvozovkách za mezerou (escapovaný znak v titulku ho neukončí); -1 = neuzavřeno (Markdown z toho
 * obrázek neudělá).
 */
function konecCile(radek: string, od: number): number {
	let i = od + 1;
	while (radek[i] === ' ') i++;
	if (radek[i] === '<') { const k = radek.indexOf('>', i); if (k < 0) return -1; i = k + 1; }
	for (let hloubka = 1; i < radek.length; i++) {
		const znak = radek[i];
		if (znak === '\\') i++;
		else if ((znak === '"' || znak === "'") && /\s/.test(radek[i - 1])) {
			let k = i + 1;
			while (k < radek.length && radek[k] !== znak) k += radek[k] === '\\' ? 2 : 1;
			if (k >= radek.length) return -1;
			i = k;
		}
		else if (znak === '(') hloubka++;
		else if (znak === ')' && --hloubka === 0) return i;
	}
	return -1;
}
/**
 * Řádek pro levý panel: vložený obrázek nebo příloha jen jako zástupný symbol s názvem, nikdy adresa ani prvek obrázku (#9).
 * Obrázek Markdownu ve všech tvarech: ![popis](adresa), ![popis][odkaz], ![popis][] i ![popis] → 🖼 popis.
 */
export function zastupneVlozeni(radek: string): string {
	const text = radek.replace(VLOZENI_WIKI, (_, cil: string) => `${ikonaPrilohy(cil) === 'obrazek' ? '🖼' : '📎'} ${cil.trim()}`);
	let vysledek = '', i = 0;
	for (let start = text.indexOf('![', i); start >= 0; start = text.indexOf('![', i)) {
		const zaPopisem = konecPopisu(text, start + 1);
		if (zaPopisem < 0) break;
		let konec = zaPopisem;
		if (text[zaPopisem + 1] === '(') konec = konecCile(text, zaPopisem + 1);
		else if (text[zaPopisem + 1] === '[') { const k = text.indexOf(']', zaPopisem + 2); if (k >= 0) konec = k; }
		if (konec < 0) { vysledek += text.slice(i, zaPopisem + 1); i = zaPopisem + 1; continue; }
		const popis = text.slice(start + 2, zaPopisem).trim();
		vysledek += text.slice(i, start) + (popis ? `🖼 ${popis}` : '🖼');
		i = konec + 1;
	}
	return vysledek + text.slice(i);
}

/**
 * Levý panel s textem otevřené poznámky jen ke čtení (B4): neprázdné řádky souboru obsahu, každý přes textContent, vložení
 * zástupně. Výběr uzlu v mapě zvýrazní jeho řádky (radekOd..vlastniDo); zavření Note map panel skryje a zahodí text.
 */
export function vytvorPanelTextu(dokument: Document, texty: TextyObaluWebu) {
	const panel = dokument.createElement('aside'), nazev = dokument.createElement('h2'), poznamka = dokument.createElement('p'), telo = dokument.createElement('div');
	panel.className = 'obal-text'; panel.hidden = true; panel.setAttribute('aria-label', texty.panelTextu);
	nazev.className = 'obal-text-nazev';
	poznamka.className = 'obal-text-pozn'; poznamka.textContent = texty.jenNadpisy;
	telo.className = 'obal-text-telo';
	panel.append(nazev, poznamka, telo);
	let radky = new Map<number, HTMLElement>();
	return {
		prvek: panel,
		ukaz(strom: StromPoznamky, soubor: SouborObsahu | null): void {
			nazev.textContent = strom.uzly[0]?.text ?? '';
			poznamka.hidden = !strom.jenNadpisy;
			radky = new Map();
			let predchozi = -1;
			(soubor ? soubor.text : []).forEach((text, r) => {
				if (!text.trim()) return;
				const radek = dokument.createElement('div');
				radek.className = /^ {0,3}#{1,6}\s/.test(text) ? 'radek nadpis' : 'radek';
				if (predchozi >= 0 && r > predchozi + 1) radek.classList.add('odstup');
				radek.textContent = zastupneVlozeni(text);
				radky.set(r, radek);
				predchozi = r;
			});
			telo.replaceChildren(...radky.values());
			panel.hidden = false;
		},
		vyber(uzel: UzelPoznamky | null): void {
			let prvni: HTMLElement | null = null;
			for (const [r, radek] of radky) {
				const vybrany = uzel !== null && uzel.druh !== 'koren' && r >= uzel.radekOd && r <= uzel.vlastniDo;
				radek.classList.toggle('vybrany', vybrany);
				if (vybrany && !prvni) prvni = radek;
			}
			prvni?.scrollIntoView({ block: 'nearest' });
		},
		skryj(): void { panel.hidden = true; telo.replaceChildren(); radky = new Map(); },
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
	const nepripraveno = { pripraveno: false };
	// harnessy čtou vždy aktuální ladicí getter instance (po chybném startu a nových datech je to jiný objekt)
	Object.defineProperty(okno, 'mozekLadeni', { configurable: true, get: () => (mapa ? mapa.ladeni : nepripraveno) });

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
	nactiData(okno.fetch.bind(okno), adresaDat, varuj).then((data) => {
		const volbaVaultu = vytvorVolbuVaultu(pamet, vychoziVault(data, jeTelefon(okno), varuj) ?? data.vault);
		const nacitani = vytvorNacitaniStromu(data, adresaDat, okno.fetch.bind(okno), texty.obal);
		const panelTextu = vytvorPanelTextu(dokument, texty.obal);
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
			nactiStrom: (cesta) => nacitani.nactiStrom(cesta),
			otevrenaPoznamka: (strom) => {
				if (strom) { panelTextu.ukaz(strom, nacitani.soubor(strom.cesta)); odsadPanelTextu(); } else panelTextu.skryj();
			},
			// záběr Note map vedle panelu textu: na šířce leží vlevo (záběr vpravo od něj, panel výběru je pod ním ve stejném sloupci),
			// na úzké obrazovce přes celou šířku nahoře (záběr pod ním a nad panelem výběru jádra, který tam leží dole přes celou šířku)
			zakrytoNoteMap: () => {
				const panel = panelTextu.prvek.getBoundingClientRect(), plocha = kontejner.getBoundingClientRect();
				if (panelTextu.prvek.hidden || panel.width <= 0 || panel.height <= 0) return null;
				if (!panelNahore(panel, plocha)) return { vlevo: panel.right - plocha.left + MEZERA_PANELU };
				return { nahore: panel.bottom - plocha.top + MEZERA_PANELU, dole: zakrytoDole(plocha) };
			},
			vybranUzelPoznamky: (uzel) => { panelTextu.vyber(uzel); odsadPanelTextu(); },
		});
		doplnObal(dokument, kontejner, texty, new URL('..', adresaSkriptu).href, volbaVaultu);
		// panel textu leží vlevo nad mapou; spodek drží nad panelem výběru jádra (vlevo dole), jehož výška se mění s výběrem
		const panelVyberu = kontejner.querySelector<HTMLElement>('.mozek-koren .panel');
		// na úzké obrazovce leží panel textu přes celou šířku nahoře a záběr Note map dostane pás pod ním a nad panelem výběru jádra
		const panelNahore = (panel: DOMRect, plocha: DOMRect) => panel.width > plocha.width / 2;
		const zakrytoDole = (plocha: DOMRect) => {
			const vyber = panelVyberu && !panelVyberu.hidden ? panelVyberu.getBoundingClientRect() : null;
			return vyber && vyber.height > 0 ? plocha.bottom - vyber.top + MEZERA_PANELU : 0;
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
				let vyska = dostupne - Math.max(plocha.height * MIN_PAS_MAPY, MIN_PAS_PX);
				if (vyska < PANEL_TEXTU_MIN) vyska = Math.max(PANEL_TEXTU_NOUZE, Math.min(PANEL_TEXTU_MIN, dostupne - MIN_PAS_PX));
				panelTextu.prvek.style.setProperty('--obal-text-max', `${Math.floor(vyska)}px`);
			} else panelTextu.prvek.style.removeProperty('--obal-text-max');
		};
		if (panelVyberu && typeof okno.ResizeObserver === 'function') new okno.ResizeObserver(odsadPanelTextu).observe(panelVyberu);
		okno.addEventListener('resize', odsadPanelTextu);
		dokument.body.append(panelTextu.prvek);
	}).catch((chyba: unknown) => {
		ukazStav(texty.mapa.nacteniSelhalo(duvodChyby(chyba, texty)), true);
	});
}

/**
 * Prvky hostitele uvnitř DOM jádra: odkaz na přehled a nadpis na začátku lišty, pole se jménem vaultu na konci panelu Nastavení.
 * Mapa musí držet celou plochu stránky (parita rozložení s pluginem), proto obal nemá vlastní pruh nad ní.
 */
function doplnObal(dokument: Document, kontejner: HTMLElement, texty: TextyWebu, adresaPrehledu: string, volba: VolbaVaultu): void {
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
	}
}

// Start jen v dokumentu (bundle v prohlížeči); testy importují čisté funkce bez něj.
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
	spustObal(window, (document.currentScript as HTMLScriptElement | null)?.src || document.baseURI);
}
