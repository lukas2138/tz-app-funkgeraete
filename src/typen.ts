// Datenmodell der Funkgeräte-Überwachung – entspricht der Excel-Vorlage „Übersicht_HRT_TZ_2026.xlsx“:
//   Blatt „Übersicht TZ HRT & Zubehör“: je Lfd.-Nr. ein Satz (HRT mit Zubehör: Akkus, Ladeschale …),
//     Spalten Lfd.-Nr., Name, Typ, Bezeichnung, SN, ISSI, THWin SaNr., Handsprechgarnitur, nächster Prüftermin,
//     Zuordnung Einheit, Aktuelle Verlastung.
//   Blatt „Programmierung HRT“: Favoriten-Ordner mit Rufgruppe und Modus.
// Ergänzt um: Programmierung je Gerät (welcher Programmierstand, wann, von wem) und einen Verlauf je Satz
// (Umsetzungen der Zuordnung/Verlastung und Programmierungen).
// Datumsangaben als Text JJJJ-MM-TT, leer = nicht eingetragen.

import { GERAETE_TYPEN } from './vorgaben';

/** Eine Zeile der Vorlage: Funkgerät (HRT, MRT, MRT-K) oder Zubehörteil */
export interface Teil {
  id: string;
  /** Spalte „Typ“, z. B. HRT, MRT, MRT-K, Akku, Ladeschale */
  typ: string;
  /** Spalte „Bezeichnung“, z. B. Motorola MXP600 */
  bezeichnung: string;
  /** Spalte „SN“ (Seriennummer) */
  sn: string;
  /** Spalte „ISSI“ */
  issi: string;
  /** Spalte „THWin SaNr.“ */
  sanr: string;
  /** Spalte „Handsprechgarnitur“: 'Ja', 'Nein' oder '' (nicht zutreffend) */
  hsg: string;
  /** Spalte „nächster Prüftermin“ */
  pruefTermin: string;
}

export type VermerkArt = 'zuordnung' | 'programmierung';

/** Eintrag im Verlauf eines Satzes */
export interface Vermerk {
  art: VermerkArt;
  /** Datum der Umsetzung bzw. Programmierung */
  datum: string;
  /** Zuordnung: vorher und nachher */
  einheitVorher: string;
  verlastungVorher: string;
  einheit: string;
  verlastung: string;
  /** Programmierung: ID und Name des Programmierstands (Name zum Zeitpunkt der Programmierung) */
  stand: string;
  standName: string;
  /** durchgeführt von */
  von: string;
  bemerkung: string;
  /** Zeitpunkt der Erfassung */
  erfasst: string;
}

/** Ein Satz = eine Lfd.-Nr. der Vorlage (Funkgerät mit Zubehör) */
export interface Satz {
  id: string;
  /** Spalte „Lfd.-Nr.“ */
  nr: number;
  /** Spalte „Name“, z. B. OLEH-200 */
  name: string;
  /** Spalte „Zuordnung Einheit“ */
  einheit: string;
  /** Spalte „Aktuelle Verlastung“ */
  verlastung: string;
  teile: Teil[];
  /** Aktuelle Programmierung: ID des Programmierstands ('' = keine Angabe), Datum, durchgeführt von */
  programmStand: string;
  programmDatum: string;
  programmVon: string;
  bemerkung: string;
  verlauf: Vermerk[];
  geaendert: string;
  /** Gelöscht (bleibt als Vermerk, damit das Löschen beim Zusammenführen nicht verloren geht) */
  geloescht?: string;
}

/** Ein Eintrag in einem Favoriten-Ordner */
export interface Rufgruppe {
  rufgruppe: string;
  /** TMO oder DMO */
  modus: string;
}

export interface FavOrdner {
  name: string;
  eintraege: Rufgruppe[];
}

/** Programmierstand wie Blatt „Programmierung HRT“ */
export interface Programmierstand {
  id: string;
  name: string;
  bemerkung: string;
  ordner: FavOrdner[];
  geaendert: string;
  geloescht?: string;
}

export interface Einstellungen {
  /** Auswahlliste „Zuordnung Einheit“ */
  einheiten: string[];
  /** Auswahlliste „Aktuelle Verlastung“ (Fahrzeug, Raum …) */
  verlastungen: string[];
  /** Auswahlliste „Typ“ */
  typen: string[];
  /** Vorwarnzeit Prüftermin [Tage] – 0 = keine Vorwarnung */
  vorwarnTage: number;
  /** Soll-Programmierstand (ID), '' = keiner festgelegt */
  sollStand: string;
  /** Zeitpunkt der letzten Änderung (für das Zusammenführen) */
  geaendert: string;
}

export interface Bestand {
  id: string;
  name: string;
  einstellungen: Einstellungen;
  saetze: Satz[];
  staende: Programmierstand[];
  erstellt: string;
  geaendert: string;
}

// ---------- Normalisieren (Einlesen fremder bzw. älterer Daten) ----------

