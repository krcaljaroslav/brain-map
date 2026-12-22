import type { StromPoznamky, UzelPoznamky } from './strom.ts';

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
