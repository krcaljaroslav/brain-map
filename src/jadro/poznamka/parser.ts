import type { OdrazkaMD, PoziceMD } from './strom.ts';

// Bloky generátoru (CommonMark bez inline a bez rozšíření table). Čísla řádků
// zůstávají absolutní i při odstraňování prefixů citací a položek seznamu.
const ATX = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const PODTRZENI = /^ {0,3}(=+|-+)[ \t]*$/;
const CARA = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/;
const CITACE = /^ {0,3}>[ \t]?/;
const POLOZKA = /^( {0,3})([-+*]|(\d{1,9})[.)])([ \t]+|$)/;
const PLOT = /^ {0,3}(\x60{3,}(?!\x60)(?=[^\x60]*$)|~{3,})/;
const PRAZDNY = /^[ \t]*$/;
// Python str.strip(): navíc oddělovače U+001C až U+001F, nikoli BOM.
function bilyZnak(znak: string): boolean {
	const kod = znak.charCodeAt(0);
	return (kod >= 0x1c && kod <= 0x1f) || /\p{White_Space}/u.test(znak);
}

function orez(s: string): string {
	let od = 0, doZnaku = s.length;
	while (od < doZnaku && bilyZnak(s[od])) od++;
	while (od < doZnaku && bilyZnak(s[doZnaku - 1])) doZnaku--;
	return s.slice(od, doZnaku);
}

const HTML_BLOK = /^<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?=[ \t]|\/?>|$)/i;
const HTML_ZNACKA = /^<\/?[a-z][\w-]*(?:[ \t]+[a-z_:][\w:.-]*(?:[ \t]*=[ \t]*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?)*[ \t]*\/?>[ \t]*$/i;

function konecHtml(radek: string, vOdstavci: boolean): RegExp | null {
	const s = radek.replace(/^ {0,3}/, '');
	if (/^<(?:script|pre|style|textarea)(?=[ \t>]|$)/i.test(s)) return /<\/(?:script|pre|style|textarea)>/i;
	if (s.startsWith('<!--')) return /-->/;
	if (s.startsWith('<?')) return /\?>/;
	if (/^<![A-Z]/.test(s)) return />/;
	if (s.startsWith('<![CDATA[')) return /\]\]>/;
	return HTML_BLOK.test(s) || (!vOdstavci && HTML_ZNACKA.test(s)) ? PRAZDNY : null;
}

function mezery(s: string, zacatek = 0): number {
	let sloupec = zacatek;
	for (const c of s) {
		if (c === ' ') sloupec++;
		else if (c === '\t') sloupec += 4 - sloupec % 4;
		else break;
	}
	return sloupec - zacatek;
}

function bezOdsazeni(s: string, pocet: number, zacatek = 0): string {
	let i = 0, sloupec = zacatek;
	// I další tabulátor míří na zarážku původního řádku. Po odečtení
	// prefixu by jinak vnořená položka mohla vypadat jako líný řádek.
	while (s[i] === ' ' || s[i] === '\t') {
		sloupec += s[i++] === '\t' ? 4 - sloupec % 4 : 1;
	}
	return ' '.repeat(Math.max(0, sloupec - zacatek - pocet)) + s.slice(i);
}

function bezCitace(zdroj: Zdroj, i: number): string {
	// Značka spotřebuje jediný sloupec z mezery či tabulátoru za >.
	const s = zdroj.radky[i];
	const konec = s.indexOf('>') + 1;
	return bezOdsazeni(s.slice(konec), 1, zdroj.sloupec(i) + mezery(s) + 1);
}

// Parser kód vypustí, náhledy potřebují zachovat i sloupce zdrojového textu.
export function nahradKod(text: string, nahrada: '' | ' '): string {
	if (!text.includes('\x60')) return text;
	return text.replace(/(?<!\x60)(\x60+)(?!\x60)[\s\S]*?(?<!\x60)\1(?!\x60)/g,
		usek => usek.replace(/[^\n]/g, nahrada));
}