export const text = (x: unknown): string => (typeof x === 'string' ? x : typeof x === 'number' && Number.isFinite(x) ? String(x) : '');
const zahl = (x: unknown): number => {
  const n = typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x.replace(',', '.')) : 0;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const datum = (x: unknown): string => {
  const t = text(x);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : '';
};
const liste = (x: unknown): string[] => [...new Set((Array.isArray(x) ? x : []).map((e) => text(e).trim()).filter(Boolean))];

export function teilNormalisieren(o: unknown): Teil | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  return {
    id,
    typ: text(r.typ).trim(),
    bezeichnung: text(r.bezeichnung),
    sn: text(r.sn),
    issi: text(r.issi),
    sanr: text(r.sanr),
    hsg: r.hsg === 'Ja' || r.hsg === 'Nein' ? r.hsg : '',
    pruefTermin: datum(r.pruefTermin),
  };
}

function vermerkNormalisieren(o: unknown): Vermerk | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if ((r.art !== 'zuordnung' && r.art !== 'programmierung') || !datum(r.datum)) return null;
  return {
    art: r.art,
    datum: datum(r.datum),
    einheitVorher: text(r.einheitVorher),
    verlastungVorher: text(r.verlastungVorher),
    einheit: text(r.einheit),
    verlastung: text(r.verlastung),
    stand: text(r.stand),
    standName: text(r.standName),
    von: text(r.von),
    bemerkung: text(r.bemerkung),
    erfasst: text(r.erfasst),
  };
}

export function satzNormalisieren(o: unknown): Satz | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  const s: Satz = {
    id,
    nr: zahl(r.nr),
    name: text(r.name),
    einheit: text(r.einheit),
    verlastung: text(r.verlastung),
    teile: (Array.isArray(r.teile) ? r.teile : []).map(teilNormalisieren).filter((t): t is Teil => !!t),
    programmStand: text(r.programmStand),
    programmDatum: datum(r.programmDatum),
    programmVon: text(r.programmVon),
    bemerkung: text(r.bemerkung),
    verlauf: (Array.isArray(r.verlauf) ? r.verlauf : []).map(vermerkNormalisieren).filter((v): v is Vermerk => !!v),
    geaendert: text(r.geaendert) || new Date(0).toISOString(),
  };
  if (text(r.geloescht)) s.geloescht = text(r.geloescht);
  return s;
}

export function standNormalisieren(o: unknown): Programmierstand | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  const ordner = (Array.isArray(r.ordner) ? r.ordner : [])
    .map((x): FavOrdner | null => {
      if (!x || typeof x !== 'object') return null;
      const f = x as Record<string, unknown>;
      const eintraege = (Array.isArray(f.eintraege) ? f.eintraege : [])
        .map((e): Rufgruppe | null => {
          if (!e || typeof e !== 'object') return null;
          const g = e as Record<string, unknown>;
          return { rufgruppe: text(g.rufgruppe), modus: text(g.modus) };
        })
        .filter((e): e is Rufgruppe => !!e);
      return { name: text(f.name), eintraege };
    })
    .filter((f): f is FavOrdner => !!f);
  const s: Programmierstand = { id, name: text(r.name), bemerkung: text(r.bemerkung), ordner, geaendert: text(r.geaendert) || new Date(0).toISOString() };
  if (text(r.geloescht)) s.geloescht = text(r.geloescht);
  return s;
}

export function einstellungenNormalisieren(o: unknown, vorgabe: () => Einstellungen): Einstellungen {
  const v = vorgabe();
  if (!o || typeof o !== 'object') return v;
  const r = o as Record<string, unknown>;
  const typen = Array.isArray(r.typen) && liste(r.typen).length ? liste(r.typen) : v.typen;
  // Funkgeräte-Typen sind immer wählbar (ältere Bestände kennen MRT und MRT-K noch nicht – Issue #1)
  const fehlend = GERAETE_TYPEN.filter((t) => !typen.includes(t));
  return {
    einheiten: Array.isArray(r.einheiten) ? liste(r.einheiten) : v.einheiten,
    verlastungen: Array.isArray(r.verlastungen) ? liste(r.verlastungen) : v.verlastungen,
    typen: [...typen.filter((t) => GERAETE_TYPEN.includes(t)), ...fehlend, ...typen.filter((t) => !GERAETE_TYPEN.includes(t))],
    vorwarnTage: typeof r.vorwarnTage === 'number' || typeof r.vorwarnTage === 'string' ? zahl(r.vorwarnTage) : v.vorwarnTage,
    sollStand: text(r.sollStand),
    geaendert: text(r.geaendert) || new Date(0).toISOString(),
  };
}

export function bestandNormalisieren(o: unknown, vorgabe: () => Einstellungen): Bestand | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const id = text(r.id);
  if (!id) return null;
  return {
    id,
    name: text(r.name),
    einstellungen: einstellungenNormalisieren(r.einstellungen, vorgabe),
    saetze: (Array.isArray(r.saetze) ? r.saetze : []).map(satzNormalisieren).filter((s): s is Satz => !!s),
    staende: (Array.isArray(r.staende) ? r.staende : []).map(standNormalisieren).filter((s): s is Programmierstand => !!s),
    erstellt: text(r.erstellt) || new Date().toISOString(),
    geaendert: text(r.geaendert) || new Date(0).toISOString(),
  };
}
