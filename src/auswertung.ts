// Auswertung eines Bestands: Prüftermine (Status je Teil und je Satz), Stand der Programmierung, Verteilung nach
// Einheit und Verlastung. Prüftermin-Status: Überfällig = Termin vor heute, Bald fällig = innerhalb der Vorwarnzeit
// (Einstellungen), OK = Termin später, ohne Termin kein Status.

import type { Bestand, Satz, Teil } from './typen';
import { GERAETE_TYPEN } from './vorgaben';

export type PruefStatus = 'Überfällig' | 'Bald fällig' | 'OK';
export const PRUEF_STATUS: PruefStatus[] = ['Überfällig', 'Bald fällig', 'OK'];

/** Soll-Stand = aktueller Programmierstand laut Einstellungen; Abweichend = anderer Stand; Programmiert = kein Soll festgelegt */
export type ProgStatus = 'Soll-Stand' | 'Abweichend' | 'Programmiert' | 'Keine Angabe';
export const PROG_STATUS: ProgStatus[] = ['Soll-Stand', 'Abweichend', 'Programmiert', 'Keine Angabe'];

const tag = (iso: string): number => {
  const [j, m, t] = iso.split('-').map(Number);
  return Date.UTC(j ?? 1970, (m ?? 1) - 1, t ?? 1) / 86400000;
};

/** Heutiges Datum (Ortszeit) als JJJJ-MM-TT */
export function heute(jetzt = new Date()): string {
  const z = (n: number): string => String(n).padStart(2, '0');
  return `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}`;
}

/** Tage von a bis b */
export function tageZwischen(a: string, b: string): number {
  return Math.round(tag(b) - tag(a));
}

