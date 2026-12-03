// Rozložení Note map (revize 0.3.0, B3): organický strom poznámky všemi směry kolem středu, v jednotkách nezávislých na pohledu.
// Čistá funkce nad StromPoznamky: stejná poznámka (strom a cesta) = stejný tvar, odchylky jen z hashe, žádný stav modulu.
// Střed tvoří kořen a jediný nadpis 1. úrovně pod ním (titul poznámky); jeho děti a ostatní děti kořene jsou hlavní větve,
// rovnoměrně po obvodu elipsy (protažené do šířky kvůli titulu) ve výsečích podle velikosti podstromu, start pootočený o zlatý
// úhel. Potomek leží od rodiče směrem svého úhlu ve výseči rodiče, délka větve klesá s hloubkou, tloušťka podle úrovně
// (dev-brief Rozložení Note map; maketa D).
import type { StromPoznamky } from './strom.ts';
import { odchylka } from './kresleni2d.ts';

export interface RozlozeniNoteMap {
	/** poloha uzlu vůči středu (jednotky) */
	x: Float64Array;
	y: Float64Array;
	/** směr větve v uzlu (rad): tečna dendritu na konci větve a výstup do potomků */
	smer: Float64Array;
	tloustka: Float64Array;
	/** 0 = střed (kořen a titulní nadpis), 1 = hlavní větev, … */
	hloubka: Int32Array;
	/** pořadí geometrické výseče kolem středu; střed -1 */
	vetev: Int32Array;
	/** uzel, ze kterého se ke uzlu kreslí větev; -1 = bez větve (střed) */
	rodicVetve: Int32Array;
	/** výseč uzlu (rad, v prostoru kruhu před protažením elipsy): směr uzlu i výseče jeho potomků leží uvnitř */
	vysecOd: Float64Array;
	vysecDo: Float64Array;
	/** protažení vodorovné osy: poloha = (x / protazeniX, y) v prostoru kruhu, kde platí výseče */
	protazeniX: number;
	/** hlavní větve v pořadí po kruhu */
	hlavni: number[];
	/** uzel, jehož text nese střed: titulní nadpis 1. úrovně, jinak kořen */
	titul: number;
	/** nejvzdálenější uzel od středu (jednotky) */
	polomer: number;
	/** obal uzlů s rezervou na popisky [x0, y0, x1, y1] (jednotky) */
	obal: [number, number, number, number];
}

