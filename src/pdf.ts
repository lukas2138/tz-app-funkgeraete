// PDF-Bericht (A4 quer) mit pdf-lib: Übersicht (Bestand nach Einheit und Verlastung, fällige Prüftermine, Stand der
// Programmierung), danach Geräte und Zubehör wie Blatt „Übersicht TZ HRT & Zubehör“, Programmierung je Gerät,
// je Programmierstand die Favoriten-Ordner wie Blatt „Programmierung HRT“ und der Verlauf.
// Die Daten des Bestands stecken zusätzlich als Datei „tz-funkgeraete.json“ in der PDF; die PDF lässt sich deshalb
// in der App wieder einlesen.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import {
  aktive,
  aktiveStaende,
  alleAuswerten,
  datumDe,
  geraet,
  gruppieren,
  heute,
  nachNr,
  nachStand,
  pruefStatus,
  termine,
  typenListe,
  zaehlen,
  type Gruppe,
  type ProgStatus,
  type PruefStatus,
} from './auswertung';
import { APP_ADRESSE, PDF_DATEN_FUNKGERAETE, dateiInhalt, dateiStamm } from './codec';
import { datenEinbetten } from './pdfdaten';
import type { Bestand, Vermerk } from './typen';
import { LEGENDE_TEXT } from './vorgaben';

const B = 841.89;
const H = 595.28;
const RAND = 32;
const ZEILE = 14;
const SCHRIFT = 8;
const BREITE = B - 2 * RAND;

const BLAU = rgb(0, 0.2, 0.6);
const LINIE = rgb(0.75, 0.75, 0.75);
const KOPF_BG = rgb(0.9, 0.92, 0.96);
type Farbe = { bg: RGB; text: RGB };
const ROT: Farbe = { bg: rgb(0.996, 0.886, 0.886), text: rgb(0.6, 0.106, 0.106) };
const GELB: Farbe = { bg: rgb(0.996, 0.953, 0.78), text: rgb(0.573, 0.251, 0.055) };
const GRUEN: Farbe = { bg: rgb(0.863, 0.988, 0.906), text: rgb(0.086, 0.396, 0.204) };
const GRAU: Farbe = { bg: rgb(0.898, 0.906, 0.922), text: rgb(0.216, 0.255, 0.318) };
const PRUEF_FARBE: Record<PruefStatus, Farbe> = { Überfällig: ROT, 'Bald fällig': GELB, OK: GRUEN };
const PROG_FARBE: Record<ProgStatus, Farbe> = { 'Soll-Stand': GRUEN, Abweichend: GELB, Programmiert: GRUEN, 'Keine Angabe': GRAU };

interface Spalte {
  titel: string;
  breite: number;
  rechts?: boolean;
}
/** Zellwert: Text oder farbig hinterlegter Text */
type Wert = string | { text: string; farbe: Farbe };

class Bericht {
  seite!: PDFPage;
  y = 0;
  readonly seiten: PDFPage[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly n: PDFFont,
    readonly f: PDFFont,
    readonly titel: string,
    readonly stand: string
  ) {}

  /** Nur Zeichen, die die Standardschrift darstellen kann */
  sauber(t: string): string {
    const satz = this.n.getCharacterSet();
    return [...t.replace(/\s+/g, ' ')].map((z) => (satz.includes(z.codePointAt(0) ?? 0) ? z : z === '⚠' ? '!' : z === '→' ? '>' : '?')).join('');
  }

  kuerzen(t: string, breite: number, font: PDFFont, groesse = SCHRIFT): string {
    let s = this.sauber(t);
    if (font.widthOfTextAtSize(s, groesse) <= breite) return s;
    while (s.length > 1 && font.widthOfTextAtSize(s + '…', groesse) > breite) s = s.slice(0, -1);
    return s + '…';
  }

