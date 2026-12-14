// Excel (.xlsx) im Aufbau der Vorlage „Übersicht_HRT_TZ_2026.xlsx“:
//   Blatt „Übersicht TZ HRT & Zubehör“: Kopf Zeile 1, Spalten A–K wie die Vorlage (Lfd.-Nr. über die Zeilen eines Satzes
//     verbunden, „-“ für leere Zellen). Die App ergänzt rechts L–O: Bemerkung, Programmierstand, Programmiert am,
//     Programmiert von.
//   Je Programmierstand ein Blatt wie „Programmierung HRT“: Zeile 1 Favoriten-Ordner (je zwei Spalten verbunden),
//     Zeile 2 „Rufgruppe“/„Modus“, darunter die Einträge.
//   Von der App zusätzlich: Blatt „Verlauf“ und Blatt „Einstellungen“ (Auswahllisten, Vorwarnzeit, Soll-Stand).
// Eingelesen werden die bisherige Vorlage und die von der App erzeugten Dateien. Spalten werden über die Kopfzeile
// erkannt. Die Bibliothek exceljs wird erst beim ersten Gebrauch geladen.

import type { Cell, Fill, Workbook, Worksheet } from 'exceljs';
import { aktive, aktiveStaende, heute, nachNr, pruefStatus, type PruefStatus } from './auswertung';
import { neueId, neuerBestand, neuerStand, neuesTeil } from './bestand';
import type { Bestand, Programmierstand, Satz, Vermerk } from './typen';
import { einstellungenVorgabe, GERAETE_TYPEN, TYP_LEGENDE, TYPEN_VORGABE } from './vorgaben';

type ExcelModul = typeof import('exceljs');

async function exceljs(): Promise<ExcelModul> {
  const m = (await import('exceljs')) as ExcelModul & { default?: ExcelModul };
  return typeof m.Workbook === 'function' ? m : (m.default as ExcelModul);
}

// ---------- Hilfen ----------

const DATUM = 'DD.MM.YYYY';
const BLAU = 'FF003399';
export const BLATT_UEBERSICHT = 'Übersicht TZ HRT & Zubehör';
const LEER = '-';

const fuellung = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const STATUS_FARBE: Record<PruefStatus, { bg: string; text: string }> = {
  Überfällig: { bg: 'FFFEE2E2', text: 'FF991B1B' },
  'Bald fällig': { bg: 'FFFEF3C7', text: 'FF92400E' },
  OK: { bg: 'FFDCFCE7', text: 'FF166534' },
};
const RAHMEN = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } };

const alsDatum = (iso: string): Date | null => {
  if (!iso) return null;
  const [j, m, t] = iso.split('-').map(Number);
  return new Date(Date.UTC(j ?? 1970, (m ?? 1) - 1, t ?? 1));
};

function kopfzeile(ws: Worksheet, zeile: number, texte: string[], spalte = 1): void {
  texte.forEach((t, i) => {
    const z = ws.getCell(zeile, spalte + i);
    z.value = t;
    z.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    z.fill = fuellung(BLAU);
    z.alignment = { wrapText: true, vertical: 'middle' };
    z.border = { top: RAHMEN, bottom: RAHMEN, left: RAHMEN, right: RAHMEN };
  });
}

/** Blattname: höchstens 31 Zeichen, ohne : \ / ? * [ ] */
export function blattName(name: string, vergeben: Set<string>): string {
  const sauber = name.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Programmierung';
  let n = sauber.slice(0, 31);
  let i = 2;
  while (vergeben.has(n.toLowerCase())) n = `${sauber.slice(0, 26)} (${i++})`;
  vergeben.add(n.toLowerCase());
  return n;
}

