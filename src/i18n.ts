import { ceskeTextyHistorie, vychoziTextyHistorie, type TextyHistorie } from './jadro/texty-mapy.ts';
import { ceskeTextyMapy, vychoziTextyMapy, type TextyMapy } from './jadro/texty-mapy.ts';
import { ceskeTextyNoteMap, vychoziTextyNoteMap, type TextyNoteMap } from './jadro/texty-mapy.ts';

const EN = {
  nazevPohledu: 'Brain Map',
  prikazOtevrit: 'Open map',
  prikazObnovit: 'Refresh map',
  prikazExport: 'Export diagnostics',
  obnovit: 'Refresh map from vault',
  obnovitNicNeniOtevreno: 'Brain Map: no map is open',
  obnovitSelhalo: 'Brain Map: refreshing the map failed',
  ulozeniSelhalo: 'Brain Map: settings could not be saved',
  paritaNeplatnySeznam: 'Invalid position diagnostics file list.',
  paritaPoznamkaChybi: 'Note #{poradi} is missing.',
  poznamkaBezMetadat: 'Note metadata is not available yet.',
  poznamkaZmenena: 'The note changed while it was being read.',
  paritaZapsana: 'Brain Map: Position diagnostics saved to',
  exportSelhal: 'Brain Map: diagnostics export failed',
  exportBezMapy: 'Brain Map: no map is open, nothing to export',
  diagnostikaZapsana: 'Brain Map: diagnostics written to {cesta}, geometry to note {poznamka}',
  manifestDirChybi: 'manifest.dir is missing, the plugin folder is unknown',
  souborChybi: 'Brain Map: file {cesta} is not in the vault (the map is older than the vault)',
  otevreniSelhalo: 'Brain Map: the note could not be opened',
  paleta: 'Palette',
  paletaPopis: 'Colours of the map branches.',
  paleta0: 'Aurora',
  paleta1: 'Neon night',
  paleta2: 'Coral and amber',
  hloubka: 'Depth (3D)',
  hloubkaPopis: 'Same as the switch in the map settings (2D view).',
  zavislosti: 'Dependencies',
  hustotaPopis: 'Share of dependencies with an endpoint in view.',
  vazbyOff: 'Off',
  ostatni: 'Other files',
  ostatniPopis: 'Adds files that are not notes to the map as well (PDF, images…).',
  krouzeni: 'Orbit when idle',
  krouzeniPopis: 'After a while without input, the 3D view rotates on its own.',
  vylouceneTagy: 'Excluded tags',
  vylouceneTagyPopis: 'One tag per line, # optional. Exact match, ignoring case. Applied when you leave the field.',
  vyloucene: 'Excluded folders',
  vyloucenePopis: 'One per line. A name without a slash excludes every folder of that name, with a slash only that path from the vault root. Applied when you leave the field.',
};

export type KlicTextu = keyof typeof EN;
export const SLOVNIK = { en: EN } as const;
export const KLICE_PALET: readonly KlicTextu[] = ['paleta0', 'paleta1', 'paleta2'];

export function t(klic: KlicTextu, parametry: Readonly<Record<string, string>> = {}): string {
 return EN[klic].replace(/\{(\w+)\}/g, (cele, jmeno: string) => parametry[jmeno] ?? cele);
}
export function nazvyPalet(): string[] { return KLICE_PALET.map(klic => t(klic)); }
export const TEXTY_MAPY_EN: TextyMapy = vychoziTextyMapy('en');
export function textyMapy(): TextyMapy { return TEXTY_MAPY_EN; }

export const TEXTY_HISTORIE_EN = vychoziTextyHistorie('en');
export function textyHistorie(): TextyHistorie { return TEXTY_HISTORIE_EN; }

export function textyNoteMap(jazyk: string) {
  return jazykWebu(jazyk) === 'cs'
    ? { ...ceskeTextyNoteMap(), casOtevreni: 'Otevření Note map', upravit: 'Upravit', panelTextu: 'Text poznámky (jen ke čtení)', cteni: 'Poznámku se nepodařilo načíst.', otevreni: 'Editor poznámky se nepodařilo otevřít.',
      staryStrom: 'Poznámka už na této cestě není. Strom je zastaralý. Obnov ho přes Refresh map.',
      zmenaPriUkladani: 'Během ukládání se text změnil. Editor zůstává otevřený.',
      ulozeni: 'Poznámku se nepodařilo uložit. Editor zůstává otevřený.' }
    : { ...vychoziTextyNoteMap(), casOtevreni: 'Open Note map', upravit: 'Edit', panelTextu: 'Note text (read only)', cteni: 'Could not read the note.', otevreni: 'Could not open the note editor.',
      staryStrom: 'The note is no longer at this path. The file tree is out of date. Use Refresh map to update it.',
      zmenaPriUkladani: 'The note changed while saving. The editor remains open.',
      ulozeni: 'Could not save the note. The editor remains open.' };
}

// Web (druhý vstup buildu web/, #22): jazyková větev společného slovníku podle jazyka prohlížeče, výchozí angličtina, čeština
// pro cs. Plugin tyhle exporty nevolá: jeho jazyk určuje jen t(), textyMapy() a textyHistorie() výše.
export type JazykWebu = 'en' | 'cs';

