import { vytvorPrvek } from './dom-prvky.ts';
import { setCssStyles } from './css-styly.ts';
import { usekVetve } from './jadro/poznamka/usek.ts';
import { ikonaPrilohy, konecCile, konecObrazku, konecPopisu, VLOZENI_WIKI, type PoziceMD, type StromPoznamky, type UzelPoznamky } from './jadro/poznamka/strom.ts';

interface ObsahPanelu { jenNadpisy: boolean; text: string[]; pozice: PoziceMD }
interface TextyPanelu { panelTextu: string; jenNadpisy: string }

export function platnyNadpis(h: PoziceMD['headings'][number], radku: number) {
	return h && Number.isInteger(h.line) && h.line >= 0 && h.line < radku && Number.isInteger(h.level)
		&& h.level >= 1 && h.level <= 6 && typeof h.heading === 'string';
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
	if (!radek.includes('![')) return sNahradami(radek, []);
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
	return dokonci(krokyBloku(radky, nadpisy, sekceNadpisu, blokyGeneratoru, polozkyGeneratoru));
}

// Web vyčerpá stejný rozbor synchronně, telefon může mezi kroky předat řízení prohlížeči.
function dokonci<T>(kroky: Generator<void, T>): T {
	let krok = kroky.next();
	while (!krok.done) krok = kroky.next();
	return krok.value;
}

function* krokyBloku(radky: readonly string[], nadpisy: ReadonlyMap<number, number>, sekceNadpisu: ReadonlyMap<number, number>,
	blokyGeneratoru: ReadonlyMap<number, 'kod' | 'cara'>, polozkyGeneratoru?: ReadonlySet<number>) {
	const bloky = new Array<BlokMD | null>(radky.length).fill(null);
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
	const zpracuj = (radek: string, r: number) => {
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
		const line = pokracujeOdstavec && predchozi.polozka && seznam.length > 0;
		if (odsazeni.sloupec === 0 && !citace && !line) seznam.length = 0;
		const callout = citace ? /^\[![\w-]+\][+-]?[ \t]*/.exec(zbytek) : null;
		const pokracovani = seznam.length > 0 && (odsazeni.sloupec > 0 || line);
		// řádek navazuje na odstavec (i líné pokračování položky), pokud těsně nad ním odstavec téhož druhu (v citaci / mimo) skončil
		const zacatekOdstavce = predchozi && predchozi.posledni === r - 1 && predchozi.citace === !!citace && !callout ? predchozi.zacatek : r;
		bloky[r] = { ...blok([...tridyCitace, pokracovani ? 'pokracovani' : 'odstavec'], zacatek + (callout ? callout[0].length : odsazeni.znaku), true, (pokracovani ? seznam.length - 1 : 0) + urovenCitace), odstavec: zacatekOdstavce };
		odstavec = { zacatek: zacatekOdstavce, posledni: r, citace: !!citace, polozka: pokracovani };
		if (!citace && !pokracovani) odstavecNad = r;
	};
	for (let r = 0; r < radky.length; r++) {
		zpracuj(radky[r], r);
		if (r % 128 === 127) yield;
	}
	return bloky;
}

/**
 * Příznaky znaků vykresleného textu t v rozsahu [od, po) podle řádkové syntaxe Markdownu: inline kód a escapované znaky mají
 * přednost (uvnitř nic dalšího), pak odkazy [[cíl|alias]], [text](adresa) a <adresa> (vidět jen text nebo alias, bez navigace),
 * ~~přeškrtnuté~~, ==zvýrazněné== a nakonec * / _ zdůraznění zjednodušeným algoritmem oddělovačů CommonMark (_ ne uvnitř slova).
 */