export function rozlozNoteMap(strom: StromPoznamky): RozlozeniNoteMap {
	const ZLATY_UHEL = Math.PI * (3 - Math.sqrt(5));
	// délka větve podle hloubky od středu (jednotky); hlubší úrovně berou poslední hodnotu
	const DELKA = [0, 230, 150, 120, 100, 90, 80];
	// tloušťka větve podle hloubky (jednotky; px = jednotky × měřítko); věty mají vlastní
	const TLOUSTKA = [0, 13, 6.5, 3.8, 2.6, 2], TLOUSTKA_VETY = 1.3;
	// nejširší výseč potomků podle hloubky rodiče (rad): hlubší vějíře se nerozlévají napříč sousedními větvemi
	const MAX_VYSEC = [Math.PI * 2, 1.7, 1.2, 0.95, 0.8];
	// nejmenší rozestup sourozenců po oblouku (jednotky): víc dětí posune vějíř dál od rodiče
	const MEZERA = 44;
	// rezerva obalu na popisky (jednotky): obal slouží k záběru při otevření
	const REZERVA_POPISKU = 140;
	// hlavní větve leží na elipse protažené do šířky: titul uprostřed je široký, větve u vodorovné osy by pod ním zmizely
	const PROTAZENI_X = 1.6;
	const uzly = strom.uzly, n = uzly.length;
	const x = new Float64Array(n), y = new Float64Array(n), smer = new Float64Array(n), tloustka = new Float64Array(n);
	const hloubka = new Int32Array(n), vetev = new Int32Array(n).fill(-1), rodicVetve = new Int32Array(n).fill(-1);
	const uhel = new Float64Array(n), polomerUzlu = new Float64Array(n), vysecOd = new Float64Array(n), vysecDo = new Float64Array(n);
	const deti: number[][] = Array.from({ length: n }, () => []);
	for (let j = 1; j < n; j++) if (uzly[j].rodic >= 0 && uzly[j].rodic < j) deti[uzly[j].rodic].push(j);
	// váha podstromu = počet listů (preorder: děti mají vyšší index)
	const listu = new Float64Array(n);
	for (let j = n - 1; j >= 0; j--) { listu[j] = deti[j].length ? deti[j].reduce((s, d) => s + listu[d], 0) : 1; }
	const klic = (j: number) => strom.cesta + '#' + j;
	// střed: kořen a jediný nadpis 1. úrovně mezi jeho dětmi
	const stred = new Uint8Array(n);
	if (n) stred[0] = 1;
	const h1 = n ? deti[0].filter((d) => uzly[d].druh === 'nadpis' && uzly[d].uroven === 1) : [];
	if (h1.length === 1) stred[h1[0]] = 1;
	const hlavni: number[] = [];
	for (let j = 0; j < n; j++) if (!stred[j] && uzly[j].rodic >= 0 && stred[uzly[j].rodic]) hlavni.push(j);
	// hlavní větve po kruhu: výseč úměrná 1 + √listů, start pootočený o zlatý úhel (≈ jedna hodina), malá odchylka z hashe
	const vahy = hlavni.map((j) => 1 + Math.sqrt(listu[j]));
	const soucet = vahy.reduce((s, w) => s + w, 0) || 1;
	let u = -Math.PI / 2 + ZLATY_UHEL * 0.25 + odchylka(strom.cesta, 'start') * 0.15;
	hlavni.forEach((j, poradi) => {
		const sirka = (Math.PI * 2 * vahy[poradi]) / soucet;
		vysecOd[j] = u; vysecDo[j] = u + sirka;
		uhel[j] = u + sirka / 2 + odchylka(klic(j), 'uhel') * sirka * 0.12;
		polomerUzlu[j] = DELKA[1] * (1 + 0.1 * odchylka(klic(j), 'polomer'));
		hloubka[j] = 1; vetev[j] = poradi; rodicVetve[j] = uzly[j].rodic;
		u += sirka;
	});
	// potomci ve výseči rodiče (zúžené na MAX_VYSEC), dál od středu; preorder zaručí, že rodič je rozložený dřív
	for (let j = 0; j < n; j++) {
		if (stred[j] || hloubka[j] === 0 || !deti[j].length) continue;
		const d = hloubka[j], m = deti[j].length;
		const plna = vysecDo[j] - vysecOd[j], sirka = Math.min(plna, MAX_VYSEC[Math.min(d, MAX_VYSEC.length - 1)]);
		// vějíř kolem směru rodiče, posunutý dovnitř výseče rodiče: hranice výseče předka drží všichni potomci
		const od = Math.min(Math.max(uhel[j] - sirka / 2, vysecOd[j]), vysecDo[j] - sirka);
		const delka = DELKA[Math.min(d + 1, DELKA.length - 1)];
		const r = Math.max(polomerUzlu[j] + delka, (MEZERA * m) / Math.max(sirka, 0.05));
		const celkem = deti[j].reduce((s, dite) => s + Math.sqrt(listu[dite]), 0) || 1;
		let a = od;
		for (const dite of deti[j]) {
			const podil = (sirka * Math.sqrt(listu[dite])) / celkem;
			vysecOd[dite] = a; vysecDo[dite] = a + podil;
			// odchylka z hashe omezená přidělenou výsečí (jediný potomek nejvýš 0,12 rad), směr zůstane uvnitř výseče
			const rozsah = m === 1 ? Math.min(0.12, podil * 0.35) : podil * 0.15;
			uhel[dite] = a + podil / 2 + odchylka(klic(dite), 'uhel') * rozsah;
			polomerUzlu[dite] = r + delka * 0.15 * odchylka(klic(dite), 'polomer');
			hloubka[dite] = d + 1; vetev[dite] = vetev[j]; rodicVetve[dite] = j;
			a += podil;
		}
	}
	let polomer = 0, x0 = 0, y0 = 0, x1 = 0, y1 = 0;
	for (let j = 0; j < n; j++) {
		if (stred[j]) continue;
		const p = uzly[j].rodic >= 0 && !stred[rodicVetve[j]] ? rodicVetve[j] : -1;
		// hlavní větev na elipse, potomek od rodiče o rozdíl poloměrů ve směru svého úhlu (preorder: rodič má polohu dřív).
		// Krok potomka se protahuje stejně jako elipsa: v prostoru kruhu (x / PROTAZENI_X, y) je výseč konvexní kužel a součet
		// kroků se směrem uvnitř výseče z něj nevyjde; lineární protažení hranice výsečí zachová (vnuk nepřeleze sousední větev).
		if (p < 0) { x[j] = polomerUzlu[j] * PROTAZENI_X * Math.cos(uhel[j]); y[j] = polomerUzlu[j] * Math.sin(uhel[j]); }
		else { const d = polomerUzlu[j] - polomerUzlu[p]; x[j] = x[p] + d * PROTAZENI_X * Math.cos(uhel[j]); y[j] = y[p] + d * Math.sin(uhel[j]); }
		smer[j] = p < 0 ? uhel[j] : Math.atan2(y[j] - y[p], x[j] - x[p]);
		tloustka[j] = uzly[j].druh === 'veta' ? TLOUSTKA_VETY : TLOUSTKA[Math.min(hloubka[j], TLOUSTKA.length - 1)];
		polomer = Math.max(polomer, Math.hypot(x[j], y[j]));
		x0 = Math.min(x0, x[j]); y0 = Math.min(y0, y[j]); x1 = Math.max(x1, x[j]); y1 = Math.max(y1, y[j]);
	}
	// středu patří nejsilnější tloušťka (počátek hlavních větví)
	for (let j = 0; j < n; j++) if (stred[j]) tloustka[j] = TLOUSTKA[1] * 1.3;
	return {
		x, y, smer, tloustka, hloubka, vetev, rodicVetve, vysecOd, vysecDo, protazeniX: PROTAZENI_X, hlavni, polomer, titul: h1.length === 1 ? h1[0] : 0,
		obal: [x0 - REZERVA_POPISKU, y0 - REZERVA_POPISKU * 0.5, x1 + REZERVA_POPISKU, y1 + REZERVA_POPISKU * 0.5],
	};
}

