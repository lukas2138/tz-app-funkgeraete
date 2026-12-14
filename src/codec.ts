// Weitergabe eines Bestands über Link, QR-Code und App-Datei.
//   #b=…           kompletter Bestand (Link: mit Verlauf; QR-Code: ohne Verlauf)
//   #q=ID.i.n.…    Teil i von n – für QR-Codes, die einen Bestand auf mehrere Codes verteilen
// Der Teil hinter „#“ wird vom Browser nicht an den Server geschickt – die Daten bleiben beim Nutzer.

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { bestandNormalisieren, type Bestand, type Satz, type Teil, type Vermerk } from './typen';
import { einstellungenVorgabe } from './vorgaben';

const VERSION = 1;

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function vonB64url(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

// Zeitpunkte kompakt: Sekunden seit 1970 zur Basis 36
const zeitKurz = (iso: string): string => Math.floor(Date.parse(iso) / 1000).toString(36);
const zeitLang = (s: unknown): string => (typeof s === 'string' && s ? new Date(parseInt(s, 36) * 1000).toISOString() : '');

// Teile ohne eigene ID (die ID eines Teils wird nur innerhalb der App gebraucht)
const teilKurz = (t: Teil): unknown[] => [t.typ, t.bezeichnung, t.sn, t.issi, t.sanr, t.hsg, t.pruefTermin];
const teilLang = (a: unknown[], satzId: string, i: number): unknown => ({
  id: `${satzId}-${i}`,
  typ: a[0],
  bezeichnung: a[1],
  sn: a[2],
  issi: a[3],
  sanr: a[4],
  hsg: a[5],
  pruefTermin: a[6],
});

const vermerkKurz = (v: Vermerk): unknown[] => [
  v.art === 'programmierung' ? 'p' : 'z',
  v.datum,
  v.einheitVorher,
  v.verlastungVorher,
  v.einheit,
  v.verlastung,
  v.stand,
  v.standName,
  v.von,
  v.bemerkung,
  zeitKurz(v.erfasst),
];
const vermerkLang = (a: unknown[]): unknown => ({
  art: a[0] === 'p' ? 'programmierung' : 'zuordnung',
  datum: a[1],
  einheitVorher: a[2],
  verlastungVorher: a[3],
  einheit: a[4],
  verlastung: a[5],
  stand: a[6],
  standName: a[7],
  von: a[8],
  bemerkung: a[9],
  erfasst: zeitLang(a[10]),
});

/** Satz als Feldliste (Reihenfolge fest) */
function satzKurz(s: Satz, mitVerlauf: boolean): unknown[] {
  if (s.geloescht) return [s.id, zeitKurz(s.geaendert), zeitKurz(s.geloescht)];
  const o: unknown[] = [s.id, zeitKurz(s.geaendert), '', s.nr, s.name, s.einheit, s.verlastung, s.teile.map(teilKurz), s.programmStand, s.programmDatum, s.programmVon, s.bemerkung];
  if (mitVerlauf && s.verlauf.length) o.push(s.verlauf.map(vermerkKurz));
  return o;
}

function satzLang(a: unknown[]): unknown {
  const [id, geaendert, geloescht] = a;
  if (geloescht) return { id, geaendert: zeitLang(geaendert), geloescht: zeitLang(geloescht) };
  const teile = Array.isArray(a[7]) ? (a[7] as unknown[]).filter(Array.isArray) : [];
  const verlauf = Array.isArray(a[12]) ? (a[12] as unknown[]).filter(Array.isArray) : [];
  return {
    id,
    geaendert: zeitLang(geaendert),
    nr: a[3],
    name: a[4],
    einheit: a[5],
    verlastung: a[6],
    teile: teile.map((t, i) => teilLang(t as unknown[], String(id), i)),
    programmStand: a[8],
    programmDatum: a[9],
    programmVon: a[10],
    bemerkung: a[11],
    verlauf: verlauf.map((v) => vermerkLang(v as unknown[])),
  };
}

function kompakt(b: Bestand, mitVerlauf: boolean): unknown {
  return {
    v: VERSION,
    id: b.id,
    n: b.name,
    er: zeitKurz(b.erstellt),
    g: zeitKurz(b.geaendert),
    e: b.einstellungen,
    st: b.staende,
    s: b.saetze.map((s) => satzKurz(s, mitVerlauf)),
  };
}

function langform(o: unknown): Bestand {
  if (!o || typeof o !== 'object' || (o as { v?: unknown }).v !== VERSION) throw new Error('Unbekanntes Datenformat');
  const r = o as Record<string, unknown>;
  const b = bestandNormalisieren(
    {
      id: r.id,
      name: r.n,
      erstellt: zeitLang(r.er),
      geaendert: zeitLang(r.g),
      einstellungen: r.e,
      staende: r.st,
      saetze: (Array.isArray(r.s) ? (r.s as unknown[]) : []).filter(Array.isArray).map((s) => satzLang(s as unknown[])),
    },
    einstellungenVorgabe
  );
  if (!b) throw new Error('Ungültige Daten');
  return b;
}

function packen(o: unknown): string {
  return b64url(deflateSync(strToU8(JSON.stringify(o)), { level: 9 }));
}

function entpacken(str: string): unknown {
  return JSON.parse(strFromU8(inflateSync(vonB64url(str)))) as unknown;
}

/**
 * Feste Adresse der App in Link und QR-Code – unabhängig davon, unter welcher Adresse die App gerade läuft.
 * Eingelesen werden Codes mit jeder Adresse, maßgeblich ist nur der Teil hinter „#“.
 */
export const APP_ADRESSE = 'https://funkgeraete.tz-lehrte.de/';
export const basis = (): string => APP_ADRESSE;

/** Link mit dem kompletten Bestand inkl. Verlauf. */
export function linkFuer(b: Bestand): string {
  return basis() + '#b=' + packen(kompakt(b, true));
}

/** Höchstlänge eines Links pro QR-Code – darüber wird der Code zu dicht, um ihn vom Bildschirm sicher zu lesen. */
export const QR_MAX_LAENGE = 1300;

/** QR-Code-Inhalte (ohne Verlauf). Passt alles in einen Code, ist es ein #b=-Link, sonst mehrere #q=-Teile. */
export function qrInhalte(b: Bestand): string[] {
  const daten = packen(kompakt(b, false));
  const einzeln = basis() + '#b=' + daten;
  if (einzeln.length <= QR_MAX_LAENGE) return [einzeln];
  const kennung = Math.random().toString(36).slice(2, 8);
  const kopf = basis().length + 4 + kennung.length + 10;
  const stueck = Math.max(200, QR_MAX_LAENGE - kopf);
  const n = Math.ceil(daten.length / stueck);
  return Array.from({ length: n }, (_, i) => `${basis()}#q=${kennung}.${i + 1}.${n}.${daten.slice(i * stueck, (i + 1) * stueck)}`);
}

export interface Teilstueck {
  kennung: string;
  i: number;
  n: number;
  daten: string;
}

export type Gelesen = { art: 'bestand'; bestand: Bestand } | { art: 'teil'; teil: Teilstueck };

/** Liest einen Link bzw. QR-Code-Inhalt. */
export function lesen(text: string): Gelesen {
  const t = text.trim();
  const b = t.match(/#b=([A-Za-z0-9_-]+)/);
  if (b?.[1]) return { art: 'bestand', bestand: langform(entpacken(b[1])) };
  const q = t.match(/#q=([a-z0-9]+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]+)/);
  if (q?.[1] && q[4]) return { art: 'teil', teil: { kennung: q[1], i: Number(q[2]), n: Number(q[3]), daten: q[4] } };
  throw new Error('Kein Code der App Funkgeräte');
}

/** Sammelt die Teile mehrteiliger QR-Codes; liefert den Bestand, sobald alle Teile da sind. */
export class TeileSammler {
  private readonly teile = new Map<string, Map<number, Teilstueck>>();

  hinzu(t: Teilstueck): { bestand?: Bestand; vorhanden: number; n: number } {
    const m = this.teile.get(t.kennung) ?? new Map<number, Teilstueck>();
    this.teile.set(t.kennung, m);
    m.set(t.i, t);
    if (m.size < t.n) return { vorhanden: m.size, n: t.n };
    const daten = Array.from({ length: t.n }, (_, i) => m.get(i + 1)?.daten ?? '').join('');
    this.teile.delete(t.kennung);
    return { bestand: langform(entpacken(daten)), vorhanden: t.n, n: t.n };
  }
}

// ---------- App-Datei (JSON) – Sicherung, Weitergabe, Ordner-Ablage, in der PDF eingebettete Daten ----------

export const DATEI_FORMAT = 'tz-funkgeraete';
/** Name der in die PDF eingebetteten Datei */
export const PDF_DATEN_FUNKGERAETE = 'tz-funkgeraete.json';

export interface Datei {
  format: typeof DATEI_FORMAT;
  version: 1;
  exportiert: string;
  bestaende: Bestand[];
}

export function dateiInhalt(liste: Bestand[], zeitpunkt = new Date()): string {
  const datei: Datei = { format: DATEI_FORMAT, version: 1, exportiert: zeitpunkt.toISOString(), bestaende: liste };
  return JSON.stringify(datei);
}

export function dateiLesen(text: string): Bestand[] {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('Keine Datei der App Funkgeräte.');
  }
  if (!o || typeof o !== 'object' || (o as { format?: unknown }).format !== DATEI_FORMAT) throw new Error('Keine Datei der App Funkgeräte.');
  const r = o as Partial<Datei>;
  const liste = (Array.isArray(r.bestaende) ? r.bestaende : [])
    .map((b) => bestandNormalisieren(b, einstellungenVorgabe))
    .filter((b): b is Bestand => !!b);
  if (!liste.length) throw new Error('Die Datei enthält keinen Bestand.');
  return liste;
}

/** Dateiname ohne Sonderzeichen */
export function dateiStamm(b: Bestand): string {
  const name = (b.name || 'Bestand').replace(/[^\p{L}\p{N} _.-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `Funkgeraete ${name}`;
}
