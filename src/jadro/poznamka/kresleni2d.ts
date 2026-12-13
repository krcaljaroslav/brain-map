// Kreslení 2D (revize Note map 0.3.0, B3): dendrit sdílený s větvemi vaultu (kresliVetev v mapa.ts) a kreslení Note map
// nad rozložením (rozlozeni.ts) do kontextu plátna. Modul nedrží stav: pomocná pole dendritu si instance vytvoří sama
// (vytvorBufferDendritu) a předává je. Text jde jen na plátno (fillText); do DOM nic nepíše.
import type { StromPoznamky, UzelPoznamky } from './strom.ts';
import type { RozlozeniNoteMap } from './rozlozeni.ts';

/** Body a normály jedné větve: stále stejná pole na instanci (alokace na každou větev stála na telefonu milisekundy); délka = nejvíc kusů větve + 1. */
export interface BufferDendritu { x: Float64Array; y: Float64Array; nx: Float64Array; ny: Float64Array }
export function vytvorBufferDendritu(): BufferDendritu {
	const maxKusu = 24;
	return { x: new Float64Array(maxKusu + 1), y: new Float64Array(maxKusu + 1), nx: new Float64Array(maxKusu + 1), ny: new Float64Array(maxKusu + 1) };
}

function hash32(text: string) {
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
	return h >>> 0;
}
/** Deterministická odchylka -1..1 z textu a soli (FNV-1a): tvar mapy se mezi načteními nemění. */
export function odchylka(text: string, sul: string) {
	return (hash32(text + '|' + sul) / 4294967295) * 2 - 1;
}

function ridiciBodOd(a: number, smer: number, delka: number) { return a + smer * delka * 0.38; }
function ridiciBodDo(b: number, smer: number, delka: number) { return b - smer * delka * 0.3; }

function amplitudaVlny(delka: number, sul: string) {
	return delka * 0.05 * (1 + 0.4 * odchylka(sul, 'vlna'));
}

/** Meze v lokálních jednotkách. sin(πt) ≤ 4t(1-t), součet vah dvou vnitřních řídicích bodů je 3t(1-t). */
export function rozsahDendritu(ax: number, ay: number, ua: number, bx: number, by: number, ub: number, sul: string) {
	const d = Math.hypot(bx - ax, by - ay);
	const rezerva = amplitudaVlny(d, sul) * 4 / 3;
	const cx = ridiciBodOd(ax, Math.cos(ua), d), cy = ridiciBodOd(ay, Math.sin(ua), d);
	const ex = ridiciBodDo(bx, Math.cos(ub), d), ey = ridiciBodDo(by, Math.sin(ub), d);
	// Rozpůlení Béziera zpřesní obálku u konce téměř svislé větve (výřez může protínat jen popisek).
	const mez = (a: number, b: number, c: number, e: number, vol: typeof Math.min) => {
		const ac = (a+c)/2, ce = (c+e)/2, eb = (e+b)/2;
		return vol(a, ac, (ac+ce)/2, (ce+eb)/2, eb, b);
	};
	return {x0: mez(ax,bx,cx-rezerva,ex-rezerva,Math.min), x1: mez(ax,bx,cx+rezerva,ex+rezerva,Math.max),
		y0: mez(ay,by,cy-rezerva,ey-rezerva,Math.min), y1: mez(ay,by,cy+rezerva,ey+rezerva,Math.max)};
}

