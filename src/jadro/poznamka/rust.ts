// Jednotky prahů jsou CSS px rozestupu poznámky, včetně perspektivy.
export const P_MAX = 8;
export function omezNasobek(p: number) {
	return Number.isFinite(p) ? Math.min(P_MAX, Math.max(1, p)) : 1;
}

export function ucinnePrahy(kDetail: number, jednotka: number, p: number) {
	const kOd = omezNasobek(p) * kDetail, vOd = kOd * jednotka;
	const vPlne = 1.5 * vOd;
	const f = Math.max(1, vPlne / 400);
	const cil = 650 * f, vetveOd = 400 * f;
	return { jednotka, kOd, vOd, vPlne, f, vetveOd, vetvePlne: cil, nadpisyOd: 520 * f, nadpisyPlne: cil,
		odrazky: 1200 * f, vety: 3000 * f, cil, odhlaseni: 0.8 * vetveOd };
}

export function hlavniUroven(nadpisy: readonly {level: number}[]) {
	return nadpisy.reduce((nej, h) => h.level >= 2 ? Math.min(nej, h.level) : nej, Infinity);
}

export function pocetSlotu(k1: number) {
	return k1 > 16 ? 17 : Math.max(1, k1);
}

export function platneBezDetailu(indexy: unknown, pocet: number): indexy is number[] {
	return Array.isArray(indexy) && indexy.every(i => Number.isInteger(i) && i >= 0 && i < pocet);
}
