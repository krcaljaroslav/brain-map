import { hlavniUroven } from './rust.ts';
// Strom poznámky pro Note map (revize 0.3.0, B1): čistá funkce nad textem souboru a pozicemi ve tvaru podmnožiny
// CachedMetadata Obsidianu. Jediná funkce stromu pro plugin (pozice z metadataCache) i web (pozice z generátoru).
// Řádky a sloupce jsou 0-based jako Loc Obsidianu. Modul neimportuje obsidian a nedrží stav na úrovni modulu.

export interface NadpisMD { level: number; heading: string; line: number }
/** parent = řádek rodičovské odrážky, nebo záporný řádek první odrážky seznamu (ListItemCache.parent); endLine smí i nemusí zahrnovat vnořené položky. */
export interface OdrazkaMD { line: number; endLine: number; parent: number; task?: string }
export interface SekceMD { type: string; line: number; endLine: number }
export interface VlozeniMD { link: string; line: number }
export interface PoziceMD { headings: NadpisMD[]; listItems: OdrazkaMD[]; sections: SekceMD[]; embeds: VlozeniMD[] }

export type DruhUzlu = 'koren' | 'nadpis' | 'odrazka' | 'odstavec' | 'veta' | 'blok' | 'priloha';
export interface UzelPoznamky {
	/** index v StromPoznamky.uzly */
	id: number;
	/** id rodiče, kořen má -1 */
	rodic: number;
	druh: DruhUzlu;
	/** nadpis 1-6, odrážka hloubka vnoření od 1, ostatní 0 */
	uroven: number;
	/** doslovný úsek souboru (u kořene název poznámky), zkrácení končí „…" */
	text: string;
	/** řádky větve: radekOd první řádek uzlu, radekDo poslední řádek včetně potomků, které strom nese (blok pro přesun v 0.3.1) */
	radekOd: number;
	radekDo: number;
	/** poslední řádek vlastního textu: text uzlu leží v řádcích radekOd..vlastniDo (D2); u kořene poslední řádek souboru */
	vlastniDo: number;
	/** jen věta: sloupec začátku na radekOd a sloupec za koncem na radekDo */
	znakOd?: number;
	znakDo?: number;
	/** Příloha je jediný obsah svého zdrojového řádku. */
	samostatnaPriloha?: true;
	/** pořadí hlavní větve, před prvním hlavním nadpisem -1 */
	vetev: number;
	ikona?: string;
	/** jen plugin, strom ho neplní */
	obrazek?: string;
}
/**
 * Datová hláška stromu (rozšíření Data models dev-briefu): strom nese jen kód a čísla, lokalizovaný text skládá hostitel ze slovníku.
 * kod 'strop-uzlu': uzlu = počet uzlů včetně vět před vypnutím, strop = platný strop (volby.stropUzlu, výchozí 3 000).
 * Nad stropem strom vynechá věty; strukturální uzly zůstávají všechny, takže uzly.length může strop přesahovat i bez vět.
 */
export interface HlaskaStromu { kod: 'strop-uzlu'; uzlu: number; strop: number }
export interface StromPoznamky { cesta: string; verze: string; jenNadpisy: boolean; uzly: UzelPoznamky[]; hlaska?: HlaskaStromu }
export interface VolbyStromu { cesta: string; jenNadpisy?: boolean; stropUzlu?: number; maxZnaku?: number }

interface Zdroj { text: string; zacatky: number[] }
interface Rozpracovany {
	druh: DruhUzlu; uroven: number; text: string; posun: number; radekOd: number; radekDo: number;
	znakOd?: number; znakDo?: number; samostatnaPriloha?: true; vetev: number; ikona?: string; deti: Rozpracovany[];
}
type Zaznam =
	| { radek: number; nadpis: NadpisMD }
	| { radek: number; odrazka: OdrazkaMD; radekDo: number }
	| { radek: number; sekce: SekceMD; druh: 'odstavec' | 'blok' }
	| { radek: number; vlozeni: VlozeniMD }
	| Pokracovani;
/** text odrážky za jejím vnořeným seznamem: řádky radek..radekDo, vlastnik = řádek odrážky, které patří (-1 = žádné, text jde pod nadpis) */
interface Pokracovani { radek: number; vlastnik: number; radekDo: number }
interface Stavba {
	zdroj: Zdroj; koren: Rozpracovany; nadpisy: Rozpracovany[]; odrazkaNaRadku: Map<number, Rozpracovany>;
	vlastnikRadku: Map<number, Rozpracovany>; pocetHlavnich: number; hlavniUroven: number; uzlu: number; vet: number;
}

