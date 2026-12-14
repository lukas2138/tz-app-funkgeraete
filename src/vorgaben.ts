// Vorgaben für einen neuen Bestand: Auswahllisten aus der Excel-Vorlage „Übersicht_HRT_TZ_2026.xlsx“
// (Spalten „Typ“, „Zuordnung Einheit“, „Aktuelle Verlastung“). Die Werte lassen sich unter „Einstellungen“ anpassen.
// Geräte- und Programmierdaten (SN, ISSI, Rufgruppen …) stehen bewusst nicht im Quellcode – sie kommen über
// „Excel einlesen“ oder werden in der App erfasst.

import type { Einstellungen } from './typen';

export const TYPEN_VORGABE = ['HRT', 'Akku', 'Ladeschale'];
export const EINHEITEN_VORGABE = ['TZ-ZTR', 'TZ-B', 'TZ-N', 'TZ-SB'];
export const VERLASTUNGEN_VORGABE = ['MTW-ZTR', 'GKW1', 'GKW2', 'MzGW', 'ZF', 'ZF-Zimmer (Schrank)'];
/** Vorwarnzeit für „Bald fällig“ beim Prüftermin [Tage] */
export const VORWARN_VORGABE = 30;
/** Typ, der als Funkgerät zählt (erste Zeile eines Satzes in der Vorlage) */
export const TYP_GERAET = 'HRT';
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