// Body a normály dendritu (bezierova křivka zvlněná po délce, viz kresliDendrit) do buf; vrací počet kusů, -1 = větev kratší
// než 0,5 (nekreslí se). Sdílí 2D (kresliDendrit) a pásy Note map ve 3D (mozek3d.ts): tytéž parametry vlnění v obou pohledech.
export function bodyDendritu(buf: BufferDendritu, ax: number, ay: number, uaVstup: number | null, bx: number, by: number, ub: number, sul: string) {
	const delka = Math.hypot(bx - ax, by - ay);
	if (delka < 0.5) return -1;
	const ua = uaVstup === null ? Math.atan2(by - ay, bx - ax) : uaVstup;
	const c1x = ridiciBodOd(ax, Math.cos(ua), delka), c1y = ridiciBodOd(ay, Math.sin(ua), delka);
	const c2x = ridiciBodDo(bx, Math.cos(ub), delka), c2y = ridiciBodDo(by, Math.sin(ub), delka);
	const kusu = Math.min(buf.x.length - 1, Math.max(6, Math.round(delka / 14)));
	const amplituda = amplitudaVlny(delka, sul);
	const vln = (1.5 + odchylka(sul, 'frekvence') * 0.5) * Math.PI * 2, faze = odchylka(sul, 'faze') * Math.PI;
	const bodX = buf.x, bodY = buf.y, normX = buf.nx, normY = buf.ny;
	for (let s = 0; s <= kusu; s++) {
		const t = s / kusu, mt = 1 - t;
		const x = mt * mt * mt * ax + 3 * mt * mt * t * c1x + 3 * mt * t * t * c2x + t * t * t * bx;
		const y = mt * mt * mt * ay + 3 * mt * mt * t * c1y + 3 * mt * t * t * c2y + t * t * t * by;
		let dx = 3 * mt * mt * (c1x - ax) + 6 * mt * t * (c2x - c1x) + 3 * t * t * (bx - c2x);
		let dy = 3 * mt * mt * (c1y - ay) + 6 * mt * t * (c2y - c1y) + 3 * t * t * (by - c2y);
		const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
		const vlna = amplituda * Math.sin(t * Math.PI) * Math.sin(t * vln + faze);
		bodX[s] = x - dy * vlna; bodY[s] = y + dx * vlna; normX[s] = -dy; normY[s] = dx;
	}
	return kusu;
}
// Větev jako dendrit: zúžený tah podél bezierovy křivky, která se po délce zvlní (amplituda roste s délkou, na koncích
// mizí; tvar drží hash soli - u vaultu cesta uzlu, u Note map cesta poznámky a uzel -, takže se mezi načteními nemění). Vzdálené
// větve jsou slabší a s širším, měkčím okrajem. ua = směr výstupu z počátku (null = přímo k cíli), ub = směr příchodu do cíle;
// tA, tB = tloušťka počátku a konce v px před omezením. Vault volá funkci s hodnotami, které dřív počítal kresliVetev sám,
// takže výstup pro vault je stejný (D4, otisk volání plátna v tests/validace-nm-2d.sh).
export function kresliDendrit(c: CanvasRenderingContext2D, buf: BufferDendritu, ax: number, ay: number, uaVstup: number | null, bx: number, by: number, ub: number,
	tA: number, tB: number, barva: string, alfa: number, jas: number, sul: string) {
	const kusu = bodyDendritu(buf, ax, ay, uaVstup, bx, by, ub, sul);
	if (kusu < 0) return 0;
	const bodX = buf.x, bodY = buf.y, normX = buf.nx, normY = buf.ny;
	const w1 = Math.min(28, Math.max(0.5, tB));
	const w0 = Math.min(34, Math.max(w1, Math.min(tA * 0.85, w1 * 1.8)));
	c.strokeStyle = barva;
	const polylinie = () => { c.beginPath(); c.moveTo(bodX[0], bodY[0]); for (let s = 1; s <= kusu; s++) c.lineTo(bodX[s], bodY[s]); };
	if (w0 < 2.2) {
		c.globalAlpha = alfa * 0.55 * jas;
		c.lineWidth = w1;
		polylinie(); c.stroke();
		return kusu;
	}
	// zúžený tah jako výplň mezi dvěma odsazenými křivkami (úseky s kulatými konci dělaly v aditivním režimu korálky)
	c.fillStyle = barva;
	c.globalAlpha = alfa * 0.6 * jas;
	c.beginPath();
	for (let s = 0; s <= kusu; s++) { const w = (w0 + (w1 - w0) * s / kusu) / 2; c.lineTo(bodX[s] + normX[s] * w, bodY[s] + normY[s] * w); }
	for (let s = kusu; s >= 0; s--) { const w = (w0 + (w1 - w0) * s / kusu) / 2; c.lineTo(bodX[s] - normX[s] * w, bodY[s] - normY[s] * w); }
	c.closePath(); c.fill();
	c.beginPath(); c.arc(ax, ay, w0 / 2, 0, Math.PI * 2); c.fill();
	c.globalAlpha = alfa * 0.14 * (1 + (1 - jas) * 1.5);
	c.lineWidth = w0 * 2.6 * (1 + (1 - jas) * 0.8);
	polylinie(); c.stroke();
	return kusu;
}

// --- Note map ---
/**
 * Sémantický zoom (prahy z makety D, d.js vidPol = SC >= 0.7, vidVeta = SC >= 1.6): z = 0,42 při otevření (priblizeni 1);
 * pod 0,7 jen nadpisy a větvičky bez textu, od 0,7 text odrážek a odstavců a věty jako větvičky, od 1,6 text vět. Porovnání
 * s tolerancí 1e-9 (bez modulové konstanty, jádro nedrží stav modulu): úroveň 160 % z přepínače (k / kOtevreni) vyjde v plovoucí čárce o 1e-16 pod 1,6.
 */
