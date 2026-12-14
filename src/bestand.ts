// Fachlogik rund um einen Bestand: anlegen, Satz und Teil anlegen, umsetzen (Zuordnung/Verlastung ändern),
// Programmierung eintragen, Bestände zusammenführen.

import type { Bestand, Programmierstand, Satz, Teil, Vermerk } from './typen';
import { einstellungenVorgabe, TYPEN_VORGABE } from './vorgaben';

export function neueId(): string {
  return crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18);
}

export function neuerBestand(name = ''): Bestand {
  const jetzt = new Date().toISOString();
  return { id: neueId(), name, einstellungen: einstellungenVorgabe(), saetze: [], staende: [], erstellt: jetzt, geaendert: jetzt };
}

export function neuesTeil(vorlage: Partial<Teil> = {}): Teil {
  return { typ: '', bezeichnung: '', sn: '', issi: '', sanr: '', hsg: '', pruefTermin: '', ...vorlage, id: neueId() };
}

/** Zusammensetzung eines Satzes wie in der Vorlage: HRT, 2 Akkus, Ladeschale */
export const SATZ_VORLAGE = ['HRT', 'Akku', 'Akku', 'Ladeschale'];

export function neuerSatz(vorlage: Partial<Satz> = {}): Satz {
  return {
    nr: 0,
    name: '',
    einheit: '',
    verlastung: '',
    teile: SATZ_VORLAGE.filter((t) => TYPEN_VORGABE.includes(t)).map((typ) => neuesTeil({ typ, hsg: typ === 'HRT' ? 'Ja' : '' })),
    programmStand: '',
    programmDatum: '',
    programmVon: '',
    bemerkung: '',
    verlauf: [],
    ...vorlage,
    id: neueId(),
    geaendert: new Date().toISOString(),
  };
}

export function neuerStand(name = ''): Programmierstand {
  return { id: neueId(), name, bemerkung: '', ordner: [], geaendert: new Date().toISOString() };
}

/** Nächste freie Lfd.-Nr. */
export const naechsteNr = (b: Bestand): number => Math.max(0, ...b.saetze.filter((s) => !s.geloescht).map((s) => s.nr)) + 1;

const leererVermerk = (art: Vermerk['art'], datum: string, von: string, bemerkung: string, jetzt: Date): Vermerk => ({
  art,
  datum,
  einheitVorher: '',
  verlastungVorher: '',
  einheit: '',
  verlastung: '',
  stand: '',
  standName: '',
  von: von.trim(),
  bemerkung: bemerkung.trim(),
  erfasst: jetzt.toISOString(),
});

/** Datum der jüngsten Umsetzung im Verlauf ('' = keine) */
const letzteUmsetzung = (s: Satz): string =>
  s.verlauf
    .filter((v) => v.art === 'zuordnung')
    .map((v) => v.datum)
    .sort()
    .pop() ?? '';

/**
 * Setzt einen Satz um: neue Zuordnung Einheit und/oder Verlastung. Vermerk im Verlauf mit vorher/nachher.
 * Ist das Datum älter als die letzte vermerkte Umsetzung, wird nur der Verlauf ergänzt.
 * Liefert true, wenn Einheit/Verlastung fortgeschrieben wurden.
 */
export function umsetzen(s: Satz, einheit: string, verlastung: string, datum: string, von: string, bemerkung: string, jetzt = new Date()): boolean {
  const v = leererVermerk('zuordnung', datum, von, bemerkung, jetzt);
  v.einheitVorher = s.einheit;
  v.verlastungVorher = s.verlastung;
  v.einheit = einheit;
  v.verlastung = verlastung;
  const aktuell = datum >= letzteUmsetzung(s);
  s.verlauf.push(v);
  if (aktuell) {
    s.einheit = einheit;
    s.verlastung = verlastung;
  }
  s.geaendert = jetzt.toISOString();
  return aktuell;
}

/**
 * Trägt eine Programmierung ein: Vermerk im Verlauf und – wenn das Datum nicht älter ist als die eingetragene
 * Programmierung – aktueller Programmierstand, Datum und „von“. Liefert true, wenn der aktuelle Stand fortgeschrieben wurde.
 */
