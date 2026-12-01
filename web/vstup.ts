// Webový obal mapy (druhý vstup buildu, #18): hostitel sdíleného jádra src/jadro/mapa.ts v prohlížeči. Obal dodává jen to, co
// je věc hostitele: data přes fetch, volby v localStorage, otevření poznámky přes obsidian://, texty podle jazyka prohlížeče
// (#22), stav načítání a chyby HTTP, odkaz na přehled a jméno vaultu. Rozložení, kreslení a ovládání mapy jsou celé v jádru.
// V repu pluginu nesmí být nic o nasazení (cesta na disku, role, seznam složek): adresy se počítají relativně ke skriptu.
import type { DataMapy } from '../src/adapter.ts';
import { jazykWebu, textyWebu, type TextyWebu } from '../src/i18n.ts';
import { vytvorMapu, type InstanceMapy } from '../src/jadro/mapa.ts';

const KLIC_VAULTU = 'mozek.vault';
// Klíč dat, kterým nasazení může dodat výchozí jméno vaultu pro zařízení; export pluginu ani dnešní data ho nemají.
const KLIC_VYCHOZIHO_VAULTU = 'vaultDefault';
const PREDPONA_VOLEB = 'mozek.';
const UPOZORNENI_MS = 5000;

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
	nactiData(okno.fetch.bind(okno), new URL('data.json', adresaSkriptu).href, varuj).then((data) => {
		const volbaVaultu = vytvorVolbuVaultu(pamet, vychoziVault(data, jeTelefon(okno), varuj) ?? data.vault);
		stav.hidden = true;
		mapa = vytvorMapu(kontejner, data, {
			hodnoty: pamet.volby(),
			texty: texty.mapa,
			textyHistorie: texty.historie,
			uloz: (klic, hodnota) => pamet.uloz(klic, hodnota),
			zapomen: (klic) => pamet.zapomen(klic),
			otevri: (cesta) => okno.location.assign(odkazObsidian(volbaVaultu.jmeno(), cesta)),
			upozorni: (zprava) => ukazStav(zprava, false, true),
		});
		doplnObal(dokument, kontejner, texty, new URL('..', adresaSkriptu).href, volbaVaultu);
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