export function prahyZoomu() { return { otevreni: 0.42, text: 0.7, vety: 1.6 }; }

export interface ObdelnikPopisku { id: number; x0: number; y0: number; x1: number; y1: number }
export interface BodNaPlatne { id: number; x: number; y: number; r: number }
export interface VstupNoteMap {
	strom: StromPoznamky;
	roz: RozlozeniNoteMap;
	/** poloha uzlů na plátně (px), spočítaná hostitelem z rozložení a pohledu */
	bodX: Float64Array;
	bodY: Float64Array;
	/** px na jednotku rozložení (tloušťka větví) */
	m: number;
	/** měřítko pohledu vůči měřítku při otevření (1 = právě otevřená); sémantický zoom z = 0,42 × priblizeni */
	priblizeni: number;
	/** odstíny hlavních větví 0-15; základ pro předsíň, souhrn a další větve */
	barvy: readonly string[];
	sirka: number;
	vyska: number;
	/** volná plocha pro popisky [x0, y0, x1, y1] (px): plátno bez okrajů, které zakrývá hostitel; chybí = celé plátno */
	plochaPopisku?: readonly [number, number, number, number];
	/** vybraný uzel Note map, -1 = žádný */
	vybrany: number;
	buf: BufferDendritu;
	sirkaTextu(c: CanvasRenderingContext2D, text: string, pismo: string): number;
}
export interface VysledekNoteMap { z: number; popisky: ObdelnikPopisku[]; body: BodNaPlatne[]; vynechano: number }