/** Spalten des Blatts „Übersicht TZ HRT & Zubehör“ (A–K wie Vorlage, L–O von der App) */
export const UEBERSICHT_KOPF = [
  'Lfd.-Nr.',
  'Name',
  'Typ',
  'Bezeichnung',
  'SN',
  'ISSI',
  'THWin SaNr.',
  'Handsprechgarnitur',
  'nächster Prüftermin',
  'Zuordnung Einheit',
  'Aktuelle Verlastung',
  'Bemerkung',
  'Programmierstand',
  'Programmiert am',
  'Programmiert von',
];

export const VERLAUF_KOPF = ['Lfd.-Nr.', 'Name', 'Art', 'Datum', 'Einheit vorher', 'Verlastung vorher', 'Einheit', 'Verlastung', 'Programmierstand', 'Durchgeführt von', 'Bemerkung', 'Erfasst'];

// ---------- Ausgabe ----------

function blattUebersicht(wb: Workbook, b: Bestand, h: string): void {
  const ws = wb.addWorksheet(BLATT_UEBERSICHT, { views: [{ state: 'frozen', ySplit: 1 }] });
  kopfzeile(ws, 1, UEBERSICHT_KOPF);
  ws.getRow(1).height = 30;
  const standName = (id: string): string => b.staende.find((s) => s.id === id)?.name ?? '';
  let r = 2;
  const saetze = [...aktive(b)].sort(nachNr);
  for (const s of saetze) {
    const teile = s.teile.length ? s.teile : [neuesTeil()];
    const start = r;
    teile.forEach((t, i) => {
      const z = (sp: number): Cell => ws.getCell(r, sp);
      const w = (sp: number, wert: string): void => {
        z(sp).value = wert || LEER;
      };
      if (i === 0) z(1).value = s.nr || null;
      w(2, i === 0 ? s.name : '');
      w(3, t.typ);
      w(4, t.bezeichnung);
      w(5, t.sn);
      // ISSI wie in der Vorlage als Zahl, wenn sie nur aus Ziffern besteht
      z(6).value = /^\d{1,15}$/.test(t.issi) ? Number(t.issi) : t.issi || LEER;
      w(7, t.sanr);
      w(8, t.hsg);
      const d = alsDatum(t.pruefTermin);
      if (d) {
        z(9).value = d;
        z(9).numFmt = DATUM;
        const p = pruefStatus(t.pruefTermin, h, b.einstellungen.vorwarnTage);
        if (p && p.status !== 'OK') {
          z(9).fill = fuellung(STATUS_FARBE[p.status].bg);
          z(9).font = { bold: true, color: { argb: STATUS_FARBE[p.status].text } };
        }
      } else z(9).value = LEER;
      w(10, s.einheit);
      w(11, s.verlastung);
      if (i === 0) {
        z(12).value = s.bemerkung || null;
        z(13).value = standName(s.programmStand) || null;
        const pd = alsDatum(s.programmDatum);
        z(14).value = pd;
        if (pd) z(14).numFmt = DATUM;
        z(15).value = s.programmVon || null;
      }
      for (let sp = 1; sp <= UEBERSICHT_KOPF.length; sp++) z(sp).border = { top: RAHMEN, bottom: RAHMEN, left: RAHMEN, right: RAHMEN };
      r++;
    });
    if (r - 1 > start) ws.mergeCells(start, 1, r - 1, 1);
    ws.getCell(start, 1).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: UEBERSICHT_KOPF.length } };
  [9, 12, 12, 20, 16, 11, 14, 19, 18, 18, 22, 28, 22, 15, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

/** Platzhalter für einen Programmierstand ohne Favoriten-Ordner (damit das Blatt wieder als Programmierstand erkannt wird) */
const OHNE_ORDNER = '(keine Favoriten-Ordner)';

function blattProgrammierung(wb: Workbook, st: Programmierstand, name: string): void {
  const ws = wb.addWorksheet(name);
  if (!st.ordner.length) {
    ws.getCell(1, 1).value = OHNE_ORDNER;
    kopfzeile(ws, 2, ['Rufgruppe', 'Modus']);
  }
  st.ordner.forEach((o, i) => {
    const sp = 1 + 2 * i;
    ws.getCell(1, sp).value = o.name;
    ws.mergeCells(1, sp, 1, sp + 1);
    ws.getCell(1, sp).font = { bold: true };
    ws.getCell(1, sp).alignment = { horizontal: 'center' };
    kopfzeile(ws, 2, ['Rufgruppe', 'Modus'], sp);
    o.eintraege.forEach((e, n) => {
      ws.getCell(3 + n, sp).value = e.rufgruppe || null;
      ws.getCell(3 + n, sp + 1).value = e.modus || null;
    });
    ws.getColumn(sp).width = 18;
    ws.getColumn(sp + 1).width = 9;
  });
  if (st.bemerkung) {
    const r = 4 + Math.max(0, ...st.ordner.map((o) => o.eintraege.length));
    ws.getCell(r, 1).value = 'Bemerkung:';
    ws.getCell(r, 1).font = { bold: true };
    ws.getCell(r, 2).value = st.bemerkung;
  }
}

function blattVerlauf(wb: Workbook, b: Bestand): void {
  const ws = wb.addWorksheet('Verlauf', { views: [{ state: 'frozen', ySplit: 1 }] });
  kopfzeile(ws, 1, VERLAUF_KOPF);
  let r = 2;
  const eintraege = aktive(b)
    .flatMap((s) => s.verlauf.map((v) => ({ s, v })))
    .sort((a, c) => (c.v.datum + c.v.erfasst).localeCompare(a.v.datum + a.v.erfasst));
  for (const { s, v } of eintraege) {
    const werte: (string | number | Date | null)[] = [
      s.nr || null,
      s.name,
      v.art === 'programmierung' ? 'Programmierung' : 'Umsetzung',
      alsDatum(v.datum),
      v.einheitVorher,
      v.verlastungVorher,
      v.einheit,
      v.verlastung,
      v.standName,
      v.von,
      v.bemerkung,
      v.erfasst ? new Date(v.erfasst) : null,
    ];
    werte.forEach((w, i) => {
      const z = ws.getCell(r, i + 1);
      z.value = w === '' ? null : w;
      if (w instanceof Date) z.numFmt = i === 11 ? 'DD.MM.YYYY HH:MM' : DATUM;
    });
    r++;
  }
  [9, 12, 15, 12, 14, 18, 14, 18, 22, 18, 30, 17].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function blattEinstellungen(wb: Workbook, b: Bestand): void {
  const ws = wb.addWorksheet('Einstellungen');
  ws.getCell('A1').value = 'Einstellungen';
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: BLAU } };
  ws.getCell('A2').value = 'Erzeugt mit der App „Funkgeräte“. Änderungen bitte in der App unter „Einstellungen“ vornehmen.';
  ws.getCell('A4').value = 'Vorwarnzeit Prüftermin [Tage]';
  ws.getCell('B4').value = b.einstellungen.vorwarnTage;
  ws.getCell('A5').value = 'Soll-Programmierstand';
  ws.getCell('B5').value = b.staende.find((s) => s.id === b.einstellungen.sollStand && !s.geloescht)?.name ?? null;
  kopfzeile(ws, 7, ['Zuordnung Einheit', 'Aktuelle Verlastung', 'Typ', 'Legende']);
  const spalten = [b.einstellungen.einheiten, b.einstellungen.verlastungen, b.einstellungen.typen, b.einstellungen.typen.map((t) => TYP_LEGENDE[t] ?? '')];
  spalten.forEach((l, s) => l.forEach((w, i) => (ws.getCell(8 + i, s + 1).value = w || null)));
  [30, 24, 16, 34].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

/** Excel-Datei des Bestands */
export async function excelErzeugen(b: Bestand, jetzt = new Date()): Promise<Blob> {
  const E = await exceljs();
  const wb = new E.Workbook();
  wb.creator = 'TZ-App Funkgeräte';
  wb.created = jetzt;
  const h = heute(jetzt);
  blattUebersicht(wb, b, h);
  const vergeben = new Set([BLATT_UEBERSICHT.toLowerCase(), 'verlauf', 'einstellungen']);
  for (const st of aktiveStaende(b)) blattProgrammierung(wb, st, blattName(st.name || 'Programmierung', vergeben));
  blattVerlauf(wb, b);
  blattEinstellungen(wb, b);
  const puffer = await wb.xlsx.writeBuffer();
  return new Blob([puffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- Einlesen ----------

/** Zellwert; Formeln ohne gespeichertes Ergebnis, die nur auf eine Zelle verweisen (z. B. „=G6“), werden aufgelöst. */
function wert(ws: Worksheet, z: Cell | undefined, tiefe = 0): unknown {
  const v = z?.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { formula?: string; sharedFormula?: string; result?: unknown };
    if (o.formula !== undefined || o.sharedFormula !== undefined) {
      if (o.result !== undefined && o.result !== null && typeof o.result !== 'object') return o.result;
      if (o.result instanceof Date) return o.result;
      const ref = (o.formula ?? '').replace(/\$/g, '').match(/^([A-Z]{1,3}\d+)$/);
      if (ref?.[1] && tiefe < 10) return wert(ws, ws.getCell(ref[1]), tiefe + 1);
      return null;
    }
  }
  return v;
}

function zellText(ws: Worksheet, z: Cell | undefined): string {
  const v = wert(ws, z);
  if (v === null || v === undefined || v instanceof Date) return '';
  let t: string;
  if (typeof v === 'object') {
    const o = v as { richText?: { text: string }[]; text?: unknown };
    if (o.richText) t = o.richText.map((x) => x.text).join('');
    else if (o.text !== undefined) t = String(o.text);
    else return '';
  } else t = String(v);
  t = t.trim();
  return t === LEER || t === '–' ? '' : t;
}

const iso = (j: number, m: number, t: number): string => `${String(j).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;

/** Datum aus einer Zelle: Excel-Datum, Seriennummer oder Text TT.MM.JJJJ / JJJJ-MM-TT */
function zellDatum(ws: Worksheet, z: Cell | undefined): string {
  const v = wert(ws, z);
  if (v instanceof Date) return iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number' && v > 0) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  if (typeof v === 'string') {
    const s = v.trim();
    let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
    if (m) return iso(Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  return '';
}

const kopfSchluessel = (t: string): string => t.toLowerCase().replace(/[\s.\-]+/g, '');

/** Ist die Zelle Teil eines verbundenen Bereichs, aber nicht dessen erste Zelle? */
const folgezelle = (z: Cell): boolean => z.isMerged && z.master.address !== z.address;

interface Spalten {
  nr: number;
  name: number;
  typ: number;
  bezeichnung: number;
  sn: number;
  issi: number;
  sanr: number;
  hsg: number;
  pruef: number;
  einheit: number;
  verlastung: number;
  bemerkung: number;
  stand: number;
  programmDatum: number;
  programmVon: number;
}

const KOPF_SPALTEN: Record<keyof Spalten, string[]> = {
  nr: ['lfdnr', 'lfdnummer', 'nr'],
  name: ['name'],
  typ: ['typ'],
  bezeichnung: ['bezeichnung'],
  sn: ['sn', 'seriennummer', 'seriennr'],
  issi: ['issi'],
  sanr: ['thwinsanr', 'sanr', 'thwinsachnummer'],
  hsg: ['handsprechgarnitur', 'hsg'],
  pruef: ['nächsterprüftermin', 'prüftermin'],
  einheit: ['zuordnungeinheit', 'einheit'],
  verlastung: ['aktuelleverlastung', 'verlastung'],
  bemerkung: ['bemerkung'],
  stand: ['programmierstand'],
  programmDatum: ['programmiertam'],
  programmVon: ['programmiertvon'],
};

/** Sucht in den ersten Zeilen die Kopfzeile mit „Lfd.-Nr.“ und „Typ“. */
function kopfFinden(ws: Worksheet): { zeile: number; sp: Spalten } | null {
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const sp: Partial<Spalten> = {};
    const anzahl = Math.max(ws.getRow(r).cellCount, ws.columnCount);
    for (let c = 1; c <= anzahl; c++) {
      const k = kopfSchluessel(zellText(ws, ws.getCell(r, c)));
      if (!k) continue;
      for (const [feld, namen] of Object.entries(KOPF_SPALTEN) as [keyof Spalten, string[]][]) if (!sp[feld] && namen.includes(k)) sp[feld] = c;
    }
    if (sp.nr && sp.typ) {
      const alle: Spalten = { nr: 0, name: 0, typ: 0, bezeichnung: 0, sn: 0, issi: 0, sanr: 0, hsg: 0, pruef: 0, einheit: 0, verlastung: 0, bemerkung: 0, stand: 0, programmDatum: 0, programmVon: 0, ...sp };
      return { zeile: r, sp: alle };
    }
  }
  return null;
}

/** Liest ein Blatt im Aufbau „Programmierung HRT“. null, wenn es keine Kopfzeile „Rufgruppe“/„Modus“ hat. */
function standLesen(ws: Worksheet): Programmierstand | null {
  let kopf = 0;
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !kopf; r++) {
    for (let c = 1; c <= ws.columnCount; c++) if (kopfSchluessel(zellText(ws, ws.getCell(r, c))) === 'rufgruppe') kopf = r;
  }
  if (!kopf) return null;
  const st = neuerStand(ws.name);
  for (let c = 1; c <= ws.columnCount; c++) {
    if (kopfSchluessel(zellText(ws, ws.getCell(kopf, c))) !== 'rufgruppe') continue;
    const modusSp = kopfSchluessel(zellText(ws, ws.getCell(kopf, c + 1))) === 'modus' ? c + 1 : 0;
    const titel = kopf > 1 ? ws.getCell(kopf - 1, c) : undefined;
    const name = titel ? zellText(ws, titel.isMerged ? titel.master : titel) : '';
    const eintraege = [];
    for (let r = kopf + 1; r <= ws.rowCount; r++) {
      const rg = zellText(ws, ws.getCell(r, c));
      const mo = modusSp ? zellText(ws, ws.getCell(r, modusSp)) : '';
      if (!rg && !mo) break;
      eintraege.push({ rufgruppe: rg, modus: mo });
    }
    if (name === OHNE_ORDNER && !eintraege.length) continue;
    st.ordner.push({ name: name || `Favoriten_${st.ordner.length + 1}`, eintraege });
  }
  // Bemerkung (von der App geschrieben): Zeile „Bemerkung:“ in Spalte A
  for (let r = kopf + 1; r <= ws.rowCount; r++) if (zellText(ws, ws.getCell(r, 1)) === 'Bemerkung:') st.bemerkung = zellText(ws, ws.getCell(r, 2));
  return st;
}

function einstellungenLesen(ws: Worksheet | undefined): { einheiten: string[]; verlastungen: string[]; typen: string[]; vorwarn: number | null; soll: string } | null {
  if (!ws) return null;
  let kopf = 0;
  let vorwarn: number | null = null;
  let soll = '';
  ws.eachRow((row, nr) => {
    const a = zellText(ws, row.getCell(1));
    if (a === 'Zuordnung Einheit' && !kopf) kopf = nr;
    if (a.startsWith('Vorwarnzeit')) {
      const n = Number(zellText(ws, row.getCell(2)).replace(',', '.'));
      vorwarn = Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
    }
    if (a === 'Soll-Programmierstand') soll = zellText(ws, row.getCell(2));
  });
  if (!kopf) return null;
  const spalte = (c: number): string[] => {
    const l: string[] = [];
    for (let r = kopf + 1; r <= ws.rowCount; r++) {
      const t = zellText(ws, ws.getCell(r, c));
      if (t && !l.includes(t)) l.push(t);
    }
    return l;
  };
  return { einheiten: spalte(1), verlastungen: spalte(2), typen: spalte(3), vorwarn, soll };
}

function verlaufLesen(ws: Worksheet | undefined, saetze: Satz[], staende: Programmierstand[]): number {
  if (!ws || zellText(ws, ws.getCell(1, 3)) !== 'Art' || zellText(ws, ws.getCell(1, 4)) !== 'Datum') return 0;
  let n = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const t = (c: number): string => zellText(ws, ws.getCell(r, c));
    const nr = Number(t(1)) || 0;
    const s = saetze.find((x) => x.nr === nr && x.name === t(2)) ?? saetze.find((x) => x.name && x.name === t(2));
    const datum = zellDatum(ws, ws.getCell(r, 4));
    if (!s || !datum) continue;
    const erfasstZelle = wert(ws, ws.getCell(r, 12));
    const art = t(3) === 'Programmierung' ? 'programmierung' : 'zuordnung';
    const standName = t(9);
    const v: Vermerk = {
      art,
      datum,
      einheitVorher: t(5),
      verlastungVorher: t(6),
      einheit: t(7),
      verlastung: t(8),
      stand: art === 'programmierung' ? (staende.find((x) => x.name === standName)?.id ?? '') : '',
      standName,
      von: t(10),
      bemerkung: t(11),
      erfasst: erfasstZelle instanceof Date ? erfasstZelle.toISOString() : new Date().toISOString(),
    };
    s.verlauf.push(v);
    n++;
  }
  for (const s of saetze) s.verlauf.sort((a, b) => (a.datum + a.erfasst).localeCompare(b.datum + b.erfasst));
  return n;
}

export interface ExcelErgebnis {
  bestand: Bestand;
  /** Anzahl Programmierstände und Verlaufseinträge */
  staende: number;
  verlauf: number;
}

/** Liest eine Excel-Datei im Aufbau der Vorlage als neuen Bestand. */
export async function excelLesen(daten: ArrayBuffer, name: string): Promise<ExcelErgebnis> {
  const E = await exceljs();
  const wb = new E.Workbook();
  try {
    await wb.xlsx.load(daten);
  } catch {
    throw new Error('Die Datei ist keine lesbare Excel-Datei (.xlsx).');
  }
  let ws: Worksheet | undefined;
  let kopf: ReturnType<typeof kopfFinden> = null;
  for (const blatt of wb.worksheets) {
    kopf = kopfFinden(blatt);
    if (kopf) {
      ws = blatt;
      break;
    }
  }
  if (!ws || !kopf) throw new Error(`Kein Blatt mit den Spalten der Vorlage gefunden (Kopfzeile mit „Lfd.-Nr.“, „Name“, „Typ“ … wie im Blatt „${BLATT_UEBERSICHT}“).`);
  const blatt = ws;
  const { zeile, sp } = kopf;

  const b = neuerBestand(name);
  // Programmierstände: alle Blätter mit „Rufgruppe“/„Modus“
  for (const x of wb.worksheets) {
    if (x === blatt) continue;
    const st = standLesen(x);
    if (st) b.staende.push(st);
  }

  const saetze: Satz[] = [];
  const standNamen = new Map<Satz, string>();
  let akt: Satz | null = null;
  const t = (r: number, c: number): string => (c ? zellText(blatt, blatt.getCell(r, c)) : '');
  for (let r = zeile + 1; r <= blatt.rowCount; r++) {
    const nrZelle = blatt.getCell(r, sp.nr);
    const typ = t(r, sp.typ);
    const felder = [sp.name, sp.typ, sp.bezeichnung, sp.sn, sp.issi, sp.sanr, sp.hsg, sp.einheit, sp.verlastung].map((c) => t(r, c));
    const pruef = sp.pruef ? zellDatum(blatt, blatt.getCell(r, sp.pruef)) : '';
    const nrText = folgezelle(nrZelle) ? '' : t(r, sp.nr);
    if (!nrText && !felder.some(Boolean) && !pruef) continue;
    // Neuer Satz: Lfd.-Nr. steht in der Zeile (nicht verbundene Folgezelle) oder es beginnt ein neues Funkgerät ohne Nummer
    const neu = !akt || !!nrText || (!folgezelle(nrZelle) && GERAETE_TYPEN.includes(typ) && akt.teile.some((x) => GERAETE_TYPEN.includes(x.typ)));
    if (neu) {
      akt = {
        id: neueId(),
        nr: Number(nrText.replace(/[^\d]/g, '')) || 0,
        name: t(r, sp.name),
        einheit: t(r, sp.einheit),
        verlastung: t(r, sp.verlastung),
        teile: [],
        programmStand: '',
        programmDatum: sp.programmDatum ? zellDatum(blatt, blatt.getCell(r, sp.programmDatum)) : '',
        programmVon: t(r, sp.programmVon),
        bemerkung: t(r, sp.bemerkung),
        verlauf: [],
        geaendert: new Date().toISOString(),
      };
      if (t(r, sp.stand)) standNamen.set(akt, t(r, sp.stand));
      saetze.push(akt);
    } else if (akt) {
      if (!akt.name) akt.name = t(r, sp.name);
      if (!akt.einheit) akt.einheit = t(r, sp.einheit);
      if (!akt.verlastung) akt.verlastung = t(r, sp.verlastung);
    }
    const hsg = t(r, sp.hsg);
    akt?.teile.push(
      neuesTeil({
        typ,
        bezeichnung: t(r, sp.bezeichnung),
        sn: t(r, sp.sn),
        issi: t(r, sp.issi),
        sanr: t(r, sp.sanr),
        hsg: /^ja$/i.test(hsg) ? 'Ja' : /^nein$/i.test(hsg) ? 'Nein' : '',
        pruefTermin: pruef,
      })
    );
  }
  if (!saetze.length) throw new Error(`Im Blatt „${blatt.name}“ stehen unter der Kopfzeile keine Geräte.`);
  // Fehlende Lfd.-Nr. fortlaufend ergänzen
  let max = Math.max(0, ...saetze.map((s) => s.nr));
  for (const s of saetze) if (!s.nr) s.nr = ++max;
  // Programmierstand je Satz über den Namen
  for (const [s, n] of standNamen) {
    let st = b.staende.find((x) => x.name === n);
    if (!st) {
      st = neuerStand(n);
      b.staende.push(st);
    }
    s.programmStand = st.id;
  }

  // Einstellungen: aus dem Blatt der App, sonst aus den Daten
  const reihenfolge = (werte: string[]): string[] => [...new Set(werte.filter(Boolean))];
  const v = einstellungenVorgabe();
  const einst = einstellungenLesen(wb.getWorksheet('Einstellungen'));
  b.einstellungen = {
    einheiten: einst?.einheiten.length ? einst.einheiten : reihenfolge(saetze.map((s) => s.einheit)),
    verlastungen: einst?.verlastungen.length ? einst.verlastungen : reihenfolge(saetze.map((s) => s.verlastung)),
    typen: einst?.typen.length ? einst.typen : reihenfolge([...TYPEN_VORGABE, ...saetze.flatMap((s) => s.teile.map((x) => x.typ))]),
    vorwarnTage: einst?.vorwarn ?? v.vorwarnTage,
    // Vorlage mit genau einem Blatt „Programmierung …“: dieser Stand ist der Soll-Stand
    sollStand: einst ? (b.staende.find((x) => x.name === einst.soll)?.id ?? '') : b.staende.length === 1 ? (b.staende[0]?.id ?? '') : '',
    geaendert: new Date().toISOString(),
  };
  const verlauf = verlaufLesen(wb.getWorksheet('Verlauf'), saetze, b.staende);
  b.saetze = saetze;
  return { bestand: b, staende: b.staende.length, verlauf };
}