export function sestavStrom(text: string, pozice: PoziceMD, volby: VolbyStromu): StromPoznamky {
	const strop = volby.stropUzlu ?? 3000;   // P: ~odhad z dev-briefu, doladí měření D11
	const maxZnaku = volby.maxZnaku ?? 200;   // P: ~odhad, délku zkrácení plán neurčuje
	const jenNadpisy = volby.jenNadpisy === true;
	const zdroj = rozdelNaRadky(text);
	const koren = novyUzel('koren', 0, nazevPoznamky(volby.cesta), 0, 0, zdroj.zacatky.length - 1, -1);
	const zaznamy = seradZaznamy(zdroj, pozice, jenNadpisy);
	const hlavni = hlavniUroven(zaznamy.flatMap(z => 'nadpis' in z ? [z.nadpis] : []));
	const stavba: Stavba = { zdroj, koren, nadpisy: [], odrazkaNaRadku: new Map(), vlastnikRadku: new Map(), pocetHlavnich: 0, hlavniUroven: hlavni, uzlu: 1, vet: 0 };
	const sekceNadpisu = new Map<number, number>();   // setext nadpis má dva řádky, konec nese sekce heading
	for (const sekce of pozice.sections) if (sekce.type === 'heading') sekceNadpisu.set(sekce.line, sekce.endLine);
	for (const zaznam of zaznamy) {
		if ('nadpis' in zaznam) vlozNadpis(stavba, zaznam.nadpis, sekceNadpisu.get(zaznam.radek) ?? zaznam.radek);
		else if ('odrazka' in zaznam) vlozOdrazku(stavba, zaznam.odrazka, zaznam.radekDo);
		else if ('sekce' in zaznam) vlozSekci(stavba, zaznam.sekce, zaznam.druh);
		else if ('vlozeni' in zaznam) vlozPrilohu(stavba, zaznam.vlozeni);
		else vlozPokracovani(stavba, zaznam);
	}
	// strop se měří na všech uzlech, i když poznámka žádnou větu nemá; vypínají se jen věty
	const nadStropem = stavba.uzlu + stavba.vet > strop;
	const strom: StromPoznamky = { cesta: volby.cesta, verze: otiskTextu(text), jenNadpisy, uzly: zplosti(koren, nadStropem, maxZnaku) };
	if (nadStropem) strom.hlaska = { kod: 'strop-uzlu', uzlu: stavba.uzlu + stavba.vet, strop };
	return strom;
}

// --- pořadí a filtr vstupu ---
function druhSekce(typ: string): 'odstavec' | 'blok' | null {
	if (typ === 'paragraph') return 'odstavec';
	// nadpisy a odrážky nesou vlastní pole pozic, frontmatter se vynechává, oddělovač nemá obsah
	if (typ === 'heading' || typ === 'list' || typ === 'yaml' || typ === 'thematicBreak') return null;
	return 'blok';
}

function seradZaznamy(zdroj: Zdroj, pozice: PoziceMD, jenNadpisy: boolean): Zaznam[] {
	// blok (kód, tabulka, callout, citace…) je jeden uzel a frontmatter žádný: nadpis ani odrážka uvnitř uzel nedostane
	const radkyBloku = new Set<number>();
	for (const sekce of pozice.sections) {
		if (druhSekce(sekce.type) === 'blok' || sekce.type === 'yaml') for (let radek = sekce.line; radek <= sekce.endLine; radek++) radkyBloku.add(radek);
	}
	const zaznamy: Zaznam[] = [];
	for (const nadpis of pozice.headings) if (!radkyBloku.has(nadpis.line)) zaznamy.push({ radek: nadpis.line, nadpis });
	if (!jenNadpisy) {
		const odrazky = pozice.listItems.filter((odrazka) => !radkyBloku.has(odrazka.line)).sort((a, b) => a.line - b.line);
		// vlastní řádky položky končí před další položkou, i kdyby endLine zdroje zahrnoval vnořené
		const zlomNaRadku = new Set(pozice.sections.filter(s => s.type === 'thematicBreak').map(s => s.line));
		const konce = odrazky.map((odrazka, i) => {
			const dalsi = odrazky[i + 1];
			const konec = Math.min(odrazka.endLine, dalsi ? dalsi.line - 1 : odrazka.endLine);
			// I dlouhý endLine může zahrnovat zlom. Text za ním patří samostatnému odstavci.
			const obsah = sloupecObsahu(radekTextu(zdroj, odrazka.line));
			for (let r = odrazka.line + 1; r <= Math.min(konec, zdroj.zacatky.length - 1); r++) {
				const text = radekTextu(zdroj, r);
				if (radkyBloku.has(r)) continue;
				const odsazeni = sloupecOdsazeni(text);
				if (zlomNaRadku.has(r) || (odsazeni - obsah < 4 && jeOddelovac(text,
					odsazeni >= obsah && radekTextu(zdroj, r - 1).trim() !== ''))) return r - 1;
			}
			return Math.max(odrazka.line, konec);
		});
		odrazky.forEach((odrazka, i) => zaznamy.push({ radek: odrazka.line, odrazka, radekDo: konce[i] }));
		for (const pokracovani of pokracovaniOdrazek(zdroj, pozice, odrazky, konce, radkyBloku)) zaznamy.push(pokracovani);
		for (const sekce of pozice.sections) {
			const druh = druhSekce(sekce.type);
			if (druh) zaznamy.push({ radek: sekce.line, sekce, druh });
		}
		for (const vlozeni of pozice.embeds) zaznamy.push({ radek: vlozeni.line, vlozeni });
	}
	// stabilní řazení: na stejném řádku zůstane příloha za uzlem, který ji nese
	return zaznamy.sort((a, b) => a.radek - b.radek);
}