  text(t: string, x: number, y: number, o: { font?: PDFFont; groesse?: number; farbe?: RGB } = {}): void {
    this.seite.drawText(this.sauber(t), { x, y, size: o.groesse ?? SCHRIFT, font: o.font ?? this.n, color: o.farbe ?? rgb(0, 0, 0) });
  }

  neueSeite(): void {
    this.seite = this.doc.addPage([B, H]);
    this.seiten.push(this.seite);
    this.seite.drawRectangle({ x: 0, y: H - 34, width: B, height: 34, color: BLAU });
    this.text('Funkgeräte – Zuordnung, Prüftermine und Programmierung', RAND, H - 22, { font: this.f, groesse: 13, farbe: rgb(1, 1, 1) });
    const rechts = this.sauber(`${this.titel ? this.titel + ' · ' : ''}Stand: ${this.stand}`);
    this.text(rechts, B - RAND - this.n.widthOfTextAtSize(rechts, 10), H - 21, { groesse: 10, farbe: rgb(1, 1, 1) });
    this.y = H - 34 - 22;
  }

  platz(hoehe: number): boolean {
    return this.y - hoehe >= RAND + 16;
  }

  ueberschrift(t: string, groesse = 11, x = RAND): void {
    if (!this.platz(groesse + 2 * ZEILE)) this.neueSeite();
    this.text(t, x, this.y, { font: this.f, groesse, farbe: BLAU });
    this.y -= groesse + 6;
  }

  absatz(t: string, farbe = rgb(0.3, 0.3, 0.3)): void {
    if (!this.platz(ZEILE)) this.neueSeite();
    this.text(this.kuerzen(t, BREITE, this.n), RAND, this.y, { groesse: SCHRIFT, farbe });
    this.y -= ZEILE;
  }

  /** Spaltentitel auf höchstens zwei Zeilen umbrechen */
  private titelZeilen(t: string, breite: number): string[] {
    const woerter = this.sauber(t).split(' ');
    const zeilen: string[] = [];
    let z = '';
    for (const w of woerter) {
      const probe = z ? z + ' ' + w : w;
      if (!z || this.f.widthOfTextAtSize(probe, 7.5) <= breite) z = probe;
      else {
        zeilen.push(z);
        z = w;
      }
    }
    zeilen.push(z);
    if (zeilen.length > 2) return [zeilen[0] ?? '', this.kuerzen(zeilen.slice(1).join(' '), breite, this.f, 7.5)];
    return zeilen.map((x) => this.kuerzen(x, breite, this.f, 7.5));
  }

  private kopf(spalten: Spalte[], x0: number): void {
    const breite = spalten.reduce((s, c) => s + c.breite, 0);
    const titel = spalten.map((c) => this.titelZeilen(c.titel, c.breite - 6));
    const zeilen = Math.max(...titel.map((t) => t.length));
    const hoehe = zeilen * 9 + 7;
    this.seite.drawRectangle({ x: x0, y: this.y - hoehe + 4, width: breite, height: hoehe, color: KOPF_BG, borderColor: LINIE, borderWidth: 0.5 });
    let x = x0;
    spalten.forEach((c, i) => {
      (titel[i] ?? []).forEach((t, n) => {
        const xt = c.rechts ? x + c.breite - 3 - this.f.widthOfTextAtSize(t, 7.5) : x + 3;
        this.text(t, xt, this.y - 6 - n * 9, { font: this.f, groesse: 7.5 });
      });
      x += c.breite;
    });
    this.y -= hoehe;
  }