function zkrat(text: string, max: number) {
	const jednoradkovy = text.replace(/\s+/g, ' ').trim();
	if (jednoradkovy.length <= max) return jednoradkovy;
	return jednoradkovy.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
}
// piktogram typu u příloh a úkolů (drill #21); emoji na začátku nadpisu je už součástí textu
export function textPopisku(uzel: UzelPoznamky) {
	const predpona = uzel.druh === 'priloha' ? (uzel.ikona === 'obrazek' ? '🖼 ' : '📎 ') : uzel.ikona === 'ukol' ? '☐ ' : uzel.ikona === 'ukol-hotovo' ? '☑ ' : '';
	return predpona + zkrat(uzel.text, uzel.druh === 'nadpis' || uzel.druh === 'koren' ? 42 : 48);
}
// titul uprostřed: kratší, aby nezakryl začátky hlavních větví
function textTitulu(uzel: UzelPoznamky) {
	return zkrat(uzel.text, 32);
}
function hexNaRgb(hex: string) {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function svetlejsi(hex: string, podil: number) {
	return `rgba(${hexNaRgb(hex).map((v) => Math.round(v + (255 - v) * podil)).join(',')},1)`;
}
/** Uzel je při zoomu z vidět: věty až od prahu textu (jako větvička), ostatní vždy. */
export function uzelViditelny(uzel: UzelPoznamky, z: number) { return uzel.druh !== 'veta' || z >= prahyZoomu().text - 1e-9; }
/** Popisek uzlu je při zoomu z vidět: střed a nadpisy vždy, odrážky a odstavce od prahu textu, věty od prahu vět. */
export function popisekViditelny(uzel: UzelPoznamky, z: number) {
	if (uzel.druh === 'koren' || uzel.druh === 'nadpis') return true;
	if (uzel.druh === 'veta') return z >= prahyZoomu().vety - 1e-9;
	return z >= prahyZoomu().text - 1e-9;
}
function pismo(uzel: UzelPoznamky, hloubka: number) {
	if (hloubka === 0) return '700 20px system-ui, sans-serif';
	if (uzel.druh === 'nadpis') return hloubka === 1 ? '600 19px system-ui, sans-serif' : '600 16px system-ui, sans-serif';
	if (uzel.druh === 'veta') return '400 11.4px system-ui, sans-serif';
	return '400 14.5px system-ui, sans-serif';
}
function velikostPisma(p: string) { return parseFloat(p.split(' ')[1]); }

/**
 * Viditelné uzly Note map při zoomu z (1 = kreslí se): střed nese jen titul, uzel bez hloubky mimo střed (rodič mimo pořadí
 * stromu) se nekreslí, věty až od prahu textu a jen pod viditelným rodičem. Sdílí 2D (kresliNoteMapu) i 3D (mozek3d.ts).
 */
export function viditelneUzlyNoteMap(strom: StromPoznamky, roz: RozlozeniNoteMap, z: number): Uint8Array {
	const uzly = strom.uzly, n = uzly.length, viditelny = new Uint8Array(n);
	for (let j = 0; j < n; j++) {
		const vStredu = roz.hloubka[j] === 0;
		viditelny[j] = vStredu ? (j === roz.titul ? 1 : 0) : uzelViditelny(uzly[j], z) && roz.rodicVetve[j] >= 0 && (roz.hloubka[roz.rodicVetve[j]] === 0 || viditelny[roz.rodicVetve[j]]) ? 1 : 0;
	}
	return viditelny;
}
/** Barva uzlu Note map: odstín hlavní větve, předsíň a souhrn v základu. */
export function barvaUzluNoteMap(strom: StromPoznamky, barvy: readonly string[], j: number) {
	return barvy[strom.uzly[j].vetev] ?? barvy[0];
}
/**
 * Popisky Note map na plátno c nad body bodX/bodY (px; uzel s NaN se přeskočí): střed, vybraný uzel, nadpisy od mělkých,
 * pak ostatní v pořadí stromu, s kolizní mřížkou ve volné ploše. Nejvýš rozpocet popisků (2D bez stropu, 3D rozpočet podle
 * přiblížení); co se nevejde nebo přesáhne rozpočet, počítá vynechano. Text jen přes fillText.
 */
export function kresliPopiskyNoteMap(c: CanvasRenderingContext2D, v: VstupNoteMap, z: number, viditelny: Uint8Array, rozpocet = Infinity) {
	const { strom, roz, bodX, bodY, m } = v;
	const uzly = strom.uzly, n = uzly.length;
	const barvaUzlu = (j: number) => barvaUzluNoteMap(strom, v.barvy, j);
	// popisky: střed, vybraný uzel, nadpisy od mělkých, pak ostatní v pořadí stromu. Text vybraného uzlu podléhá prahu jako ostatní
	// (B5 k2, maketa D): pod prahem zůstane jen zvýraznění bodu (bílý kroužek výše) a text v panelu výběru
	const poradi: number[] = [];
	for (let j = 0; j < n; j++) if (viditelny[j] && popisekViditelny(uzly[j], z) && Number.isFinite(bodX[j]) && Number.isFinite(bodY[j])) poradi.push(j);
	const priorita = (j: number) => (roz.hloubka[j] === 0 ? 0 : j === v.vybrany ? 1 : uzly[j].druh === 'nadpis' ? 2 + roz.hloubka[j] : 20);
	poradi.sort((a, b) => priorita(a) - priorita(b) || a - b);
	const zabrane: number[][] = [], popisky: ObdelnikPopisku[] = [];
	const [px0, py0, px1, py1] = v.plochaPopisku ?? [0, 0, v.sirka, v.vyska];
	const volno = (x0: number, y0: number, x1: number, y1: number) => x0 >= px0 && y0 >= py0 && x1 <= px1 && y1 <= py1
		&& !zabrane.some((o) => x0 < o[2] && x1 > o[0] && y0 < o[3] && y1 > o[1]);
	let vynechano = 0;
	c.textBaseline = 'middle';
	for (const j of poradi) {
		if (popisky.length >= rozpocet) { vynechano++; continue; }
		const uzel = uzly[j], hloubka = roz.hloubka[j], p = pismo(uzel, hloubka), velikost = velikostPisma(p);
		const text = hloubka === 0 ? textTitulu(uzel) : textPopisku(uzel), w = v.sirkaTextu(c, text, p), h = velikost * 0.65;
		const r = hloubka === 0 ? 0 : Math.min(7, Math.max(2, roz.tloustka[j] * m * 0.55)) + 6;
		const vpravo = Math.cos(roz.smer[j]) >= 0;
		const kandidati = hloubka === 0 ? [[bodX[j] - w / 2, bodY[j]]]
			: [0, -1.25, 1.25, -2.5, 2.5].map((posun) => [vpravo ? bodX[j] + r : bodX[j] - r - w, bodY[j] + posun * velikost]);
		let misto: number[] | null = null;
		for (const [x, y] of kandidati) if (volno(x - 4, y - h - 2, x + w + 4, y + h + 2)) { misto = [x, y]; break; }
		if (!misto) { vynechano++; continue; }
		const [x, y] = misto;
		zabrane.push([x - 4, y - h - 2, x + w + 4, y + h + 2]);
		popisky.push({ id: j, x0: x, y0: y - velikost * 0.6, x1: x + w, y1: y + velikost * 0.6 });
		c.font = p;
		if (hloubka === 0) {
			c.globalAlpha = 0.85; c.fillStyle = 'rgba(10,14,30,0.92)';
			c.fillRect(x - 12, y - velikost * 0.9, w + 24, velikost * 1.8);
			c.globalAlpha = 0.55; c.strokeStyle = svetlejsi(v.barvy[0], 0.85); c.lineWidth = 1.2;   // rámeček titulu: zesvětlená barva první větve (ne pevná Aurora)
			c.strokeRect(x - 12, y - velikost * 0.9, w + 24, velikost * 1.8);
		}
		c.globalAlpha = 1;
		c.lineWidth = 3; c.strokeStyle = 'rgba(4,6,16,0.9)';
		c.strokeText(text, x, y);
		c.fillStyle = hloubka === 0 ? '#ffffff' : uzel.druh === 'nadpis' && hloubka === 1 ? svetlejsi(barvaUzlu(j), 0.2) : svetlejsi(barvaUzlu(j), uzel.druh === 'veta' ? 0.55 : 0.75);
		c.fillText(text, x, y);
	}
	return { popisky, vynechano };
}

/**
 * Nakreslí Note map do c (hostitel předtím ztlumí okolí): větve dendritem jako vault (aditivně), body uzlů, pak popisky
 * s kolizní mřížkou - co se nevejde celé do volné plochy (plochaPopisku, jinak plátno) nebo by překrylo jiný popisek, se vynechá
 * (počet ve vynechano).
 */
export function kresliNoteMapu(c: CanvasRenderingContext2D, v: VstupNoteMap): VysledekNoteMap {
	const { strom, roz, bodX, bodY, m } = v;
	const z = prahyZoomu().otevreni * v.priblizeni;
	const uzly = strom.uzly, n = uzly.length;
	const barvaUzlu = (j: number) => barvaUzluNoteMap(strom, v.barvy, j);
	const viditelny = viditelneUzlyNoteMap(strom, roz, z);
	c.save();
	c.lineCap = 'round'; c.lineJoin = 'round';
	c.globalCompositeOperation = 'lighter';
	for (let j = 0; j < n; j++) {
		const p = roz.rodicVetve[j];
		if (p < 0 || !viditelny[j]) continue;
		const alfa = uzly[j].druh === 'veta' ? 0.5 : roz.hloubka[j] <= 1 ? 1 : 0.85;
		kresliDendrit(c, v.buf, bodX[p], bodY[p], roz.hloubka[p] === 0 ? null : roz.smer[p], bodX[j], bodY[j], roz.smer[j],
			roz.tloustka[p] * m, roz.tloustka[j] * m, barvaUzlu(j), alfa, 1, strom.cesta + '#' + j);
	}
	c.globalCompositeOperation = 'source-over';
	const body: BodNaPlatne[] = [];
	for (let j = 0; j < n; j++) {
		if (!viditelny[j] || roz.hloubka[j] === 0) continue;
		const r = Math.min(7, Math.max(2, roz.tloustka[j] * m * 0.55));
		c.globalAlpha = 1;
		c.fillStyle = barvaUzlu(j);
		c.beginPath(); c.arc(bodX[j], bodY[j], r, 0, Math.PI * 2); c.fill();
		if (roz.hloubka[j] === 1 || j === v.vybrany) {
			c.strokeStyle = j === v.vybrany ? '#ffffff' : barvaUzlu(j); c.lineWidth = j === v.vybrany ? 2 : 1.5;
			c.beginPath(); c.arc(bodX[j], bodY[j], r + 3.5, 0, Math.PI * 2); c.stroke();
		}
		body.push({ id: j, x: bodX[j], y: bodY[j], r: Math.max(r + 3.5, 6) });
	}
	const { popisky, vynechano } = kresliPopiskyNoteMap(c, v, z, viditelny);
	c.restore();
	return { z, popisky, body, vynechano };
}

/** Uzel Note map pod bodem plátna: nejdřív body (nejbližší), pak popisky; -1 = nic. */
export function zasahNoteMap(vysledek: VysledekNoteMap, x: number, y: number) {
	let nej = -1, nejD = Infinity;
	for (const b of vysledek.body) { const d = Math.hypot(b.x - x, b.y - y); if (d <= Math.max(b.r + 4, 12) && d < nejD) { nejD = d; nej = b.id; } }
	if (nej >= 0) return nej;
	for (const o of vysledek.popisky) if (x >= o.x0 && x <= o.x1 && y >= o.y0 && y <= o.y1) return o.id;
	return -1;
}