// Volný řádek za vnořeným seznamem může patřit jen dosud otevřené položce. Nová položka,
// tematický zlom i začátek dalšího odstavce mohou zásobník zkrátit. Líné pokračování jej nemění.
function pokracovaniOdrazek(zdroj: Zdroj, pozice: PoziceMD, odrazky: OdrazkaMD[], konce: number[], radkyBloku: Set<number>): Pokracovani[] {
	const posledni = zdroj.zacatky.length - 1;
	const seznamy = pozice.sections.filter((sekce) => sekce.type === 'list').sort((a, b) => a.line - b.line);
	const volne = new Set<number>();
	for (const rozsahy of [odrazky, seznamy]) {
		let pokryto = -1;
		for (const { line, endLine } of rozsahy) {
			for (let radek = Math.max(line, pokryto + 1, 0); radek <= Math.min(endLine, posledni); radek++) volne.add(radek);
			pokryto = Math.max(pokryto, endLine);
		}
	}
	odrazky.forEach((odrazka, i) => { for (let radek = odrazka.line; radek <= Math.min(konce[i], posledni); radek++) volne.delete(radek); });
	const radky = [...volne].filter((radek) => !radkyBloku.has(radek) && radekTextu(zdroj, radek).trim() !== '').sort((a, b) => a - b);
	const nalezy: Pokracovani[] = [];
	if (!radky.length) return nalezy;
	const oddelovace = new Set(pozice.sections.filter(s => s.type === 'thematicBreak').map(s => s.line));
	const otevrene: Array<{ polozka: OdrazkaMD; sloupec: number }> = [];
	let i = 0, s = 0;
	for (const radek of radky) {
		while (s < seznamy.length && seznamy[s].endLine < radek) s++;
		const seznam = seznamy[s];
		while (i < odrazky.length && odrazky[i].line < radek) {
			const polozka = odrazky[i++];
			const text = radekTextu(zdroj, polozka.line);
			while (otevrene.length) {
				const rodic = otevrene[otevrene.length - 1];
				if (rodic.polozka.line === polozka.parent && !Object.is(polozka.parent, -0)
					&& (polozka.parent !== 0 || sloupecOdsazeni(text) >= rodic.sloupec)) break;
				otevrene.pop();
			}
			otevrene.push({ polozka, sloupec: sloupecObsahu(text) });
		}
		if (i === 0) continue;
		const vSeznamu = seznam && seznam.line <= radek && odrazky[i - 1].line >= seznam.line;
		if (!vSeznamu && !otevrene.some(({ polozka }) => polozka.endLine >= radek)) continue;

		const text = radekTextu(zdroj, radek);
		const odsazeni = sloupecOdsazeni(text);
		let hloubka = otevrene.length;
		while (hloubka && otevrene[hloubka - 1].sloupec > odsazeni) hloubka--;
		const sloupec = hloubka ? otevrene[hloubka - 1].sloupec : 0;
		const odstavec = nalezy[nalezy.length - 1];
		const vlastnik = hloubka ? otevrene[hloubka - 1].polozka.line : -1;
		const navazuje = odstavec && odstavec.radekDo === radek - 1;
		const podtrzeni = navazuje ? odstavec.vlastnik === vlastnik : konce[i - 1] === radek - 1 && odrazky[i - 1].line === vlastnik;
		if (oddelovace.has(radek) || (odsazeni - sloupec < 4 && jeOddelovac(text, podtrzeni))) {
			otevrene.length = hloubka;
			continue;
		}
		if (navazuje) {
			odstavec.radekDo = radek;
			continue;
		}
		// Líný řádek může navazovat i přímo na vlastní text odrážky.
		if (!hloubka && konce[i - 1] === radek - 1) hloubka = otevrene.length;
		otevrene.length = hloubka;
		nalezy.push({ radek, radekDo: radek, vlastnik: hloubka ? otevrene[hloubka - 1].polozka.line : -1 });
	}
	return nalezy;
}

