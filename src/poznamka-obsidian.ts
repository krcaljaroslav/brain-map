import type { App, CachedMetadata, TFile } from 'obsidian';
import { t } from './i18n.ts';
import { parsujPoznamku } from './jadro/poznamka/parser.ts';
import { sestavStrom, type PoziceMD, type StromPoznamky, type VolbyStromu } from './jadro/poznamka/strom.ts';

export function poziceZCache(cache: CachedMetadata): PoziceMD {
  return {
    headings: (cache.headings ?? []).map(({ level, heading, position }) => ({
      level, heading, line: position.start.line,
    })),
    listItems: (cache.listItems ?? []).map(({ position, parent, task }) => ({
      line: position.start.line, endLine: position.end.line, parent, task,
    })),
    sections: (cache.sections ?? []).map(({ position, type }) => ({
      type, line: position.start.line, endLine: position.end.line,
    })),
    embeds: (cache.embeds ?? []).map(({ position, link }) => ({
      link, line: position.start.line,
    })),
  };
}

/** Pozice chybějící cache se nesmějí vydávat za prázdnou poznámku. */
export async function nactiPoznamku(
  app: Pick<App, 'vault' | 'metadataCache'>, soubor: TFile,
): Promise<{ text: string; pozice: PoziceMD }> {
  const cache = app.metadataCache.getFileCache(soubor);
  if (!cache) throw new Error(t('poznamkaBezMetadat'));
  const mtime = soubor.stat.mtime;
  const text = await app.vault.cachedRead(soubor);
  if (app.metadataCache.getFileCache(soubor) !== cache || soubor.stat.mtime !== mtime) {
    throw new Error(t('poznamkaZmenena'));
  }
  return { text, pozice: poziceZCache(cache) };
}

export async function stromZPoznamky(
  app: Pick<App, 'vault' | 'metadataCache'>, soubor: TFile,
  volby: Omit<VolbyStromu, 'cesta' | 'jenNadpisy'> = {},
): Promise<StromPoznamky> {
  const { path, stat: { mtime, size } } = soubor;
  const text = await app.vault.cachedRead(soubor);
  if (soubor.path !== path || soubor.stat.mtime !== mtime || soubor.stat.size !== size
      || app.vault.getFileByPath(path) !== soubor) throw new Error(t('poznamkaZmenena'));
  const pozice = parsujPoznamku(text);
  return sestavStrom(text, pozice, { ...volby, cesta: soubor.path, jenNadpisy: false });
}