export function programmieren(s: Satz, stand: Programmierstand, datum: string, von: string, bemerkung: string, jetzt = new Date()): boolean {
  const v = leererVermerk('programmierung', datum, von, bemerkung, jetzt);
  v.stand = stand.id;
  v.standName = stand.name;
  s.verlauf.push(v);
  const aktuell = !s.programmDatum || datum >= s.programmDatum;
  if (aktuell) {
    s.programmStand = stand.id;
    s.programmDatum = datum;
    s.programmVon = von.trim();
  }
  s.geaendert = jetzt.toISOString();
  return aktuell;
}

const vermerkSchluessel = (v: Vermerk): string => `${v.art}|${v.datum}|${v.erfasst}`;

export interface Zusammengefuehrt {
  bestand: Bestand;
  neu: number;
  aktualisiert: number;
}

function nachId<T extends { id: string; geaendert: string }>(lokal: T[], fremd: T[]): { liste: T[]; neu: T[]; aktualisiert: number } {
  const liste = structuredClone(lokal);
  const index = new Map(liste.map((x, i) => [x.id, i]));
  const neu: T[] = [];
  let aktualisiert = 0;
  for (const f of fremd) {
    const i = index.get(f.id);
    if (i === undefined) {
      liste.push(structuredClone(f));
      neu.push(f);
    } else if (f.geaendert > (liste[i] as T).geaendert) {
      if (JSON.stringify(f) !== JSON.stringify(liste[i])) aktualisiert++;
      liste[i] = structuredClone(f);
    }
  }
  return { liste, neu, aktualisiert };
}

/**
 * Führt zwei Fassungen desselben Bestands zusammen (gleiche ID): je Satz und je Programmierstand gilt die zuletzt
 * geänderte Fassung, Verlaufseinträge beider Fassungen bleiben erhalten, Löschungen bleiben bestehen, wenn sie jünger
 * sind. Für die Einstellungen gilt die zuletzt geänderte Fassung. Was nur in einer Fassung steht, geht nicht verloren.
 */
export function zusammenfuehren(lokal: Bestand, fremd: Bestand): Zusammengefuehrt {
  const ergebnis: Bestand = structuredClone(lokal);
  // Sätze: jüngere Fassung, Verlauf vereinigt
  const index = new Map(ergebnis.saetze.map((s, i) => [s.id, i]));
  let neu = 0;
  let aktualisiert = 0;
  for (const f of fremd.saetze) {
    const i = index.get(f.id);
    if (i === undefined) {
      ergebnis.saetze.push(structuredClone(f));
      if (!f.geloescht) neu++;
      continue;
    }
    const l = ergebnis.saetze[i] as Satz;
    const vorher = JSON.stringify(l);
    const verlauf = new Map([...l.verlauf, ...f.verlauf].map((v) => [vermerkSchluessel(v), v]));
    const juenger = f.geaendert > l.geaendert ? structuredClone(f) : l;
    juenger.verlauf = [...verlauf.values()].sort((a, b) => (a.datum + a.erfasst).localeCompare(b.datum + b.erfasst));
    ergebnis.saetze[i] = juenger;
    if (JSON.stringify(juenger) !== vorher) aktualisiert++;
  }
  // Programmierstände: jüngere Fassung
  const st = nachId(ergebnis.staende, fremd.staende);
  ergebnis.staende = st.liste;
  aktualisiert += st.aktualisiert;
  neu += st.neu.filter((s) => !s.geloescht).length;
  if (fremd.einstellungen.geaendert > lokal.einstellungen.geaendert) ergebnis.einstellungen = structuredClone(fremd.einstellungen);
  if (fremd.geaendert > lokal.geaendert) {
    ergebnis.name = fremd.name || ergebnis.name;
    ergebnis.geaendert = fremd.geaendert;
  }
  return { bestand: ergebnis, neu, aktualisiert };
}

/** Inhaltlich gleich? (für „nichts Neues“) */
export function gleich(a: Bestand, b: Bestand): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