// --- stavba ---
function novyUzel(druh: DruhUzlu, uroven: number, text: string, posun: number, radekOd: number, radekDo: number, vetev: number): Rozpracovany {
	return { druh, uroven, text, posun, radekOd, radekDo, vetev, deti: [] };
}

function pripoj(stavba: Stavba, rodic: Rozpracovany, uzel: Rozpracovany) {
	rodic.deti.push(uzel);
	stavba.uzlu++;
	for (let radek = uzel.radekOd; radek <= uzel.radekDo; radek++) if (!stavba.vlastnikRadku.has(radek)) stavba.vlastnikRadku.set(radek, uzel);
}

function podNadpisem(stavba: Stavba): Rozpracovany {
	return stavba.nadpisy[stavba.nadpisy.length - 1] ?? stavba.koren;
}

function vlozNadpis(stavba: Stavba, nadpis: NadpisMD, konecSekce: number) {
	const { nadpisy } = stavba;
	// přeskočená úroveň se nedoplňuje: rodič je nejbližší předchozí nadpis nižší úrovně
	while (nadpisy.length && nadpisy[nadpisy.length - 1].uroven >= nadpis.level) nadpisy.pop();
	const rodic = podNadpisem(stavba);
	const uzel = novyUzel('nadpis', nadpis.level, nadpis.heading, 0, nadpis.line, Math.max(nadpis.line, konecSekce), nadpis.level === stavba.hlavniUroven ? stavba.pocetHlavnich++ : rodic.vetev);
	const ikona = piktogram(nadpis.heading);
	if (ikona) uzel.ikona = ikona;
	pripoj(stavba, rodic, uzel);
	nadpisy.push(uzel);
}

function rodicovskaOdrazka(stavba: Stavba, odrazka: OdrazkaMD): Rozpracovany | undefined {
	// seznam od řádku 0: kořenová položka má parent -0 (přímo z metadataCache zápornou nulu poznáme)
	if (odrazka.parent < 0 || Object.is(odrazka.parent, -0) || odrazka.parent >= odrazka.line) return undefined;
	const nad = stavba.odrazkaNaRadku.get(odrazka.parent);
	// po JSON je z -0 nula stejně jako u potomka položky na řádku 0: potomek začíná nejdřív ve sloupci obsahu rodiče (CommonMark),
	// takže „- První" a „ - Druhá" jsou sourozenci
	if (nad && odrazka.parent === 0 && sloupecOdsazeni(radekTextu(stavba.zdroj, odrazka.line)) < sloupecObsahu(radekTextu(stavba.zdroj, 0))) return undefined;
	return nad;
}

function vlozOdrazku(stavba: Stavba, odrazka: OdrazkaMD, radekDo: number) {
	const nad = rodicovskaOdrazka(stavba, odrazka);
	const rodic = nad ?? podNadpisem(stavba);
	const znacka = delkaZnacky(radekTextu(stavba.zdroj, odrazka.line), odrazka.task !== undefined);
	const { text, posun } = usek(stavba.zdroj, odrazka.line, radekDo, znacka);
	const uzel = novyUzel('odrazka', nad ? nad.uroven + 1 : 1, text, posun, odrazka.line, radekDo, rodic.vetev);
	if (odrazka.task !== undefined) uzel.ikona = odrazka.task === ' ' ? 'ukol' : 'ukol-hotovo';
	pripoj(stavba, rodic, uzel);
	if (!stavba.odrazkaNaRadku.has(odrazka.line)) stavba.odrazkaNaRadku.set(odrazka.line, uzel);
	pridejVety(stavba, uzel);
}

function vlozSekci(stavba: Stavba, sekce: SekceMD, druh: 'odstavec' | 'blok') {
	const rodic = podNadpisem(stavba);
	const { text, posun } = usek(stavba.zdroj, sekce.line, sekce.endLine, 0);
	const uzel = novyUzel(druh, 0, text, posun, sekce.line, sekce.endLine, rodic.vetev);
	if (druh === 'blok') uzel.ikona = ikonaBloku(sekce.type);
	pripoj(stavba, rodic, uzel);
	if (druh === 'odstavec') pridejVety(stavba, uzel);
}