function inlineMarkdown(t: string, od: number, po: number, p: Uint8Array): void {
	// Odstavec bez značek nepotřebuje průchody pro inline formátování.
	if (!/[\\`[<~=*_]/.test(t)) return;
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
export interface RadekPanelu { text: string; mapa: number[]; skryte: (SymbolVlozeni | null)[]; priznaky: Uint8Array; nahledy?: Map<number, HTMLElement> }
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
	return dokonci(krokyRadku(radky, bloky));
}

function* krokyRadku(radky: readonly string[], bloky: readonly (BlokMD | null)[]) {
	const vysledek = new Map<number, RadekPanelu>(), odstavce = new Map<number, { radek: RadekPanelu; od: number; po: number }[]>();
	// úseky inline kódu ve zdroji: párování ` nad viditelnými částmi celého odstavce (kód přes dva řádky), vrácené na řádky (k3);
	// zápis vložení uvnitř nich zůstane doslova
	const zdrojOdstavcu = new Map<number, { r: number; od: number; po: number }[]>(), kodRadku = new Map<number, [number, number][]>();
	for (let r = 0; r < radky.length; r++) {
		if (r % 128 === 127) yield;
		const zdroj = radky[r];
		const blok = bloky[r];
		if (!blok || !blok.inline || !zdroj.trim()) continue;
		const od = Math.min(blok.skryteDo, zdroj.length), po = Math.min(Math.max(blok.skryteOd, blok.skryteDo), zdroj.length), klic = blok.odstavec ?? r;
		kodRadku.set(r, []);
		const skupina = zdrojOdstavcu.get(klic);
		if (skupina) skupina.push({ r, od, po }); else zdrojOdstavcu.set(klic, [{ r, od, po }]);
	}
	for (const casti of zdrojOdstavcu.values()) {
		const spojeny = casti.map((c) => radky[c.r].slice(c.od, c.po)).join('\n');
		// Dlouhý odstavec může mít tisíce řádků. Projít jeho text jen jednou.
		const usecky = spojeny.includes('`') ? useckyKodu(spojeny) : [];
		let zaklad = 0, index = 0;
		for (const c of casti) {
			while (index < usecky.length && usecky[index][1] <= zaklad) index++;
			for (let j = index; j < usecky.length && usecky[j][0] < zaklad + c.po - c.od; j++) {
				const [a, b] = usecky[j];
				const od = Math.max(a, zaklad), po = Math.min(b, zaklad + c.po - c.od);
				if (od < po) kodRadku.get(c.r)!.push([c.od + od - zaklad, c.od + po - zaklad]);
			}
			zaklad += c.po - c.od + 1;
		}
	}
	for (let r = 0; r < radky.length; r++) {
		if (r % 128 === 127) yield;
		const zdroj = radky[r];
		const blok = bloky[r];
		if (!blok || !zdroj.trim()) continue;
		const zaklad = zakladRadku(zdroj, blok, kodRadku.get(r));
		vysledek.set(r, zaklad.radek);
		if (!blok.inline) continue;
		const klic = blok.odstavec ?? r, skupina = odstavce.get(klic);
		if (skupina) skupina.push(zaklad); else odstavce.set(klic, [zaklad]);
	}
	for (const casti of odstavce.values()) {
		const spojeny = casti.map((c) => c.radek.text.slice(c.od, c.po)).join('\n'), priznaky = new Uint8Array(spojeny.length);
		inlineMarkdown(spojeny, 0, spojeny.length, priznaky);
		let posun = 0;
		for (const c of casti) {
			for (let i = c.od; i < c.po; i++) c.radek.priznaky[i] |= priznaky[posun + i - c.od];
			posun += c.po - c.od + 1;
			if (posun % 16384 <= c.po - c.od) yield;
		}
	}
	return vysledek;
}
/** Uzly DOM úseku [od, po) řádku: souvislé běhy stejných příznaků jako textový uzel ve vnořených prvcích (nikdy HTML ze zdroje). */
export function uzlyRadku(dokument: Document, radek: RadekPanelu, od: number, po: number): Node[] {
	const uzly: Node[] = [];
	for (let i = Math.max(0, od), konec = Math.min(po, radek.text.length); i < konec;) {
		const obrazek = radek.nahledy?.get(i);
		if (obrazek) { uzly.push(obrazek); i += '🖼'.length; continue; }
		const f = radek.priznaky[i];
		let j = i + 1;
		while (j < konec && radek.priznaky[j] === f && !radek.nahledy?.has(j)) j++;
		let uzel: Node = dokument.createTextNode(radek.text.slice(i, j));
		const obal = (znacka: 'code' | 'em' | 'strong' | 's' | 'mark' | 'span', trida?: string) => { const prvek = vytvorPrvek(dokument, znacka); if (trida) prvek.className = trida; prvek.append(uzel); uzel = prvek; };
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

// Mapa a panel čtou stejné exportované nadpisy a stejný rozbor Markdownu.
// Čísla řádků zůstanou platná pro klik na větev i u chybně označeného plného souboru.
const omezeneSoubory = new WeakMap<ObsahPanelu, ObsahPanelu>();
function souborProNadpisy(zdroj: ObsahPanelu) {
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

function sekceNadpisuPanelu(soubor: ObsahPanelu | null) {
	const sekce = new Map<number, number>();
	for (const s of soubor?.pozice.sections ?? []) if (s?.type === 'heading' && Number.isInteger(s.line) && Number.isInteger(s.endLine)) sekce.set(s.line, s.endLine);
	return sekce;
}

const popiskySouboru = new WeakMap<ObsahPanelu, Map<number, string>>();
export function nadpisyPanelu(zdroj: ObsahPanelu) {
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
	// Starší WebView zná jen Range. Volání přes dokument zachová příjemce metody.
	const webView: { caretRangeFromPoint?(x: number, y: number): Range | null } = dokument;
	const starsi = caret ? null : webView.caretRangeFromPoint?.(x, y);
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
function* pripravPanel(soubor: ObsahPanelu | null, davkovat: boolean) {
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
	const bloky = davkovat ? yield* krokyBloku(zdroj, nadpisy, sekceNadpisu, blokyGeneratoru, polozky)
		: blokyMarkdownu(zdroj, nadpisy, sekceNadpisu, blokyGeneratoru, polozky);
	return bloky;
}

const RADKU_NA_DAVKU = 64;

// Odsazení, seznamy a ploty se analyzují souvisle. Inline značky mohou přecházet
// přes hranici dávky, proto u takového odstavce rozebereme celý rozsah právě jednou.
function* pripravDavku(zdroj: string[], bloky: (BlokMD | null)[], od: number, po: number,
	hotove: Map<number, RadekPanelu>, znacky: Set<number>) {
	while (od < po && (hotove.has(od) || !bloky[od])) od++;
	if (od === po) return;
	const zacatek = bloky[od]?.odstavec;
	const prvni = zacatek !== undefined && znacky.has(zacatek) ? zacatek : od;
	const odstavec = bloky[po - 1]?.odstavec;
	let konec = po;
	if (odstavec !== undefined && znacky.has(odstavec)) {
		while (konec < zdroj.length && bloky[konec]?.odstavec === odstavec) konec++;
	}
	// Klíče odstavců i samostatných řádků musejí být relativní ke stejnému začátku.
	const mistni = bloky.slice(prvni, konec).map(b => b?.odstavec === undefined ? b : { ...b, odstavec: b.odstavec - prvni });
	const cast = yield* krokyRadku(zdroj.slice(prvni, konec), mistni);
	for (const [i, radek] of cast) hotove.set(prvni + i, radek);
}

/**
 * Levý panel s textem otevřené poznámky jen ke čtení (B4): neprázdné řádky souboru obsahu, každý jako jeden blok vykresleného
 * Markdownu (blokyMarkdownu, uzlyRadku - textové uzly, žádné HTML ze zdroje, ladeni2), vložení zástupně nebo s náhledem hostitele. Výběr uzlu v mapě zvýrazní jeho řádky (radekOd..vlastniDo), u věty jen její znakový rozsah (znakOd na radekOd až
 * znakDo na radekDo, části řádku jako span přes textContent); svislá čárka vlevo ohraničí celý úsek větve (usekVetve, u věty jen
 * výšku věty) a panel odroluje tak, aby první řádek uzlu byl nahoře (ladeni1); zavření Note map panel skryje a zahodí text.
 */
export function vytvorPanelTextu(dokument: Document, texty: TextyPanelu, vyberRadek?: (radek: number, znak: number) => void, telefon = false,
	nahledy?: (r: number, rozbor: RadekPanelu) => Map<number, HTMLElement>) {
	const panel = vytvorPrvek(dokument, 'aside'), nazev = vytvorPrvek(dokument, 'h2'), poznamka = vytvorPrvek(dokument, 'p'), telo = vytvorPrvek(dokument, 'div');
	panel.className = 'obal-text'; panel.hidden = true; panel.setAttribute('aria-label', texty.panelTextu);
	nazev.className = 'obal-text-nazev';
	poznamka.className = 'obal-text-pozn'; poznamka.textContent = texty.jenNadpisy;
	telo.className = 'obal-text-telo';
	panel.append(nazev, poznamka, telo);
	// čárka úseku větve: jeden prvek přes celou výšku úseku (řádky mají mezi sebou odstupy, stín řádků by se přerušil)
	const carka = vytvorPrvek(dokument, 'div');
	carka.className = 'obal-text-carka'; carka.hidden = true; carka.setAttribute('aria-hidden', 'true');
	const radky = new Map<number, HTMLElement>(), surove = new Map<number, string>(), rozbory = new Map<number, RadekPanelu>();
	let rozdelene: number[] = [];
	const podsvicene = new Set<HTMLElement>();
	let usek: [HTMLElement, HTMLElement] | null = null, strom: StromPoznamky | null = null, pocetRadku = 0;
	let posledniPosun = 0, poZobrazeni = 0, poSkryti = false;
	let opusten = false, cekaNaRadek = false;
	// scroll může dorazit až po další dávce. Vlastní posuny zapisujeme hned po změně.
	const zachytPosun = () => {
		if (!panel.clientHeight) return;
		// Při návratu prohlížeč ořízne starý posun na výšku dosud vložených dávek.
		if (poSkryti) {
			poSkryti = false;
			posledniPosun = panel.scrollTop;
			return;
		}
		if (panel.scrollTop === posledniPosun) return;
		posledniPosun = panel.scrollTop;
		cteny = null; poZobrazeni = 0;
		if (!vybrany) return;
		const r = usek?.[0].getBoundingClientRect();
		const vrch = panel.getBoundingClientRect().top + panel.clientTop;
		opusten = !r || r.top < vrch || r.bottom > vrch + panel.clientHeight;
	};
	const odpojit: (() => void)[] = [];
	if (vyberRadek) {
		function sleduj<K extends keyof HTMLElementEventMap>(cil: HTMLElement, typ: K, fn: (e: HTMLElementEventMap[K]) => void) {
			cil.addEventListener(typ, fn);
			odpojit.push(() => cil.removeEventListener(typ, fn));
		}
		let stisk: { id: number; x: number; y: number; scroll: number } | null = null;
		sleduj(telo, 'pointerdown', e => {
			stisk = e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY, scroll: panel.scrollTop } : null;
		});
		sleduj(telo, 'pointermove', e => {
			if (stisk?.id === e.pointerId && Math.hypot(e.clientX - stisk.x, e.clientY - stisk.y) > 5) stisk = null;
		});
		sleduj(telo, 'pointercancel', () => { stisk = null; });
		sleduj(panel, 'scroll', () => {
			if (stisk && panel.scrollTop !== stisk.scroll) stisk = null;
			zachytPosun();
		});
		sleduj(telo, 'click', e => {
			const pred = stisk;
			stisk = null;
			if (!pred || pred.scroll !== panel.scrollTop || !strom || panel.hidden ||
				Math.hypot(e.clientX - pred.x, e.clientY - pred.y) > 5 || dokument.getSelection()?.isCollapsed === false) return;
			const prvek = (e.target as Element | null)?.closest('.radek');
			if (!prvek || prvek.matches('.cara, .plot, .podtrzeni')) return;
			for (const [r, radek] of radky) {
				if (radek !== prvek) continue;
				const rozbor = rozbory.get(r);
				const nahled = rozbor?.nahledy && [...rozbor.nahledy].find(([, misto]) => misto.contains(e.target as Node));
				const i = nahled?.[0] ?? kliknutyZnak(dokument, radek, e.clientX, e.clientY);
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
		setCssStyles(carka, { top: `${od.top - zaklad}px`, height: `${Math.max(0, po.bottom - od.top)}px` });
		carka.hidden = false;
	};
	// Dávky mění výšku těla. Výběr hlídáme jen při změně výřezu panelu.
	let sirkaPanelu = 0, vyskaPanelu = 0;
	let castPanelu: string | undefined;
	const obnovPoZobrazeni = () => {
		if (!poZobrazeni || !panel.clientHeight || panel.hasAttribute('aria-busy')) return;
		panel.scrollTop = poZobrazeni;
		posledniPosun = panel.scrollTop;
		poZobrazeni = 0;
	};
	const OknoObserver = dokument.defaultView?.ResizeObserver;
	const pozorovatel = OknoObserver && new OknoObserver(() => {
		if (poSkryti) zachytPosun();
		const sirka = panel.clientWidth, vyska = panel.clientHeight;
		const cast = panel.dataset.castTelefonu;
		const split = cast === 'split' && castPanelu !== cast;
		castPanelu = cast;
		if (split) opusten = false;
		const zmena = !opusten && (split || sirka !== sirkaPanelu || vyska !== vyskaPanelu || cekaNaRadek);
		sirkaPanelu = sirka; vyskaPanelu = vyska;
		// Při výměně textu může cílová dávka ještě chybět. Ruční posun čekání zruší.
		cekaNaRadek = zmena && vyska > 0 && !!vybrany && !usek;
		if (zmena && usek && vyska) {
			const r = usek[0].getBoundingClientRect();
			const vrch = panel.getBoundingClientRect().top + panel.clientTop;
			const dole = vrch + vyska;
			const mezera = Math.min(8, Math.max(0, vyska - r.height));
			if (r.height > vyska) {
				if (r.bottom <= vrch || r.top >= dole) panel.scrollTop += r.top - vrch;
			} else if (r.top < vrch) panel.scrollTop += r.top - vrch - mezera;
			else if (r.bottom > dole) panel.scrollTop += r.bottom - dole + mezera;
			posledniPosun = panel.scrollTop;
			cteny = null; poZobrazeni = 0;
		}
		obnovPoZobrazeni();
		umistiCarku();
	});
	pozorovatel?.observe(telo);
	pozorovatel?.observe(panel);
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
			if (!symbol) { podsvicene.add(radek); radek.classList.add('vybrany'); return radek; }
			[z, k] = symbol;
		}
		const span = vytvorPrvek(dokument, 'span');
		span.className = 'vybrana-cast'; span.append(...uzlyRadku(dokument, rozbor, z, k));
		radek.replaceChildren(...uzlyRadku(dokument, rozbor, 0, z), span, ...uzlyRadku(dokument, rozbor, k, rozbor.text.length));
		rozdelene.push(r);
		return span;
	};
	const oznac = (uzel: UzelPoznamky | null, rolovat: boolean) => {
		const scroll = panel.scrollTop;
		obnov();
		for (const radek of podsvicene) radek.classList.remove('vybrany');
		podsvicene.clear();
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
			// Přednostně vložená větev může být v Map dřív než řádky před ní.
			let zacatek = Infinity, konec = -1;
			for (const [r, radek] of radky) {
				if (r >= rozsah[0] && r <= rozsah[1]) {
					if (r >= uzel.radekOd && r <= uzel.vlastniDo) radek.classList.add('vybrany');
					if (r <= uzel.vlastniDo) podsvicene.add(radek);
					if (r < zacatek) { prvni = radek; zacatek = r; }
					if (r > konec) { posledni = radek; konec = r; }
				}
			}
		}
		usek = prvni && posledni ? [prvni, posledni] : null;
		umistiCarku();
		if (!rolovat) panel.scrollTop = scroll;
		if (!prvni || !rolovat) return;
		// první řádek uzlu nahoru do viditelné oblasti (malé odsazení); na konci dokumentu panel dál nesroluje
		const odsazeni = 8, horni = panel.getBoundingClientRect().top + panel.clientTop;
		panel.scrollTop = Math.max(0, panel.scrollTop + prvni.getBoundingClientRect().top - horni - odsazeni);
	};

	const okno = dokument.defaultView;
	let snimek: number | undefined;
	let vybrany: UzelPoznamky | null = null, kotva: number | null = null;
	let cteny: { radek: number; posun: number } | null = null;
	// Při výměně textu začít dávkou se čteným řádkem. Předchozí dávky pak
	// využijí stejnou kompenzaci výšky jako po ručním posunu.
	const mistoCteni = (zdroj: string[]) => {
		if (!panel.scrollTop) return null;
		const vrch = panel.getBoundingClientRect().top + panel.clientTop;
		const cisla = [...radky.keys()].sort((a,b) => a-b);
		let od = 0, po = cisla.length;
		while (od < po) {
			const i = (od+po) >>> 1;
			if (radky.get(cisla[i])!.getBoundingClientRect().bottom <= vrch) od = i+1;
			else po = i;
		}
		const r = cisla[od];
		if (r === undefined) return null;
		const text = surove.get(r)!;
		let cil = Math.min(r, zdroj.length-1);
		if (zdroj[cil] !== text) {
			const pred = zdroj.lastIndexOf(text, cil), za = zdroj.indexOf(text, cil);
			if (pred >= 0 || za >= 0) cil = za < 0 || (pred >= 0 && cil-pred <= za-cil) ? pred : za;
		}
		return { radek: cil, posun: radky.get(r)!.getBoundingClientRect().top - vrch };
	};
	const vratPosun = () => {
		if (!cteny) return;
		const radek = radky.get(cteny.radek);
		if (!radek) return;
		const cil = panel.scrollTop + radek.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientTop - cteny.posun;
		panel.scrollTop = cil;
		// Dávka sama může být nižší než panel, počkáme na sousední řádky.
		if (Math.abs(panel.scrollTop - cil) <= 1) cteny = null;
	};
	const zastav = () => {
		if (snimek !== undefined) {
			okno?.cancelAnimationFrame(snimek);
			snimek = undefined;
			panel.removeAttribute('aria-busy');
		}
		vybrany = null; kotva = null; cteny = null;
		opusten = cekaNaRadek = poSkryti = false;
		posledniPosun = poZobrazeni = 0;
	};
	const vyprazdni = () => {
		telo.replaceChildren();
		radky.clear(); surove.clear(); rozbory.clear(); podsvicene.clear(); rozdelene = [];
		usek = null; carka.hidden = true;
	};

	function* vykresli(soubor: ObsahPanelu | null, davkovat: boolean, nouze: boolean) {
		const zdroj = soubor?.text ?? [];
		const bloky = nouze ? [] : yield* pripravPanel(soubor, davkovat);
		const hotove = davkovat || nouze ? new Map<number, RadekPanelu>() : radkyPanelu(zdroj, bloky);
		const znacky = new Set<number>();
		const velikost = davkovat ? RADKU_NA_DAVKU : Math.max(1, zdroj.length);
		const cekaji = new Map<number, HTMLElement>();
		let zacatek = -1;
		for (let r = 0; r < zdroj.length; r++) {
			if (r % velikost === 0) {
				const cil = davkovat ? vytvorPrvek(dokument, 'div') : telo;
				if (davkovat) { cil.className = 'obal-davka'; telo.append(cil); }
				cekaji.set(r, cil);
			}
			const odstavec = bloky[r]?.odstavec;
			if (davkovat && odstavec !== undefined && /[\\`[<~=*_]/.test(zdroj[r])) znacky.add(odstavec);
			if (zacatek < 0 && typeof zdroj[r] === 'string' && zdroj[r].trim()) zacatek = r;
			if (r % 256 === 255) yield;
		}
		while (cekaji.size) {
			const cil = Math.floor((cteny?.radek ?? vybrany?.radekOd ?? zacatek) / velikost) * velikost;
			const od = cekaji.has(cil) ? cil : cekaji.has(cil + velikost) ? cil + velikost : cekaji.keys().next().value!;
			const po = Math.min(zdroj.length, od + velikost), obal = cekaji.get(od)!;
			cekaji.delete(od);
			if (davkovat && !nouze) yield* pripravDavku(zdroj, bloky, od, po, hotove, znacky);
			// Příprava může předat řízení prstu. Posun čteme až těsně před vložením.
			if (davkovat) zachytPosun();
			const posun = davkovat ? panel.scrollTop : 0;
			if (davkovat && kotva !== null && posun !== kotva) kotva = null;
			const vyska = kotva === null && posun > 0 && obal.getBoundingClientRect().top <= panel.getBoundingClientRect().top + panel.clientTop
				? panel.scrollHeight : null;
			for (let r = od; r < po; r++) {
				const text = zdroj[r];
				if (typeof text !== 'string' || !text.trim()) continue;
				const blok = bloky[r], rozbor = nouze ? { ...doslovne(text), priznaky: new Uint8Array(text.length) } : hotove.get(r);
				if (!rozbor) continue;
				if (nahledy && !nouze && text.includes('![')) rozbor.nahledy = nahledy(r, rozbor);
				const radek = vytvorPrvek(dokument, 'div');
				radek.className = !blok ? 'radek' : ['radek', ...blok.tridy].join(' ');
				if (blok?.uroven) radek.style.setProperty('--md-uroven', String(blok.uroven));
				if (blok?.cislo) radek.style.setProperty('--md-cislo', JSON.stringify(blok.cislo));
				if (r > zacatek && !zdroj[r - 1]?.trim()) radek.classList.add('odstup');
				if (nouze) radek.textContent = text;
				else radek.append(...uzlyRadku(dokument, rozbor, 0, rozbor.text.length));
				radky.set(r, radek); surove.set(r, text); rozbory.set(r, rozbor);
				obal.append(radek);
			}
			// Po ručním posunu držíme čtený řádek jen při doplnění nad výřezem.
			if (vyska !== null) {
				panel.scrollTop = posun + (panel.scrollHeight - vyska);
			}
			vratPosun();
			if (davkovat && vybrany) {
				oznac(vybrany, kotva !== null);
				if (kotva !== null) kotva = panel.scrollTop;
			}
			if (telefon && panel.clientHeight) posledniPosun = panel.scrollTop;
			yield;
		}
	}

	function* obsahPanelu(soubor: ObsahPanelu | null, davkovat: boolean) {
		let nouze = false;
		try {
			yield* vykresli(soubor, davkovat, nouze);
		} catch (chyba) {
			// Při selhání Markdownu zůstává čitelný prostý text, také po dávkách.
			nouze = true;
			vyprazdni();
			console.warn('Note map: text panel rendered as plain text', chyba);
			yield* vykresli(soubor, davkovat, nouze);
		}
		telo.classList.toggle('obal-text-nouze', nouze);
		telo.append(carka);
	}

	return {
		prvek: panel,
		zrus(): void {
			zastav();
			pozorovatel?.disconnect();
			for (const odpoj of odpojit) odpoj();
			panel.remove();
		},
		nacita(cesta: string): void {
			zastav(); vyprazdni();
			nazev.textContent = cesta;
			poznamka.hidden = true;
			strom = null;
			panel.hidden = false;
		},
		ukaz(novyStrom: StromPoznamky, soubor: ObsahPanelu | null): void {
			const stejna = telefon && strom?.cesta === novyStrom.cesta;
			const ponechatMisto = stejna && opusten;
			const posun = stejna ? panel.scrollTop : 0;
			const skryty = stejna && !panel.clientHeight ? posledniPosun || poZobrazeni : 0;
			const misto = stejna && soubor ? mistoCteni(soubor.text) : null;
			zastav(); vyprazdni();
			opusten = ponechatMisto;
			cteny = misto;
			poZobrazeni = skryty;
			poSkryti = skryty > 0;
			if (novyStrom.jenNadpisy && soubor) soubor = souborProNadpisy(soubor);
			nazev.textContent = novyStrom.uzly[0]?.text ?? '';
			poznamka.hidden = !novyStrom.jenNadpisy;
			strom = novyStrom; pocetRadku = soubor?.text.length ?? 0;
			panel.hidden = false;
			if (!telefon || !okno || pocetRadku <= RADKU_NA_DAVKU) {
				dokonci(obsahPanelu(soubor, false));
				if (stejna && !misto) panel.scrollTop = posun;
				return;
			}
			const kroky = obsahPanelu(soubor, true);
			panel.setAttribute('aria-busy', 'true');
			telo.append(carka);
			const pokracuj = () => {
				const doKdy = okno.performance.now() + 6;
				const pred = radky.size;
				do {
					if (kroky.next().done) {
						snimek = undefined;
						panel.removeAttribute('aria-busy');
						// Návrat do Textu během dávek. Zrušení aria-busy samo nezmění výšku.
						obnovPoZobrazeni();
						return;
					}
				} while (radky.size === pred && okno.performance.now() < doKdy);
				snimek = okno.requestAnimationFrame(pokracuj);
			};
			snimek = okno.requestAnimationFrame(pokracuj);
		},
		vyber(uzel: UzelPoznamky | null, rolovat = true): void {
			// Po ukaz() obnovuje první tichý výběr zvýraznění téže poznámky.
			cekaNaRadek = false;
			if (rolovat || vybrany) { opusten = false; cteny = null; poZobrazeni = 0; }
			if (!uzel) opusten = false;
			vybrany = uzel;
			oznac(uzel, rolovat);
			if (panel.clientHeight) posledniPosun = panel.scrollTop;
			kotva = rolovat ? panel.scrollTop : null;
		},
		skryj(): void {
			zastav(); vyprazdni();
			panel.hidden = true; strom = null;
			if (telefon) nazev.textContent = '';
		},
	};
}