  /** Tabelle mit Seitenumbruch; der Kopf wird auf jeder Seite wiederholt. `trenner(i)`: dicke Linie über Zeile i. */
  tabelle(spalten: Spalte[], zeilen: Wert[][], o: { x0?: number; fett?: (i: number) => boolean; trenner?: (i: number) => boolean } = {}): void {
    const x0 = o.x0 ?? RAND;
    if (!this.platz(2 * ZEILE + 4)) this.neueSeite();
    this.kopf(spalten, x0);
    const breite = spalten.reduce((s, c) => s + c.breite, 0);
    zeilen.forEach((z, i) => {
      if (!this.platz(ZEILE)) {
        this.neueSeite();
        this.kopf(spalten, x0);
      }
      let x = x0;
      const yo = this.y + 4;
      spalten.forEach((c, s) => {
        const w = z[s] ?? '';
        this.seite.drawRectangle({ x, y: yo - ZEILE, width: c.breite, height: ZEILE, borderColor: LINIE, borderWidth: 0.5 });
        const font = o.fett?.(i) ? this.f : this.n;
        if (typeof w === 'object') {
          if (w.text) {
            this.seite.drawRectangle({ x: x + 0.5, y: yo - ZEILE + 0.5, width: c.breite - 1, height: ZEILE - 1, color: w.farbe.bg });
            const t = this.kuerzen(w.text, c.breite - 6, this.f);
            this.text(t, c.rechts ? x + c.breite - 3 - this.f.widthOfTextAtSize(t, SCHRIFT) : x + 3, yo - ZEILE + 4, { font: this.f, farbe: w.farbe.text });
          }
        } else if (w) {
          const t = this.kuerzen(w, c.breite - 6, font);
          this.text(t, c.rechts ? x + c.breite - 3 - font.widthOfTextAtSize(t, SCHRIFT) : x + 3, yo - ZEILE + 4, { font });
        }
        x += c.breite;
      });
      if (o.trenner?.(i)) this.seite.drawLine({ start: { x: x0, y: yo }, end: { x: x0 + breite, y: yo }, thickness: 1.2, color: rgb(0.35, 0.35, 0.35) });
      this.y -= ZEILE;
    });
    this.y -= 10;
  }

  fusszeilen(): void {
    const n = this.seiten.length;
    this.seiten.forEach((s, i) => {
      this.seite = s;
      const links = `Erstellt mit der App „Funkgeräte“ · ${APP_ADRESSE}`;
      this.text(links, RAND, 16, { groesse: 7, farbe: rgb(0.4, 0.4, 0.4) });
      const rechts = `Seite ${i + 1} von ${n}`;
      this.text(rechts, B - RAND - this.n.widthOfTextAtSize(rechts, 7), 16, { groesse: 7, farbe: rgb(0.4, 0.4, 0.4) });
    });
  }
}

const zahlText = (n: number): string => String(n);
const farbig = (n: number, f: Farbe): Wert => (n ? { text: String(n), farbe: f } : '0');

/** Text eines Verlaufseintrags, z. B. „TZ-B / GKW1 → TZ-N / MzGW“ */
export function vermerkText(v: Vermerk): string {
  if (v.art === 'programmierung') return `Programmiert: ${v.standName || '(Programmierstand)'}`;
  const ort = (e: string, l: string): string => [e || '–', l || '–'].join(' / ');
  return `Umgesetzt: ${ort(v.einheitVorher, v.verlastungVorher)} → ${ort(v.einheit, v.verlastung)}`;
}