function vlozeni(p: PoziceMD, text: string, zacatek: number) {
	if (!text.includes('![[')) return;
	const bezKodu = nahradKod(text, '');
	for (const [i, radek] of bezKodu.split('\n').entries()) {
		for (const m of radek.matchAll(/!?\[\[([^[\]]+?)\]\]/g)) {
			if (m[0][0] === '!') p.embeds.push({ line: zacatek + i, link: orez(m[1].split('|', 1)[0]) });
		}
	}
}

interface Zdroj {
	radky: string[];
	bezPrefixu: Map<number, number>; // řádek pokračování → počet chybějících značek citace
	odSeznamu: number;
	ma(i: number): boolean;
	sloupec(i: number): number;
}

// ma(i) doplní jen řádky potřebné pro právě čtený blok. Po návratu z bloky()
// vnější zdroj pokračuje od prvního nespotřebovaného řádku v původním znění.
function kontejner(venku: Zdroj, start: number, prvni: string, odsazeni?: number): Zdroj {
	const radky = [prvni];
	const bezPrefixu = new Map<number, number>();
	function ma(i: number): boolean {
		while (radky.length <= i) {
			const j = start + radky.length;
			if (!venku.ma(j)) return false;
			const s = venku.radky[j];
			const chybi = venku.bezPrefixu.get(j);
			const zdedeny = chybi !== undefined;
			// Pokračování citace může být odsazeno i o více než tři mezery.
			if (!zdedeny && odsazeni === undefined && /^[ \t]*>/.test(s)) {
				radky.push(bezCitace(venku, j));
			} else if (!zdedeny && odsazeni !== undefined && mezery(s) >= odsazeni) {
				radky.push(bezOdsazeni(s, odsazeni));
			} else {
				if (PRAZDNY.test(s)) {
					if (odsazeni === undefined) return false;
				} else if (PRAZDNY.test(radky[radky.length - 1]) || (!zdedeny && prerusuje(venku, j, true))) {
					return false;
				}
				// První vynechané > dovolí pokračování odstavce. Při dalším
				// generátor zkouší značku bloku už bez odsazení vnější citace.
				const chybiCitaci = (chybi ?? 0) + Number(odsazeni === undefined);
				if (chybiCitaci >= 2) {
					const obsah = s.replace(/^[ \t]+/, '');
					if (POLOZKA.exec(obsah)?.[4].includes('\t')) return false;
					if (prerusuje(venku, j, true, obsah)) return false;
				}
				if (!zdedeny && odsazeni !== undefined && mezery(s) >= 4) {
					// Řádek nedosáhl obsahu položky. Další značka seznamu v pásmu
					// odsazeného kódu v takovém případě odstavec nepřeruší, čára ano.
					const obsah = s.replace(/^[ \t]+/, '');
					if ((CARA.test(obsah) || !POLOZKA.test(obsah)) && prerusuje(venku, j, true, obsah)) return false;
				}
				// Odsazení položky odečteme pro text víceřádkového nadpisu.
				// Příznak se dědí, takže řádek nemůže sám začít blok ani podtrhnout nadpis.
				bezPrefixu.set(radky.length, chybiCitaci);
				radky.push(odsazeni === undefined ? s : bezOdsazeni(s, odsazeni));
			}
		}
		return true;
	}
	// Prefix položky je pevný, prefix citace se může řádek od řádku lišit.
	function sloupec(i: number): number {
		if (odsazeni !== undefined) return venku.sloupec(start + i) + odsazeni;
		const s = venku.radky[start + i];
		return venku.odSeznamu + mezery(s) + 1 + Number(/[ \t]/.test(s[s.indexOf('>') + 1]));
	}
	// Uvnitř citace začíná odsazení seznamů znovu od nuly.
	const odSeznamu = odsazeni === undefined ? 0 : venku.odSeznamu + odsazeni;
	return { radky, bezPrefixu, odSeznamu, ma, sloupec };
}