/**
 * Texty, které zobrazuje webový obal mimo mapu: titulek okna, nadpis, odkaz na přehled, jméno vaultu, chyby načtení dat a pro
 * Note map (B4) hlášky načtení souboru obsahu poznámky a levý panel s jejím textem.
 */
export interface TextyObaluWebu {
  otiskDat: string;
  titulek: string;
  nadpis: string;
  prehled: string;
  prehledPopis: string;
  jmenoVaultu: string;
  jmenoVaultuNapoveda(vault: string): string;
  http403: string;
  http404: string;
  httpJine(stav: number): string;
  obsahNeni: string;
  obsahChybi: string;
  obsah403: string;
  obsah404: string;
  obsahJine(stav: number): string;
  obsahSit: string;
  obsahVadny: string;
  obsahPametPlna: string;
  panelTextu: string;
  jenNadpisy: string;
}

const OBAL_WEBU: Readonly<Record<JazykWebu, TextyObaluWebu>> = {
  en: {
    titulek: 'Brain Map - vault map',
    otiskDat: 'Loaded data',
    nadpis: 'Brain Map',
    prehled: 'Overview',
    prehledPopis: 'Back to the overview',
    jmenoVaultu: 'Vault name for Obsidian',
    jmenoVaultuNapoveda: (vault) => `The name of this vault in Obsidian on this device. Empty field = name from the map data (${vault}).`,
    http403: 'you do not have permission to view the map data',
    http404: 'the map data has not been generated yet',
    httpJine: (stav) => `HTTP ${stav}`,
    obsahNeni: 'This map data has no note content. Generate the map again with note content.',
    obsahChybi: 'The content of this note is not in the map data.',
    obsah403: 'You do not have permission to view the note content.',
    obsah404: 'The note content was not found. Reload the page, the map data may have been regenerated.',
    obsahJine: (stav) => `The note content could not be loaded (HTTP ${stav}).`,
    obsahSit: 'The note content could not be loaded. Check the connection.',
    obsahVadny: 'The note content could not be read.',
    obsahPametPlna: 'There is not enough cache space to load another note while these notes are in use.',
    panelTextu: 'Note text (read only)',
    jenNadpisy: 'Only headings of this note are published.',
  },
  cs: {
    titulek: 'Mozek - mapa vaultu',
    otiskDat: 'Načtená data',
    nadpis: 'Mozek',
    prehled: 'Přehled',
    prehledPopis: 'Zpět na přehled',
    jmenoVaultu: 'Jméno vaultu pro Obsidian',
    jmenoVaultuNapoveda: (vault) => `Jméno tohoto vaultu v Obsidianu na tomto zařízení. Prázdné pole = jméno z dat mapy (${vault}).`,
    http403: 'nemáš oprávnění data mapy zobrazit',
    http404: 'data mapy zatím nikdo nevygeneroval',
    httpJine: (stav) => `HTTP ${stav}`,
    obsahNeni: 'Data mapy neobsahují obsah poznámek. Mapu je potřeba vygenerovat znovu i s obsahem.',
    obsahChybi: 'Obsah této poznámky v datech mapy není.',
    obsah403: 'Nemáš oprávnění zobrazit obsah poznámky.',
    obsah404: 'Obsah poznámky se nenašel. Obnov stránku, data mapy se mezitím mohla přegenerovat.',
    obsahJine: (stav) => `Obsah poznámky se nepodařilo načíst (HTTP ${stav}).`,
    obsahSit: 'Obsah poznámky se nepodařilo načíst. Zkontroluj připojení.',
    obsahVadny: 'Obsah poznámky se nepodařilo přečíst.',
    obsahPametPlna: 'V mezipaměti není místo pro další poznámku, dokud jsou ostatní poznámky otevřené nebo zobrazené na mapě.',
    panelTextu: 'Text poznámky (jen ke čtení)',
    jenNadpisy: 'Z této poznámky se zveřejňují jen nadpisy.',
  },
};

/** Jazyk webu z jazyka prohlížeče (navigator.language): čeština pro cs, cs-CZ a cs_CZ, cokoli jiného včetně chybějícího anglicky. */
export function jazykWebu(jazykProhlizece: string | null | undefined): JazykWebu {
  return /^cs(?:[-_]|$)/i.test(jazykProhlizece ?? '') ? 'cs' : 'en';
}

export interface TextyWebu { jazyk: JazykWebu; obal: TextyObaluWebu; mapa: TextyMapy; historie: TextyHistorie; noteMap: TextyNoteMap }

export function textyWebu(jazyk: JazykWebu): TextyWebu {
  return jazyk === 'cs'
    ? { jazyk, obal: OBAL_WEBU.cs, mapa: ceskeTextyMapy(), historie: ceskeTextyHistorie(), noteMap: ceskeTextyNoteMap() }
    : { jazyk, obal: OBAL_WEBU.en, mapa: TEXTY_MAPY_EN, historie: TEXTY_HISTORIE_EN, noteMap: vychoziTextyNoteMap('en') };
}