/** JJJJ-MM-TT → TT.MM.JJJJ */
export function datumDe(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

export const istGeraet = (t: Teil): boolean => GERAETE_TYPEN.includes(t.typ);
/** Das Funkgerät eines Satzes – die erste Zeile vom Typ HRT, MRT oder MRT-K */
export const geraet = (s: Satz): Teil | undefined => s.teile.find(istGeraet);

export const aktive = (b: Bestand): Satz[] => b.saetze.filter((s) => !s.geloescht);
export const aktiveStaende = (b: Bestand): Bestand['staende'] => b.staende.filter((s) => !s.geloescht);

export interface TeilTermin {
  satz: Satz;
  teil: Teil;
  datum: string;
  tage: number;
  status: PruefStatus;
}

export function pruefStatus(datum: string, h: string, vorwarnTage: number): { tage: number; status: PruefStatus } | null {
  if (!datum) return null;
  const tage = tageZwischen(h, datum);
  return { tage, status: tage < 0 ? 'Überfällig' : tage <= vorwarnTage ? 'Bald fällig' : 'OK' };
}

/** Alle eingetragenen Prüftermine des Bestands, früheste zuerst */
export function termine(b: Bestand, h: string): TeilTermin[] {
  const aus: TeilTermin[] = [];
  for (const s of aktive(b)) {
    for (const t of s.teile) {
      const p = pruefStatus(t.pruefTermin, h, b.einstellungen.vorwarnTage);
      if (p) aus.push({ satz: s, teil: t, datum: t.pruefTermin, ...p });
    }
  }
  return aus.sort((a, c) => a.datum.localeCompare(c.datum) || a.satz.nr - c.satz.nr);
}

export interface SatzAuswertung {
  satz: Satz;
  /** frühester Prüftermin des Satzes ('' = keiner eingetragen) */
  naechster: string;
  tage: number | null;
  pruefStatus: PruefStatus | '';
  /** '' = Satz ohne Funkgerät (HRT, MRT, MRT-K) */
  progStatus: ProgStatus | '';
  standName: string;
}

export function satzAuswerten(b: Bestand, s: Satz, h: string): SatzAuswertung {
  const daten = s.teile.map((t) => t.pruefTermin).filter(Boolean).sort();
  const naechster = daten[0] ?? '';
  const p = pruefStatus(naechster, h, b.einstellungen.vorwarnTage);
  const stand = b.staende.find((x) => x.id === s.programmStand);
  let progStatus: ProgStatus | '' = '';
  if (geraet(s)) {
    const soll = b.einstellungen.sollStand && aktiveStaende(b).some((x) => x.id === b.einstellungen.sollStand) ? b.einstellungen.sollStand : '';
    if (!s.programmStand) progStatus = 'Keine Angabe';
    else if (!soll) progStatus = 'Programmiert';
    else progStatus = s.programmStand === soll ? 'Soll-Stand' : 'Abweichend';
  }
  return { satz: s, naechster, tage: p?.tage ?? null, pruefStatus: p?.status ?? '', progStatus, standName: stand ? stand.name || '(ohne Namen)' : '' };
}

export const alleAuswerten = (b: Bestand, h: string): SatzAuswertung[] => aktive(b).map((s) => satzAuswerten(b, s, h));

/** Sortierung nach Lfd.-Nr. (gleiche Nummern: Name) */
export const nachNr = (a: Satz, c: Satz): number => a.nr - c.nr || a.name.localeCompare(c.name, 'de', { numeric: true });

export interface Zaehlung {
  saetze: number;
  /** Anzahl je Typ (HRT, Akku, Ladeschale …) */
  typen: Record<string, number>;
  ueberfaellig: number;
  bald: number;
  /** Funkgeräte, die nicht auf dem Soll-Stand sind bzw. ohne Angabe */
  abweichend: number;
  keineAngabe: number;
}

export function zaehlen(b: Bestand, liste: SatzAuswertung[], h: string): Zaehlung {
  const z: Zaehlung = { saetze: liste.length, typen: {}, ueberfaellig: 0, bald: 0, abweichend: 0, keineAngabe: 0 };
  for (const a of liste) {
    for (const t of a.satz.teile) {
      const typ = t.typ || '(ohne Typ)';
      z.typen[typ] = (z.typen[typ] ?? 0) + 1;
      const p = pruefStatus(t.pruefTermin, h, b.einstellungen.vorwarnTage);
      if (p?.status === 'Überfällig') z.ueberfaellig++;
      if (p?.status === 'Bald fällig') z.bald++;
    }
    if (a.progStatus === 'Abweichend') z.abweichend++;
    if (a.progStatus === 'Keine Angabe') z.keineAngabe++;
  }
  return z;
}

export interface Gruppe {
  name: string;
  /** false = Wert steht nicht in der Auswahlliste der Einstellungen */
  bekannt: boolean;
  liste: SatzAuswertung[];
  z: Zaehlung;
}

/** Gruppiert nach Einheit oder Verlastung in der Reihenfolge der Einstellungen; unbekannte Werte am Ende. */
export function gruppieren(b: Bestand, h: string, feld: 'einheit' | 'verlastung'): Gruppe[] {
  const alle = alleAuswerten(b, h).sort((a, c) => nachNr(a.satz, c.satz));
  const reihenfolge = feld === 'einheit' ? b.einstellungen.einheiten : b.einstellungen.verlastungen;
  const namen = [...reihenfolge, ...[...new Set(alle.map((a) => a.satz[feld]))].filter((n) => !reihenfolge.includes(n)).sort()];
  return namen
    .map((name) => {
      const liste = alle.filter((a) => a.satz[feld] === name);
      return { name, bekannt: reihenfolge.includes(name), liste, z: zaehlen(b, liste, h) };
    })
    .filter((g) => g.liste.length || g.bekannt);
}

/** Verwendete Typen in der Reihenfolge der Einstellungen, danach weitere verwendete */
export function typenListe(b: Bestand): string[] {
  const verwendet = [...new Set(aktive(b).flatMap((s) => s.teile.map((t) => t.typ || '(ohne Typ)')))];
  return [...b.einstellungen.typen.filter((t) => verwendet.includes(t)), ...verwendet.filter((t) => !b.einstellungen.typen.includes(t)).sort()];
}

/** Anzahl der Funkgeräte (Teile vom Typ HRT, MRT, MRT-K) einer Zählung */
export const anzahlGeraete = (z: Zaehlung): number => GERAETE_TYPEN.reduce((n, t) => n + (z.typen[t] ?? 0), 0);

/** Anzahl Funkgeräte je Programmierstand (Schlüssel: Stand-ID, '' = keine Angabe) */
export function nachStand(b: Bestand): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of aktive(b)) {
    if (!geraet(s)) continue;
    m.set(s.programmStand, (m.get(s.programmStand) ?? 0) + 1);
  }
  return m;
}

/** Kurzbezeichnung eines Satzes: „Nr. 5 · OLEH-227“ */
export const satzKurz = (s: Satz): string => [s.nr ? `Nr. ${s.nr}` : '', s.name].filter(Boolean).join(' · ') || '(ohne Name)';

/** Zubehör eines Satzes, z. B. „2× Akku, 1× Ladeschale“ */
export function zubehoerText(s: Satz): string {
  const m = new Map<string, number>();
  for (const t of s.teile) if (!istGeraet(t)) m.set(t.typ || '(ohne Typ)', (m.get(t.typ || '(ohne Typ)') ?? 0) + 1);
  return [...m].map(([t, n]) => `${n}× ${t}`).join(', ');
}
