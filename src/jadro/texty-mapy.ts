// Jediný výchozí slovník mapy, nezávislý na jazyce hostitele.
export interface TextyMapy {
	popisMapy: string;
	popisMapy3d: string;
	hledat: string;
	hledatPopis: string;
	meridloTitulek: string;
	celek: string;
	detail: string;
	detailTitulek: string;
	celekTitulek: string;
	nastaveni: string;
	pohled: string;
	zavislosti: string;
	tagLinks: string;
	allTags: string;
	tags: string;
	notes: string;
	ostatni: string;
	hloubka: string;
	krouzeni: string;
	rozbalitVse: string;
	sbalitVse: string;
	obnovit: string;
	obnovitTitulek: string;
	paleta: string;
	palety: readonly string[];
	napoveda2d: string;
	napoveda3d: string;
	nacitam: string;
	zrusitVyber: string;
	zpet: string;
	dalsich(pocet: number): string;
	sbalit: string;
	rozbalit: string;
	otevritPoznamku: string;
	korenVaultu: string;
	souboru(pocet: number): string;
	odchozich: string;
	prichozich: string;
	nicNenalezeno: string;
	vazbyOff: string;
	vazbyPocet(zobrazeno: number, celkem: number): string;
	prvniSnimek(ms: string): string;
	snimekVyberu(ms: string): string;
	nelze3d(duvod: string): string;
	bez3dVPluginu: string;
	bezWebgl: string;
	ztracenWebgl: string;
	selhalWebgl: string;
	pocitam3d: string;
	nacteniSelhalo(zprava: string): string;
	neplatnaData: string;
}

export function vychoziTextyMapy(locale = 'en'): TextyMapy {
 return {
  popisMapy: 'Mind map of the vault',
  popisMapy3d: 'Mind map of the vault in 3D',
  hledat: 'Search notes',
  hledatPopis: 'Search the map',
  meridloTitulek: 'Meter: first frame, selection frame, memory',
  celek: 'Overview',
  detail: 'Detail',
  detailTitulek: 'Fly to the selected node',
  celekTitulek: 'Back to the whole map',
  nastaveni: 'Settings',
  pohled: 'View',
  zavislosti: 'Dependencies',
  tagLinks: 'Tag links',
  allTags: 'All tags',
  tags: 'Tags',
  notes: 'Notes',
  ostatni: 'Other files',
  hloubka: 'Depth (3D)',
  krouzeni: 'Orbit when idle',
  rozbalitVse: 'Expand all',
  sbalitVse: 'Collapse all',
  obnovit: 'Refresh map',
  obnovitTitulek: 'Refresh map from vault',
  paleta: 'Palette',
  palety: ['Aurora', 'Neon night', 'Coral and amber'],
  napoveda2d: 'Click selects. Double-click or long press collapses a folder and opens a note. Wheel and two fingers zoom, dragging pans.',
  napoveda3d: 'Dragging rotates, two fingers zoom and pan (on PC the wheel, right button or Shift + drag). Tapping a point selects it and flies to it, tapping empty space clears the selection. Keys: R overview, F to selected, Esc clear, WASD + Q/E fly (Shift faster).',
  nacitam: 'Loading map…',
  zrusitVyber: 'Clear selection',
  zpet: 'Back',
  dalsich: (pocet) => `and ${pocet} more`,
  sbalit: 'Collapse',
  rozbalit: 'Expand',
  otevritPoznamku: 'Open note',
  korenVaultu: '(vault root)',
  souboru: (pocet) => pocet === 1 ? 'file' : 'files',
  odchozich: 'outgoing',
  prichozich: 'incoming',
  nicNenalezeno: 'Nothing found',
  vazbyOff: 'Off',
  vazbyPocet: (zobrazeno, celkem) => `${new Intl.NumberFormat(locale).format(zobrazeno)} of ${new Intl.NumberFormat(locale).format(celkem)}`,
  prvniSnimek: (ms) => `1st frame ${ms} ms`,
  snimekVyberu: (ms) => `selection ${ms} ms`,
  nelze3d: (duvod) => `3D view is not available here: ${duvod}. The map stays in 2D.`,
  bez3dVPluginu: '3D is not yet available in this plugin',
  bezWebgl: 'WebGL is unavailable',
  ztracenWebgl: 'WebGL context lost',
  selhalWebgl: 'WebGL failed: ',
  pocitam3d: 'Computing 3D layout…',
  nacteniSelhalo: (zprava) => `The map could not be loaded: ${zprava}.`,
  neplatnaData: 'invalid data shape',

 };
}