function vlozPokracovani(stavba: Stavba, pokracovani: Pokracovani) {
	const rodic = stavba.odrazkaNaRadku.get(pokracovani.vlastnik) ?? podNadpisem(stavba);
	const { text, posun } = usek(stavba.zdroj, pokracovani.radek, pokracovani.radekDo, 0);
	const uzel = novyUzel('odstavec', 0, text, posun, pokracovani.radek, pokracovani.radekDo, rodic.vetev);
	pripoj(stavba, rodic, uzel);
	pridejVety(stavba, uzel);
}

export const VLOZENI_WIKI = /!\[\[([^\]|#]*)(?:[#|][^\]]*)?\]\]/g;
/** Index ']', který uzavírá '[' na indexu od (vnořené hranaté závorky se párují, '\' escapuje znak); -1 = neuzavřeno. */
export function konecPopisu(radek: string, od: number): number {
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
export function konecCile(radek: string, od: number): number {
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

// Koncová závorka zápisu po již přečteném popisu. Neuzavřený cíl v kulatých závorkách není obrázek.
export function konecObrazku(text: string, zaPopisem: number): number {
	if (text[zaPopisem + 1] === '(') return konecCile(text, zaPopisem + 1);
	if (text[zaPopisem + 1] === '[') {
		const konec = text.indexOf(']', zaPopisem + 2);
		if (konec >= 0) return konec;
	}
	return zaPopisem;
}

function vlozPrilohu(stavba: Stavba, vlozeni: VlozeniMD) {
	const rodic = stavba.vlastnikRadku.get(vlozeni.line) ?? podNadpisem(stavba);
	const uzel = novyUzel('priloha', 0, vlozeni.link, 0, vlozeni.line, vlozeni.line, rodic.vetev);
	const radek = radekTextu(stavba.zdroj, vlozeni.line), zapis = radek.trim();
	const wiki = zapis.startsWith('![[') ? zapis.match(VLOZENI_WIKI)?.[0] : undefined;
	const zaPopisem = zapis.startsWith('![') && !zapis.startsWith('![[') ? konecPopisu(zapis, 1) : -1;
	if (wiki === zapis || (zaPopisem >= 0 && konecObrazku(zapis, zaPopisem) === zapis.length - 1)) uzel.samostatnaPriloha = true;
	uzel.ikona = ikonaPrilohy(vlozeni.link);
	pripoj(stavba, rodic, uzel);
}

function pridejVety(stavba: Stavba, uzel: Rozpracovany) {
	const hranice = rozdelNaVety(uzel.text);
	if (hranice.length < 2) return;   // jediná věta by jen zdvojila text rodiče
	for (const [od, dop] of hranice) {
		const zacatek = poloha(stavba.zdroj, uzel.posun + od), konec = poloha(stavba.zdroj, uzel.posun + dop);
		const veta = novyUzel('veta', 0, uzel.text.slice(od, dop), uzel.posun + od, zacatek.radek, konec.radek, uzel.vetev);
		veta.znakOd = zacatek.znak;
		veta.znakDo = konec.znak;
		uzel.deti.push(veta);
	}
	stavba.vet += hranice.length;
}

function zplosti(koren: Rozpracovany, bezVet: boolean, maxZnaku: number): UzelPoznamky[] {
	const uzly: UzelPoznamky[] = [];
	const zasobnik: Array<{ uzel: Rozpracovany; rodic: number }> = [{ uzel: koren, rodic: -1 }];
	for (let dalsi = zasobnik.pop(); dalsi; dalsi = zasobnik.pop()) {
		const { uzel, rodic } = dalsi;
		if (bezVet && uzel.druh === 'veta') continue;
		const id = uzly.length;
		const hotovy: UzelPoznamky = { id, rodic, druh: uzel.druh, uroven: uzel.uroven, text: zkrat(uzel.text, maxZnaku), radekOd: uzel.radekOd, radekDo: uzel.radekDo, vlastniDo: uzel.radekDo, vetev: uzel.vetev };
		if (uzel.znakOd !== undefined && uzel.znakDo !== undefined) { hotovy.znakOd = uzel.znakOd; hotovy.znakDo = uzel.znakDo; }
		if (uzel.ikona) hotovy.ikona = uzel.ikona;
		if (uzel.samostatnaPriloha) hotovy.samostatnaPriloha = true;
		uzly.push(hotovy);
		for (let i = uzel.deti.length - 1; i >= 0; i--) zasobnik.push({ uzel: uzel.deti[i], rodic: id });
	}
	// radekDo nese i potomky: v preorderu leží potomek za rodičem, zpětný průchod dotáhne konec větve až ke kořeni
	for (let i = uzly.length - 1; i > 0; i--) {
		const rodic = uzly[uzly[i].rodic];
		if (uzly[i].radekDo > rodic.radekDo) rodic.radekDo = uzly[i].radekDo;
	}
	return uzly;
}

// --- text a pozice ---
function rozdelNaRadky(text: string): Zdroj {
	const zacatky = [0];
	for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) zacatky.push(i + 1);
	return { text, zacatky };
}

function konecRadku(zdroj: Zdroj, radek: number): number {
	return radek + 1 < zdroj.zacatky.length ? zdroj.zacatky[radek + 1] - 1 : zdroj.text.length;
}

function radekTextu(zdroj: Zdroj, radek: number): string {
	return radek >= 0 && radek < zdroj.zacatky.length ? zdroj.text.slice(zdroj.zacatky[radek], konecRadku(zdroj, radek)) : '';
}

/** Doslovný úsek řádků radekOd..radekDo od sloupce odsazeni, bez okrajových mezer; posun = pozice úseku v textu. */
function usek(zdroj: Zdroj, radekOd: number, radekDo: number, odsazeni: number): { text: string; posun: number } {
	if (radekOd < 0 || radekOd >= zdroj.zacatky.length) return { text: '', posun: zdroj.text.length };
	const od = zdroj.zacatky[radekOd] + odsazeni;
	const surovy = zdroj.text.slice(od, konecRadku(zdroj, Math.min(radekDo, zdroj.zacatky.length - 1)));
	const bezZacatku = surovy.trimStart();
	return { text: bezZacatku.trimEnd(), posun: od + surovy.length - bezZacatku.length };
}

function poloha(zdroj: Zdroj, posun: number): { radek: number; znak: number } {
	let dole = 0, nahore = zdroj.zacatky.length - 1;
	while (dole < nahore) {
		const stred = (dole + nahore + 1) >> 1;
		if (zdroj.zacatky[stred] <= posun) dole = stred; else nahore = stred - 1;
	}
	return { radek: dole, znak: posun - zdroj.zacatky[dole] };
}

// sloupce podle CommonMark: tabulátor skáče na nejbližší násobek 4
function posunSloupce(sloupec: number, znak: string): number {
	return znak === '\t' ? sloupec + 4 - (sloupec % 4) : sloupec + 1;
}

function sloupecOdsazeni(radek: string): number {
	let sloupec = 0;
	for (let i = 0; i < radek.length && (radek[i] === ' ' || radek[i] === '\t'); i++) sloupec = posunSloupce(sloupec, radek[i]);
	return sloupec;
}

/** Sloupec, kde začíná obsah položky seznamu: odsazení + značka + 1-4 sloupce mezer; prázdná položka a 5+ mezer = značka + 1. */
function sloupecObsahu(radek: string): number {
	const znacka = /^[ \t]*(?:[-*+]|\d+[.)])/.exec(radek);
	if (!znacka) return sloupecOdsazeni(radek);
	let sloupec = 0;
	for (const znak of znacka[0]) sloupec = posunSloupce(sloupec, znak);
	const zaZnackou = sloupec;
	let i = znacka[0].length;
	for (; i < radek.length && (radek[i] === ' ' || radek[i] === '\t'); i++) sloupec = posunSloupce(sloupec, radek[i]);
	const prazdna = i >= radek.length || radek[i] === '\r';
	return prazdna || sloupec - zaZnackou > 4 ? zaZnackou + 1 : sloupec;
}

/** Tematický zlom CommonMark: tři a víc stejných znaků -, * nebo _ na řádku, mezi nimi nejvýš mezery. */
function jeOddelovac(radek: string, navazujeNaText: boolean): boolean {
	// Souvislé pomlčky hned pod textem stejného bloku jsou podtržení setextového nadpisu.
	if (navazujeNaText && /^[ \t]*-+[ \t]*\r?$/.test(radek)) return false;
	return /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*\r?$/.test(radek);
}

function delkaZnacky(radek: string, ukol: boolean): number {
	const znacka = /^\s*(?:[-*+]|\d+[.)])(?:\s+|$)/.exec(radek);
	if (!znacka) return 0;
	const zaskrtavatko = ukol ? /^\[.\](?:\s+|$)/.exec(radek.slice(znacka[0].length)) : null;
	return znacka[0].length + (zaskrtavatko ? zaskrtavatko[0].length : 0);
}

function zkrat(text: string, maxZnaku: number): string {
	if (text.length <= maxZnaku) return text;
	const kod = text.charCodeAt(maxZnaku - 1);
	// znak mimo BMP se nepůlí
	return text.slice(0, kod >= 0xd800 && kod <= 0xdbff ? maxZnaku - 1 : maxZnaku).trimEnd() + '…';
}

function nazevPoznamky(cesta: string): string {
	const jmeno = cesta.slice(cesta.lastIndexOf('/') + 1);
	return jmeno.toLowerCase().endsWith('.md') ? jmeno.slice(0, -3) : jmeno;
}

// 64bitový otisk (cyrb53 bez ořezu) s délkou textu: zámek verze pro zápis v 0.3.1, ne kryptografie
function otiskTextu(text: string): string {
	let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
	for (let i = 0; i < text.length; i++) {
		const kod = text.charCodeAt(i);
		h1 = Math.imul(h1 ^ kod, 2654435761);
		h2 = Math.imul(h2 ^ kod, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return `${text.length.toString(16)}-${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

// --- ikony (#21) ---
function piktogram(nadpis: string): string | undefined {
	// emoji (i složené přes ZWJ) nebo zkratka ikony :jmeno: na začátku nadpisu
	const nalez = /^(?:\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*|:[a-z0-9_+-]+:)/iu.exec(nadpis);
	return nalez ? nalez[0] : undefined;
}

function ikonaBloku(typ: string): string {
	switch (typ) {
		case 'code': return 'kod';
		case 'table': return 'tabulka';
		case 'callout': return 'callout';
		case 'blockquote': return 'citace';
		default: return 'blok';
	}
}

/** Druh vložení podle přípony cíle (obrazek, pdf, zvuk, video, poznamka, soubor); web podle něj volí zástupný symbol v panelu. */
export function ikonaPrilohy(odkaz: string): string {
	const cil = odkaz.split(/[#|]/)[0].toLowerCase();
	const pripona = /\.([a-z0-9]{1,5})$/.exec(cil)?.[1] ?? '';
	// vložená poznámka se píše bez přípony; tečka uvnitř názvu („Zápis 30.11") příponu nedělá
	if (!/[a-z]/.test(pripona)) return 'poznamka';
	switch (pripona) {
		case 'md': return 'poznamka';
		case 'png': case 'jpg': case 'jpeg': case 'gif': case 'webp': case 'svg': case 'bmp': case 'avif': return 'obrazek';
		case 'pdf': return 'pdf';
		case 'mp3': case 'wav': case 'm4a': case 'ogg': case 'flac': case '3gp': return 'zvuk';
		case 'mp4': case 'webm': case 'mov': case 'mkv': case 'ogv': return 'video';
		default: return 'soubor';
	}
}

// --- věty (#21: dělení podle interpunkce, výjimky jsou upřesnění B1) ---
/** Hranice vět [od, do) v textu bez okrajových mezer; deterministicky, bez modelu. */
function rozdelNaVety(text: string): Array<[number, number]> {
	const vety: Array<[number, number]> = [];
	const chranene = chraneneUseky(text);
	const konce = /[.!?…]+[)\]"'“”’»«›‹*_]*\s+/gu;   // lomené uvozovky zavírají oběma směry (»česky« i «francouzsky»)
	let od = 0, k = 0;
	for (let nalez = konce.exec(text); nalez; nalez = konce.exec(text)) {
		const tecka = nalez.index, dalsi = konce.lastIndex;
		while (k < chranene.length && chranene[k][1] <= tecka) k++;
		if (k < chranene.length && chranene[k][0] <= tecka) continue;
		if (!jeHraniceVety(text, tecka, dalsi)) continue;
		vety.push([od, tecka + nalez[0].trimEnd().length]);
		od = dalsi;
	}
	if (od < text.length) vety.push([od, text.length]);
	return vety;
}

// uvnitř `kódu` a [[odkazu]] se nedělí
function chraneneUseky(text: string): Array<[number, number]> {
	const useky: Array<[number, number]> = [];
	const vzor = /`[^`\n]*`|\[\[[^\]\n]*\]\]/g;
	for (let nalez = vzor.exec(text); nalez; nalez = vzor.exec(text)) useky.push([nalez.index, vzor.lastIndex]);
	return useky;
}

function jeHraniceVety(text: string, tecka: number, dalsi: number): boolean {
	let i = dalsi;
	while (i < text.length && /[„“"'‚‘»«›‹([*_]/.test(text[i])) i++;   // uvozovky, závorky a zvýraznění před prvním slovem
	const znak = i < text.length ? String.fromCodePoint(text.codePointAt(i) ?? 0) : '';
	if (/\p{Ll}/u.test(znak)) return false;   // věta nezačíná malým písmenem
	if (text[tecka] !== '.' || /[.!?…]/.test(text[tecka + 1] ?? '')) return true;   // „!", „?", „…" a „..." nejsou zkratka ani číslovka
	const zacatek = zacatekSlova(text, tecka);
	const slovo = text.slice(zacatek, tecka);
	if (/^\p{N}+$/u.test(slovo)) {
		if (jeTeckaData(text, zacatek, tecka, dalsi)) return false;   // datum drží pohromadě i před velkým písmenem („30. 11. Praha")
		return /[\p{Lu}\p{N}]/u.test(znak);   // mimo datum začíná větu velké písmeno nebo číslice („je jich 30. 40 už odjelo")
	}
	// jedno písmeno: malé je zkratka („č.", „e.g."), velké iniciála před příjmením („J. Král"), ledaže něco označuje („verze A.")
	if (slovo.length === 1) return /\p{Lu}/u.test(slovo) && jeOznaceniPismenem(text, zacatek, i);
	return !jeZkratka(slovo.toLowerCase());
}

function zacatekSlova(text: string, konec: number): number {
	let zacatek = konec;
	while (zacatek > 0 && /[\p{L}\p{N}]/u.test(text[zacatek - 1])) zacatek--;
	return zacatek;
}

// Tečka uvnitř data „D. M." (den 1-31, měsíc 1-12, i s rokem za ním): za dnem ani za měsícem věta nekončí. Věta, která datem
// bez roku končí, proto zůstane spojená s následující. Datum uvnitř delší citované promluvy
// může promluvu ukončit. Uvozovky těsně kolem samotného data jeho chování nemění.
function jeTeckaData(text: string, zacatek: number, tecka: number, dalsi: number): boolean {
	const cislo = text.slice(zacatek, tecka);
	if (!/^\d{1,2}$/.test(cislo)) return false;
	const zaUvozovkou = /["'“”’»«›‹]/.test(text.slice(tecka + 1, dalsi));
	const hodnota = Number(cislo);
	const mesic = /^(\d{1,2})\.(?!\d)/.exec(text.slice(dalsi, dalsi + 4));
	if (!zaUvozovkou && hodnota >= 1 && hodnota <= 31 && mesic && Number(mesic[1]) >= 1 && Number(mesic[1]) <= 12) return true;   // den před měsícem
	if (hodnota < 1 || hodnota > 12) return false;
	let konec = zacatek;
	while (konec > 0 && /\s/.test(text[konec - 1])) konec--;
	if (konec === zacatek || text[konec - 1] !== '.') return false;
	const zacatekDne = zacatekSlova(text, konec - 1);
	if (zaUvozovkou && !/[„“"'‚‘«»‹›]$/.test(text.slice(0, zacatekDne).trimEnd())) return false;
	const den = text.slice(zacatekDne, konec - 1);
	return /^\d{1,2}$/.test(den) && Number(den) >= 1 && Number(den) <= 31;   // měsíc za dnem
}

// „verze A.", „variantu B.", „plan C.": velké písmeno za podstatným jménem, které se písmeny rozlišuje, je označení a větu
// ukončit může. Výčet slov je upřesnění B1; písmeno za jiným slovem se bere jako iniciála a věta se za ním nedělí.
// Za „tým/team" zůstává iniciála jména pohromadě. U písmenného názvu týmu rozlišujeme doložené začátky další věty.
function jeOznaceniPismenem(text: string, zacatek: number, dalsiSlovo: number): boolean {
	let konec = zacatek;
	while (konec > 0 && /\s/.test(text[konec - 1])) konec--;
	if (konec === zacatek) return false;
	const pred = text.slice(zacatekSlova(text, konec), konec).toLowerCase();
	if (/^(?:tým|team)(?:u|y|em|ů)?$/u.test(pred)) {
		return /^(?:Následuje|Slavili)(?![\p{L}\p{M}])/u.test(text.slice(dalsiSlovo));
	}
	return /^(?:(?:verz|variant|alternativ|možnost|bod|krok|fáz|etap|část|skupin|tříd|typ|plán|příloh|sekc|kapitol|blok|kategori|scénář|budov|vchod|sektor|zón|option|version|plan|group|part|phase|step|section|appendix|class|level|point)(?:a|y|e|ě|i|í|u|ou|em|ů|ech|ách|ám|ami|emi|ím|ích|s)?|příloze|úroveň|úrovn[ěií])$/u.test(pred);
}

// zkratky, za kterými věta nekončí; „atd.", „apod." a „aj." končit mohou a rozhodne velké písmeno za nimi
function jeZkratka(slovo: string): boolean {
	return /^(?:např|kupř|tzv|tzn|tj|mj|resp|popř|příp|cca|str|obr|tab|kap|odst|písm|čl|pozn|ing|mgr|bc|dr|mudr|judr|phdr|rndr|doc|prof|sv|ul|nám|tel|tis|mil|mld|vs|mr|mrs|ms|st)$/u.test(slovo);
}