// %% a $$ tvoří blok jen s druhou samostatnou značkou v témže kontejneru.
function konecBloku(zdroj: Zdroj, i: number): number {
	const { radky } = zdroj;
	const znacka = radky[i].trim();
	if (znacka !== '%%' && znacka !== '$$') return -1;
	for (let j = i + 1; zdroj.ma(j); j++) {
		if (zdroj.bezPrefixu.has(j) && !PRAZDNY.test(radky[j])) break;
		if (radky[j].trim() === znacka && mezery(radky[j]) < 4) return j;
	}
	return -1;
}

function prerusuje(zdroj: Zdroj, i: number, mimoKontejner = false, s = zdroj.radky[i]): boolean {
	const m = POLOZKA.exec(s);
	return ATX.test(s) || CITACE.test(s) || PLOT.test(s) || CARA.test(s)
		|| !!(m && (mimoKontejner || ((!m[3] || Number(m[3]) === 1) && s.length > m[0].length)))
		|| konecHtml(s, true) !== null || (mezery(s) < 4 && konecBloku(zdroj, i) >= 0);
}

// Cíl i nepovinný titulek definice mohou začínat na následujícím řádku.
function konecDefinice(zdroj: Zdroj, i: number): number {
	const { radky } = zdroj;
	const zacatek = /^ {0,3}\[[^[\]]+\]:[ \t]*/.exec(radky[i]);
	if (!zacatek) return i;
	let j = i;
	let cil = radky[i].slice(zacatek[0].length);
	if (!cil) {
		// Samotné "-" přerušuje definici jako položka, "===" je platný cíl.
		j++;
		if (!zdroj.ma(j) || prerusuje(zdroj, j, true)) return i;
		cil = radky[j].trimStart();
	}
	const adresa = /^(?:<[^<>]*>|[^<\s]\S*)(?=[ \t]|$)/.exec(cil);
	if (!adresa) return i;
	const zbytek = cil.slice(adresa[0].length).trim();
	const titulek = zbytek || (zdroj.ma(j + 1) ? radky[j + 1].trim() : '');
	const konec = titulek[0] === '(' ? ')' : titulek[0];
	if (titulek[0] === '(' || konec === '"' || konec === "'") {
		let k = zbytek ? j : j + 1;
		let cast = titulek.slice(1);
		// Bez meze by neuzavřený titulek četl zbytek souboru znovu v každém kontejneru.
		const mez = k + 100;
		while (k < mez && zdroj.ma(k)) {
			const zavorka = cast.indexOf(konec);
			if (zavorka >= 0) {
				if (!cast.slice(zavorka + 1).trim()) return k + 1;
				break;
			}
			if (!zdroj.ma(++k)) break;
			cast = radky[k];
			if (PRAZDNY.test(cast)) break;
		}
	}
	return zbytek ? i : j + 1;
}

function seznam(p: PoziceMD, zdroj: Zdroj, i: number, posun: number, hloubka: number, rodic?: OdrazkaMD): number {
	const { radky } = zdroj;
	const prvni = posun + i;
	const parent = rodic ? rodic.line : -Math.max(1, prvni);
	let druh = '';
	while (zdroj.ma(i) && !zdroj.bezPrefixu.has(i)) {
		const s = radky[i], m = POLOZKA.exec(s);
		if (!m || CARA.test(s) || (druh && druh !== m[2].slice(-1))) break;
		druh = m[2].slice(-1);
		const line = posun + i;
		const polozka: OdrazkaMD = { line, endLine: line, parent };
		p.listItems.push(polozka);
		const znaky = m[1].length + m[2].length;
		const sloupec = zdroj.sloupec(i);
		const sirka = mezery(m[4], sloupec + znaky);
		const odsazeni = znaky + (sirka > 4 || m[0] === s ? 1 : sirka);
		const prvniRadek = ' '.repeat(Math.max(0, znaky + sirka - odsazeni)) + s.slice(m[0].length);
		if (PRAZDNY.test(prvniRadek) && zdroj.ma(i + 1) && PRAZDNY.test(radky[i + 1])) {
			i += 2;
			continue;
		}
		const telo = kontejner(zdroj, i, prvniRadek, odsazeni);
		i += bloky(p, telo, line, hloubka + 2, polozka);
	}
	return i;
}