export interface TextyHistorie {
	historie: string;
	historieStop: string;
 historieRychlostPopis: string;
 historieRychlost(rychlost: number, zbyva: number): string;
	historieVarovani: string;
	historieStitek(cas: number, pocet: number): string;
}
export function vychoziTextyHistorie(jazyk = 'en'): TextyHistorie {
 return {
  historie: 'Play vault history (Space pauses)',
  historieStop: 'Stop vault history',
  historieRychlostPopis: 'History playback speed in files per second',
  historieRychlost: (rychlost, zbyva) => `${new Intl.NumberFormat(jazyk, { maximumSignificantDigits: 2 }).format(rychlost)} files/s · ~${new Intl.NumberFormat(jazyk).format(zbyva)} s left`,
  historieVarovani: 'Most files share the same creation day. These dates may not reflect the actual vault history.',
  historieStitek: (cas, pocet) => `${new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(cas)} · ${new Intl.NumberFormat('en').format(pocet)} ${pocet === 1 ? 'file' : 'files'}`,
 };
}

// Česká větev společného slovníku (#22): web ji volí podle jazyka prohlížeče, plugin ji nepředává a zůstává anglicky.
// Výchozí slovníky výše se podle parametru jazyka nemění v textu, jen ve formátu čísel; čeština má proto vlastní funkce.
function ceskySouboru(pocet: number): string { return pocet === 1 ? 'soubor' : pocet >= 2 && pocet <= 4 ? 'soubory' : 'souborů'; }

export function ceskeTextyMapy(): TextyMapy {
 const cislo = new Intl.NumberFormat('cs');
 return {
  popisMapy: 'Myšlenková mapa vaultu',
  popisMapy3d: 'Myšlenková mapa vaultu ve 3D',
  hledat: 'Hledat poznámku',
  hledatPopis: 'Hledat v mapě',
  meridloTitulek: 'Měřidlo: první snímek, snímek výběru, paměť',
  celek: 'Celek',
  detail: 'Detail',
  detailTitulek: 'Přiletět k vybranému uzlu',
  celekTitulek: 'Zpět na celou mapu',
  nastaveni: 'Nastavení',
  pohled: 'Pohled',
  zavislosti: 'Závislosti',
  tagLinks: 'Vazby tagů',
  allTags: 'Všechny tagy',
  tags: 'Tagy',
  notes: 'Poznámky',
  ostatni: 'Ostatní soubory',
  hloubka: 'Hloubka (3D)',
  krouzeni: 'Kroužení v klidu',
  rozbalitVse: 'Rozbalit vše',
  sbalitVse: 'Sbalit vše',
  obnovit: 'Obnovit mapu',
  obnovitTitulek: 'Obnovit mapu z vaultu',
  paleta: 'Paleta',
  palety: ['Polární záře', 'Neonová noc', 'Korál a jantar'],
  napoveda2d: 'Klik vybere. Dvojklik nebo podržení sbalí složku a otevře poznámku. Kolečko a dva prsty přibližují, tažení posouvá.',
  napoveda3d: 'Tažení otáčí, dva prsty přibližují a posouvají (na PC kolečko, pravé tlačítko nebo Shift + tažení). Ťuknutí na bod ho vybere a přiletí k němu, ťuknutí do prázdna výběr zruší. Klávesy: R celek, F k vybranému, Esc zrušit, WASD + Q/E let (Shift rychleji).',
  nacitam: 'Načítám mapu…',
  zrusitVyber: 'Zrušit výběr',
  zpet: 'Zpět',
  dalsich: (pocet) => `a dalších ${pocet}`,
  sbalit: 'Sbalit',
  rozbalit: 'Rozbalit',
  otevritPoznamku: 'Otevřít poznámku',
  korenVaultu: '(kořen vaultu)',
  souboru: ceskySouboru,
  odchozich: 'odchozích',
  prichozich: 'příchozích',
  nicNenalezeno: 'Nic nenalezeno',
  vazbyOff: 'Vypnuto',
  vazbyPocet: (zobrazeno, celkem) => `${cislo.format(zobrazeno)} z ${cislo.format(celkem)}`,
  prvniSnimek: (ms) => `1. snímek ${ms} ms`,
  snimekVyberu: (ms) => `výběr ${ms} ms`,
  nelze3d: (duvod) => `3D pohled tu nejde: ${duvod}. Mapa zůstává ve 2D.`,
  bez3dVPluginu: '3D v tomto pluginu zatím není',
  bezWebgl: 'WebGL není dostupné',
  ztracenWebgl: 'kontext WebGL se ztratil',
  selhalWebgl: 'WebGL selhalo: ',
  pocitam3d: 'Počítám 3D rozložení…',
  nacteniSelhalo: (zprava) => `Mapu se nepodařilo načíst: ${zprava}.`,
  neplatnaData: 'neplatný tvar dat',
 };
}