export async function pdfErzeugen(b: Bestand, jetzt = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const n = await doc.embedFont(StandardFonts.Helvetica);
  const f = await doc.embedFont(StandardFonts.HelveticaBold);
  const h = heute(jetzt);
  const r = new Bericht(doc, n, f, b.name, datumDe(h));
  const alle = alleAuswerten(b, h);
  const typen = typenListe(b);
  const gesamt = zaehlen(b, alle, h);
  const staende = aktiveStaende(b);
  const soll = staende.find((s) => s.id === b.einstellungen.sollStand);

  // ---------- Übersicht ----------
  r.neueSeite();
  r.ueberschrift('Gesamtbestand');
  r.tabelle(
    [
      { titel: 'Sätze (Lfd.-Nr.)', breite: 70, rechts: true },
      ...typen.map((t): Spalte => ({ titel: t, breite: Math.min(60, 400 / Math.max(1, typen.length)), rechts: true })),
      { titel: 'Prüftermin überfällig', breite: 70, rechts: true },
      { titel: 'Prüftermin bald fällig', breite: 70, rechts: true },
      { titel: 'Programmierung abweichend', breite: 80, rechts: true },
      { titel: 'Programmierung ohne Angabe', breite: 80, rechts: true },
    ],
    [[zahlText(gesamt.saetze), ...typen.map((t) => zahlText(gesamt.typen[t] ?? 0)), farbig(gesamt.ueberfaellig, ROT), farbig(gesamt.bald, GELB), farbig(gesamt.abweichend, GELB), farbig(gesamt.keineAngabe, GRAU)]],
    { fett: () => true }
  );
  r.absatz(`Legende Typ: ${LEGENDE_TEXT}.`);
  r.absatz(
    `Prüftermin: Überfällig = Termin überschritten · Bald fällig = innerhalb von ${b.einstellungen.vorwarnTage} Tagen · Programmierung: Soll-Stand = ${soll ? `„${soll.name}“` : 'nicht festgelegt'}.`
  );
  r.y -= 4;

  // Nach Einheit und nach Verlastung nebeneinander
  const halb = (BREITE - 20) / 2;
  const gruppenTabelle = (titel: string, gruppen: Gruppe[], x0: number): void => {
    const sp = Math.min(50, Math.max(36, (halb - 80 - 2 * 48) / Math.max(1, typen.length)));
    const namen = Math.max(80, halb - typen.length * sp - 2 * 48);
    r.tabelle(
      [
        { titel, breite: namen },
        ...typen.map((t): Spalte => ({ titel: t, breite: sp, rechts: true })),
        { titel: 'Überfällig', breite: 48, rechts: true },
        { titel: 'Bald fällig', breite: 48, rechts: true },
      ],
      gruppen.map((g) => [g.name || '(ohne)', ...typen.map((t) => zahlText(g.z.typen[t] ?? 0)), farbig(g.z.ueberfaellig, ROT), farbig(g.z.bald, GELB)]),
      { x0 }
    );
  };
  const yStart = r.y;
  r.ueberschrift('Nach Zuordnung Einheit');
  gruppenTabelle('Einheit', gruppieren(b, h, 'einheit'), RAND);
  const yLinks = r.y;
  const xRechts = RAND + halb + 20;
  r.y = yStart;
  r.ueberschrift('Nach aktueller Verlastung', 11, xRechts);
  gruppenTabelle('Verlastung', gruppieren(b, h, 'verlastung'), xRechts);
  r.y = Math.min(r.y, yLinks);

  // Fällige Prüftermine
  const faellig = termine(b, h).filter((t) => t.status !== 'OK');
  r.ueberschrift(`Fällige Prüftermine (überfällig und innerhalb von ${b.einstellungen.vorwarnTage} Tagen)`);
  if (faellig.length) {
    r.tabelle(
      [
        { titel: 'Lfd.-Nr.', breite: 40, rechts: true },
        { titel: 'Name', breite: 80 },
        { titel: 'Typ', breite: 70 },
        { titel: 'Bezeichnung', breite: 120 },
        { titel: 'SN', breite: 90 },
        { titel: 'THWin SaNr.', breite: 80 },
        { titel: 'Zuordnung Einheit', breite: 70 },
        { titel: 'Aktuelle Verlastung', breite: 90 },
        { titel: 'Prüftermin', breite: 58 },
        { titel: 'Tage', breite: 30, rechts: true },
        { titel: 'Status', breite: BREITE - 728 },
      ],
      faellig.map((t) => [
        zahlText(t.satz.nr),
        t.satz.name,
        t.teil.typ,
        t.teil.bezeichnung,
        t.teil.sn,
        t.teil.sanr,
        t.satz.einheit,
        t.satz.verlastung,
        datumDe(t.datum),
        String(t.tage),
        { text: t.status, farbe: PRUEF_FARBE[t.status] },
      ])
    );
  } else r.absatz('Keine fälligen Prüftermine.');

  // Programmierung
  r.ueberschrift('Programmierung der Funkgeräte');
  const proStand = nachStand(b);
  r.tabelle(
    [
      { titel: 'Programmierstand', breite: 260 },
      { titel: 'Soll-Stand', breite: 60 },
      { titel: 'Funkgeräte', breite: 60, rechts: true },
    ],
    [
      ...staende.map((s): Wert[] => [s.name || '(ohne Namen)', s.id === b.einstellungen.sollStand ? 'ja' : '', zahlText(proStand.get(s.id) ?? 0)]),
      ['Keine Angabe', '', zahlText(proStand.get('') ?? 0)],
    ]
  );

  // ---------- Geräte und Zubehör (wie Blatt „Übersicht TZ HRT & Zubehör“) ----------
  r.neueSeite();
  r.ueberschrift('Geräte und Zubehör', 13);
  r.absatz(`Legende Typ: ${LEGENDE_TEXT}.`);
  const saetze = [...aktive(b)].sort(nachNr);
  const zeilen: Wert[][] = [];
  const ersteZeile = new Set<number>();
  for (const s of saetze) {
    ersteZeile.add(zeilen.length);
    (s.teile.length ? s.teile : [null]).forEach((t, i) => {
      const p = t ? pruefStatus(t.pruefTermin, h, b.einstellungen.vorwarnTage) : null;
      zeilen.push([
        i === 0 ? zahlText(s.nr) : '',
        i === 0 ? s.name : '',
        t?.typ ?? '',
        t?.bezeichnung ?? '',
        t?.sn ?? '',
        t?.issi ?? '',
        t?.sanr ?? '',
        t?.hsg ?? '',
        p && p.status !== 'OK' ? { text: datumDe(t?.pruefTermin ?? ''), farbe: PRUEF_FARBE[p.status] } : datumDe(t?.pruefTermin ?? ''),
        s.einheit,
        s.verlastung,
      ]);
    });
  }
  r.tabelle(
    [
      { titel: 'Lfd.-Nr.', breite: 40, rechts: true },
      { titel: 'Name', breite: 70 },
      { titel: 'Typ', breite: 62 },
      { titel: 'Bezeichnung', breite: 100 },
      { titel: 'SN', breite: 90 },
      { titel: 'ISSI', breite: 60 },
      { titel: 'THWin SaNr.', breite: 70 },
      { titel: 'Handsprechgarnitur', breite: 70 },
      { titel: 'nächster Prüftermin', breite: 62 },
      { titel: 'Zuordnung Einheit', breite: 66 },
      { titel: 'Aktuelle Verlastung', breite: BREITE - 690 },
    ],
    zeilen,
    { trenner: (i) => i > 0 && ersteZeile.has(i) }
  );

  // ---------- Programmierung je Gerät ----------
  const mitGeraet = alle.filter((a) => geraet(a.satz)).sort((a, c) => nachNr(a.satz, c.satz));
  if (mitGeraet.length) {
    r.ueberschrift('Programmierung je Funkgerät', 13);
    r.tabelle(
      [
        { titel: 'Lfd.-Nr.', breite: 40, rechts: true },
        { titel: 'Name', breite: 80 },
        { titel: 'Typ', breite: 44 },
        { titel: 'SN', breite: 90 },
        { titel: 'ISSI', breite: 60 },
        { titel: 'Zuordnung Einheit', breite: 70 },
        { titel: 'Aktuelle Verlastung', breite: 100 },
        { titel: 'Programmierstand', breite: 96 },
        { titel: 'Programmiert am', breite: 62 },
        { titel: 'Programmiert von', breite: 70 },
        { titel: 'Status', breite: BREITE - 712 },
      ],
      mitGeraet.map((a) => {
        const g = geraet(a.satz);
        return [
          zahlText(a.satz.nr),
          a.satz.name,
          g?.typ ?? '',
          g?.sn ?? '',
          g?.issi ?? '',
          a.satz.einheit,
          a.satz.verlastung,
          a.standName,
          datumDe(a.satz.programmDatum),
          a.satz.programmVon,
          a.progStatus ? { text: a.progStatus, farbe: PROG_FARBE[a.progStatus] } : '',
        ];
      })
    );
  }

  // ---------- Programmierstände (wie Blatt „Programmierung HRT“) ----------
  for (const st of staende) {
    r.neueSeite();
    r.ueberschrift(`Programmierstand: ${st.name || '(ohne Namen)'}${st.id === b.einstellungen.sollStand ? ' (Soll-Stand)' : ''}`, 13);
    if (st.bemerkung) r.absatz(st.bemerkung);
    const proReihe = 4;
    const sp = (BREITE - (proReihe - 1) * 12) / proReihe;
    for (let i = 0; i < st.ordner.length; i += proReihe) {
      const reihe = st.ordner.slice(i, i + proReihe);
      const hoehe = (Math.max(1, ...reihe.map((o) => o.eintraege.length)) + 3) * ZEILE + 24;
      if (!r.platz(hoehe)) r.neueSeite();
      const y0 = r.y;
      let yMin = y0;
      reihe.forEach((o, k) => {
        const x0 = RAND + k * (sp + 12);
        r.y = y0;
        r.text(r.kuerzen(o.name || 'Ordner', sp, f, 10), x0, r.y, { font: f, groesse: 10 });
        r.y -= 14;
        r.tabelle(
          [
            { titel: 'Rufgruppe', breite: sp - 50 },
            { titel: 'Modus', breite: 50 },
          ],
          o.eintraege.map((e) => [e.rufgruppe, e.modus]),
          { x0 }
        );
        yMin = Math.min(yMin, r.y);
      });
      r.y = yMin;
    }
    if (!st.ordner.length) r.absatz('Keine Favoriten-Ordner eingetragen.');
  }

  // ---------- Verlauf ----------
  const verlauf = aktive(b)
    .flatMap((s) => s.verlauf.map((v) => ({ s, v })))
    .sort((a, c) => (c.v.datum + c.v.erfasst).localeCompare(a.v.datum + a.v.erfasst));
  if (verlauf.length) {
    r.neueSeite();
    r.ueberschrift('Verlauf (Umsetzungen und Programmierungen, neueste zuerst)', 13);
    r.tabelle(
      [
        { titel: 'Datum', breite: 58 },
        { titel: 'Lfd.-Nr.', breite: 40, rechts: true },
        { titel: 'Name', breite: 76 },
        { titel: 'Vorgang', breite: 330 },
        { titel: 'Durchgeführt von', breite: 100 },
        { titel: 'Bemerkung', breite: BREITE - 604 },
      ],
      verlauf.map(({ s, v }) => [datumDe(v.datum), zahlText(s.nr), s.name, vermerkText(v), v.von, v.bemerkung])
    );
  }

  r.fusszeilen();
  doc.setTitle(`Funkgeräte${b.name ? ' – ' + b.name : ''} – Stand ${datumDe(h)}`);
  doc.setCreator('TZ-App Funkgeräte');
  doc.setProducer('TZ-App Funkgeräte');
  doc.setCreationDate(jetzt);
  doc.setModificationDate(jetzt);
  await datenEinbetten(doc, dateiInhalt([b], jetzt), jetzt, PDF_DATEN_FUNKGERAETE);
  return doc.save();
}

/** Dateiname mit Stand, z. B. „Funkgeraete TZ Lehrte Stand 2026-12-14.pdf“ */
export function dateiName(b: Bestand, endung: string, jetzt = new Date()): string {
  return `${dateiStamm(b)} Stand ${heute(jetzt)}${endung}`;
}