// Lokální souřadnice pokračování za koncem kmene. H1 je průhledný.
// Každá skupina sourozenců si dělí výseč svého rodiče podle počtu listů.
export function rozlozRust(strom: StromPoznamky, uhly: readonly number[]) {
	const uzly = strom.uzly, n = uzly.length;
	const rodice = new Int32Array(n).fill(-1), vahy = new Float64Array(n);
	const skupiny = new Map<number, number[]>();
	for (let j = 1; j < n; j++) {
		const u = uzly[j];
		if (u.druh === 'nadpis' && u.uroven === 1) continue;
		let rodic = u.rodic;
		while (rodic > 0 && uzly[rodic].druh === 'nadpis' && uzly[rodic].uroven === 1) rodic = uzly[rodic].rodic;
		const slot = Math.min(uhly.length - 1, Math.max(0, u.vetev));
		const skupina = rodic > 0 && uzly[rodic].vetev === u.vetev ? rodic : -1 - slot;
		rodice[j] = skupina;
		const deti = skupiny.get(skupina);
		if (deti) deti.push(j); else skupiny.set(skupina, [j]);
	}
	for (let j = n - 1; j > 0; j--) {
		vahy[j] ||= 1;
		if (rodice[j] > 0) vahy[rodice[j]] += vahy[j];
	}
	const x = new Float64Array(n), y = new Float64Array(n), uhel = new Float64Array(n);
	const sirky = new Float64Array(n), hloubka = new Uint16Array(n);
	for (const [rodic, deti] of skupiny) {
		const zaklad = rodic < 0 ? uhly[-1 - rodic] : uhel[rodic];
		const sirka = rodic < 0 ? 0.8 * 2 * Math.PI / uhly.length : Math.min(sirky[rodic], 1.4);
		const soucet = deti.reduce((s,j) => s + Math.sqrt(vahy[j]), 0);
		let od = zaklad - sirka / 2;
		for (const j of deti) {
			sirky[j] = sirka * Math.sqrt(vahy[j]) / soucet;
			uhel[j] = od + sirky[j] / 2;
			hloubka[j] = rodic < 0 ? 1 : hloubka[rodic] + 1;
			const krok = 0.46 * Math.pow(0.54, hloubka[j] - 1);
			x[j] = (rodic < 0 ? 0 : x[rodic]) + krok * Math.cos(uhel[j]);
			y[j] = (rodic < 0 ? 0 : y[rodic]) + krok * Math.sin(uhel[j]);
			od += sirky[j];
		}
	}
	return { x, y, uhel, rodice, hloubka };
}