export function ceskeTextyHistorie(): TextyHistorie {
 const cislo = new Intl.NumberFormat('cs'), rychlost = new Intl.NumberFormat('cs', { maximumSignificantDigits: 2 });
 const mesic = new Intl.DateTimeFormat('cs', { month: 'short', year: 'numeric', timeZone: 'UTC' });
 return {
  historie: 'Přehrát historii vaultu (mezerník pozastaví)',
  historieStop: 'Zastavit historii vaultu',
  historieRychlostPopis: 'Rychlost přehrávání historie v souborech za sekundu',
  historieRychlost: (souboruZaS, zbyva) => `${rychlost.format(souboruZaS)} souborů/s · zbývá ~${cislo.format(zbyva)} s`,
  historieVarovani: 'Většina souborů má stejný den vzniku. Tato data nemusí odpovídat skutečné historii vaultu.',
  historieStitek: (cas, pocet) => `${mesic.format(cas)} · ${cislo.format(pocet)} ${ceskySouboru(pocet)}`,
 };
}

// Note map (revize 0.3.0, B3): vlastní slovník jako historie, aby výčet klíčů TextyMapy zůstal beze změny.
export interface TextyNoteMap {
	noteMap: string;
	zavritNoteMap: string;
	stropUzlu(uzlu: number, strop: number): string;
	zmizela: string;
	/** B5: návrat z Note map do vaultu (tlačítko u přepínačů úrovní) */
	zpetDoVaultu: string;
	/** B5: přepínače úrovní sémantického zoomu (nadpisy, odrážky, věty) a jejich skupina */
	urovne: readonly [string, string, string];
	urovneSkupina: string;
	/** B5: nastavení vstupu do Note map (A tlačítko, B přiblížení) a prahu přiblížení */
	vstup: string;
	vstupTlacitkem: string;
	vstupPriblizenim: string;
	prahVstupu: string;
	prahNapoveda: string;
}
export function vychoziTextyNoteMap(jazyk = 'en'): TextyNoteMap {
 return {
  noteMap: 'Note map',
  zavritNoteMap: 'Close note map',
  stropUzlu: (uzlu, strop) => `The note is too large for sentences (${new Intl.NumberFormat(jazyk).format(uzlu)} nodes, limit ${new Intl.NumberFormat(jazyk).format(strop)}). Sentences are hidden.`,
  zmizela: 'The note is no longer in the vault. Note map closed.',
  zpetDoVaultu: 'Back to vault',
  urovne: ['Headings', 'Bullets', 'Sentences'],
  urovneSkupina: 'Note map detail',
  vstup: 'Open note map',
  vstupTlacitkem: 'With the Note map button',
  vstupPriblizenim: 'By zooming in on a note',
  prahVstupu: 'Zoom-in threshold',
  prahNapoveda: 'Share of the screen the note map would cover when it opens by zooming in.',
 };
}
export function ceskeTextyNoteMap(): TextyNoteMap {
 const cislo = new Intl.NumberFormat('cs');
 return {
  noteMap: 'Note map',
  zavritNoteMap: 'Zavřít Note map',
  stropUzlu: (uzlu, strop) => `Poznámka je na věty moc velká (${cislo.format(uzlu)} uzlů, strop ${cislo.format(strop)}). Věty jsou skryté.`,
  zmizela: 'Poznámka už ve vaultu není. Note map je zavřená.',
  zpetDoVaultu: 'Zpět do vaultu',
  urovne: ['Nadpisy', 'Odrážky', 'Věty'],
  urovneSkupina: 'Podrobnost Note map',
  vstup: 'Otevření Note map',
  vstupTlacitkem: 'Tlačítkem Note map',
  vstupPriblizenim: 'Přiblížením poznámky',
  prahVstupu: 'Práh přiblížení',
  prahNapoveda: 'Podíl obrazovky, který Note map zabere, když se otevře přiblížením.',
 };
}