function bloky(p: PoziceMD, zdroj: Zdroj, posun: number, hloubka: number, rodic?: OdrazkaMD): number {
	const { radky } = zdroj;
	if (hloubka >= 20) {
		let konec = 0;
		while (zdroj.ma(konec)) konec++;
		return konec;
	}
	// Líné pokračování odstavce bez prefixu kontejneru není setextové podtržení.
	const podtrzeni = (r: number) => !zdroj.bezPrefixu.has(r) && PODTRZENI.test(radky[r]);
	let i = 0;
	while (zdroj.ma(i)) {
		const s = radky[i], start = i, line = posun + i;
		if (PRAZDNY.test(s)) { i++; continue; }
		if (zdroj.bezPrefixu.has(i)) break;
		if (mezery(s) >= 4) {
			do { i++; } while (zdroj.ma(i) && (PRAZDNY.test(radky[i]) || (!zdroj.bezPrefixu.has(i) && mezery(radky[i]) >= 4)));
			while (PRAZDNY.test(radky[i - 1])) i--;
			if (!hloubka) p.sections.push({ type: 'code', line, endLine: posun + i - 1 });
			continue;
		}
		const plot = PLOT.exec(s);
		if (plot) {
			const konec = new RegExp('^ {0,3}' + plot[1][0] + '{' + plot[1].length + ',}[ \\t]*$');
			i++;
			while (zdroj.ma(i) && (!zdroj.bezPrefixu.has(i) || PRAZDNY.test(radky[i]))) {
				if (konec.test(radky[i++])) break;
			}
			if (!hloubka) p.sections.push({ type: 'code', line, endLine: posun + i - 1 });
			continue;
		}
		if (CITACE.test(s)) {
			const telo = kontejner(zdroj, i, bezCitace(zdroj, i));
			i += bloky(p, telo, line, hloubka + 1, rodic);
			continue;
		}
		if (CARA.test(s)) {
			if (!hloubka) p.sections.push({ type: 'thematicBreak', line, endLine: line });
			i++;
			continue;
		}
		if (POLOZKA.test(s)) {
			i = seznam(p, zdroj, i, posun, hloubka, rodic);
			continue;
		}
		const html = konecHtml(s, false);
		if (html) {
			do {
				if (html.test(radky[i++])) break;
			} while (zdroj.ma(i) && !zdroj.bezPrefixu.has(i));
			continue;
		}
		const konec = konecBloku(zdroj, i);
		if (konec >= 0) { i = konec + 1; continue; }
		const zaDefinici = konecDefinice(zdroj, i);
		if (zaDefinici > i) { i = zaDefinici; continue; }
		const atx = ATX.exec(s);
		let level = 0, text: string;
		i++;
		if (atx) {
			level = atx[1].length;
			text = orez(s.slice(atx[0].length).replace(/[ \t]#+[ \t]*$/, ''));
		} else {
			while (zdroj.ma(i) && !PRAZDNY.test(radky[i])
				&& (zdroj.bezPrefixu.has(i) || (!podtrzeni(i) && !prerusuje(zdroj, i)))) i++;
			text = orez(radky.slice(start, i).join('\n'));
			if (zdroj.ma(i) && podtrzeni(i)) level = radky[i++].trimStart()[0] === '=' ? 1 : 2;
		}
		const endLine = posun + i - 1;
		if (level) {
			p.headings.push({ level, line, heading: text });
			p.sections.push({ type: 'heading', line, endLine });
		} else if (rodic?.line === line) {
			rodic.endLine = endLine;
			const ukol = /^\[([^[\]])\](?:[ \t]|$)/u.exec(text);
			if (ukol) rodic.task = ukol[1];
		} else {
			p.sections.push({ type: 'paragraph', line, endLine });
		}
		vlozeni(p, text, line);
	}
	return i;
}

function rozbor(radky: string[], posun: number): PoziceMD {
	const p: PoziceMD = { headings: [], listItems: [], sections: [], embeds: [] };
	bloky(p, { radky, bezPrefixu: new Map(), odSeznamu: 0, ma: i => i < radky.length, sloupec: () => 0 }, posun, 0);
	return p;
}

export function konecHlavicky(radky: readonly string[]): number {
	return /^\ufeff?---[ \t]*$/.test(radky[0]) ? radky.findIndex((r, i) => i > 0 && /^---[ \t]*$/.test(r)) : -1;
}

/** Celý soubor. Frontmatter se poznává jen před projekcí, na začátku zdroje. */
export function parsujPoznamku(text: string): PoziceMD {
	const radky = text.replace(/\r\n?/g, '\n').replace(/\0/g, '\ufffd').split('\n');
	if (radky[radky.length - 1] === '') radky.pop();
	const konec = konecHlavicky(radky);
	return rozbor(radky.slice(konec + 1), konec + 1);
}

// "- a\n\n- b" a "- a\n<!-- -->\n- b" mají v exportu totožný text.
// Stejně splývá prázdný řádek citace ">" s ukončením citace. Na těchto
// mezerách potřebujeme jeden bit z exportu: pokračuje tentýž seznam?
// Obnovujeme jen oddělovač v pracovní kopii, položky i parent počítá seznam().
function mezerySeznamu(radky: string[], polozky: OdrazkaMD[]) {
	for (const o of polozky) {
		if (!o || !Number.isInteger(o.line) || !Number.isInteger(o.parent) || o.parent >= 0
			|| o.line < 2 || o.line >= radky.length || radky[o.line - 1] !== '') continue;
		const r = o.line;
		let od = r - 1;
		while (od > 0 && radky[od - 1] === '') od--;
		if (!od) continue;
		if (-o.parent === r && POLOZKA.test(radky[r])) {
			radky[r - 1] = '<!-- -->';
		} else if (-o.parent < r && CITACE.test(radky[od - 1]) && CITACE.test(radky[r])) {
			radky.fill('>', od, r);
		}
	}
}

/** V exportu jsou místo vynechaných řádků prázdné řetězce. Redakce odstranila
 * i syntaxi skrytých nadpisů, u těch je nutné převzít úroveň a původní rozsah. */
export function poziceObsahu(soubor: { text: string[]; jenNadpisy: boolean; pozice: PoziceMD }): PoziceMD {
	const radky = soubor.text.map(r => r.replace(/\0/g, '\ufffd'));
	if (soubor.jenNadpisy) {
		// Původní seznam mohl zmizet, jeho odsazení (i v citaci) zůstalo.
		// V této projekci už generátor kód ani odstavce nevydává.
		// Odstraníme i značku položky před setextem, samotné podtržení zůstane.
		const prefix = /^[ \t]*(?:>[ \t]*|(?:[-+*]|\d{1,9}[.)])[ \t]+(?=[^ \t]))*/;
		for (let i = 0; i < radky.length; i++) radky[i] = radky[i].replace(prefix, '');
	} else mezerySeznamu(radky, soubor.pozice.listItems);
	const konce = new Map<number, number>();
	for (const s of soubor.pozice.sections) {
		if (s?.type === 'heading' && radky[s.line] === '[skryto]' && Number.isInteger(s.endLine)
			&& s.endLine >= s.line && s.endLine < radky.length) konce.set(s.line, s.endLine);
	}
	for (const h of soubor.pozice.headings) {
		if (radky[h.line] === '[skryto]' && h.heading === '[skryto]') {
			// Doslovný setext má v exportu zachované podtržení.
			const konec = konce.get(h.line);
			if (konec !== undefined && konec > h.line && !PRAZDNY.test(radky[konec])) continue;
			radky[h.line] = '#'.repeat(h.level) + ' [skryto]';
		}
	}
	const p = rozbor(radky, 0);
	if (soubor.jenNadpisy) {
		p.listItems = [];
		p.embeds = [];
		p.sections = p.sections.filter(s => s.type === 'heading');
	}
	if (konce.size) {
		for (const s of p.sections) if (s.type === 'heading') s.endLine = konce.get(s.line) ?? s.endLine;
	}
	return p;
}
