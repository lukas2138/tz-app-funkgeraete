// Vorgaben für einen neuen Bestand: Auswahllisten aus der Excel-Vorlage „Übersicht_HRT_TZ_2026.xlsx“
// (Spalten „Typ“, „Zuordnung Einheit“, „Aktuelle Verlastung“). Die Werte lassen sich unter „Einstellungen“ anpassen.
// Geräte- und Programmierdaten (SN, ISSI, Rufgruppen …) stehen bewusst nicht im Quellcode – sie kommen über
// „Excel einlesen“ oder werden in der App erfasst.

import type { Einstellungen } from './typen';

export const TYPEN_VORGABE = ['HRT', 'MRT', 'MRT-K', 'Akku', 'Ladeschale'];
export const EINHEITEN_VORGABE = ['TZ-ZTR', 'TZ-B', 'TZ-N', 'TZ-SB'];
export const VERLASTUNGEN_VORGABE = ['MTW-ZTR', 'GKW1', 'GKW2', 'MzGW', 'ZF', 'ZF-Zimmer (Schrank)'];
/** Vorwarnzeit für „Bald fällig“ beim Prüftermin [Tage] */
export const VORWARN_VORGABE = 30;
/** Typ des Funkgeräts in der Vorlage (erste Zeile eines Satzes) – Vorgabe für ein neues Gerät */
export const TYP_GERAET = 'HRT';
/** Typen, die als Funkgerät zählen (Issue #1). Sie stehen immer in der Auswahl und sind fest. */
export const GERAETE_TYPEN = ['HRT', 'MRT', 'MRT-K'];
/** Legende der Typen (Issue #1) */
export const TYP_LEGENDE: Readonly<Record<string, string>> = {
  HRT: 'Handheld Radio Terminal',
  MRT: 'Mobile Radio Terminal',
  'MRT-K': 'Mobile Radio Terminal – Koffer',
};
/** „HRT = Handheld Radio Terminal · MRT = …“ */
export const LEGENDE_TEXT = Object.entries(TYP_LEGENDE)
  .map(([t, l]) => `${t} = ${l}`)
  .join(' · ');
/** Auswahl Modus in den Favoriten-Ordnern */
export const MODI = ['TMO', 'DMO'];

export function einstellungenVorgabe(): Einstellungen {
  return {
    einheiten: [...EINHEITEN_VORGABE],
    verlastungen: [...VERLASTUNGEN_VORGABE],
    typen: [...TYPEN_VORGABE],
    vorwarnTage: VORWARN_VORGABE,
    sollStand: '',
    geaendert: new Date(0).toISOString(),
  };
}
