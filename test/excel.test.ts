import { describe, expect, it } from 'vitest';
import { programmieren, umsetzen } from '../src/bestand';
import { PDF_DATEN_FUNKGERAETE, dateiLesen } from '../src/codec';
import { BLATT_UEBERSICHT, UEBERSICHT_KOPF, excelErzeugen, excelLesen } from '../src/excel';
import { pdfErzeugen } from '../src/pdf';
import { datenAuslesen } from '../src/pdfdaten';
import { beispiel } from './beispiel';

type E = typeof import('exceljs');
const exceljs = async (): Promise<E> => {
  const m = (await import('exceljs')) as E & { default?: E };
  return typeof m.Workbook === 'function' ? m : (m.default as E);
};

const felder = (b: ReturnType<typeof beispiel>) =>
  b.saetze.map((s) => [s.nr, s.name, s.einheit, s.verlastung, s.bemerkung, s.programmDatum, s.programmVon, s.teile.map((t) => [t.typ, t.bezeichnung, t.sn, t.issi, t.sanr, t.hsg, t.pruefTermin])]);

describe('Excel', () => {
  it('Ausgabe im Aufbau der Vorlage lässt sich wieder einlesen', async () => {
    const b = beispiel();
    programmieren(b.saetze[0]!, b.staende[0]!, '2026-11-01', 'Wart', '');
    umsetzen(b.saetze[1]!, 'TZ-N', 'MzGW', '2026-12-01', 'Wart', 'Tausch');
    b.saetze[2]!.bemerkung = 'Display defekt';
    const r = await excelLesen(await (await excelErzeugen(b, new Date('2026-12-14T10:00:00'))).arrayBuffer(), 'neu');
    expect(felder(r.bestand)).toEqual(felder(b));
    expect(r.bestand.staende.map((s) => [s.name, s.ordner])).toEqual(b.staende.map((s) => [s.name, s.ordner]));
    expect(r.bestand.staende.find((s) => s.id === r.bestand.einstellungen.sollStand)?.name).toBe('Programmierung Test');
    expect(r.bestand.saetze[0]!.programmStand).toBe(r.bestand.staende[0]!.id);
    expect(r.verlauf).toBe(2);
    expect(r.bestand.einstellungen.verlastungen).toEqual(b.einstellungen.verlastungen);
  });

  it('liest die Vorlage: verbundene Lfd.-Nr., „-“, Formel ohne Ergebnis, Blatt Programmierung', async () => {
    const X = await exceljs();
    const wb = new X.Workbook();
    const ws = wb.addWorksheet(BLATT_UEBERSICHT);
    ws.addRow(UEBERSICHT_KOPF.slice(0, 11));
    ws.addRow(['1.', 'TEST-1', 'HRT', 'Hersteller X100', 'SN1', 1001, '0000-001', 'Ja', '-', 'TZ-B', 'GKW1']);
    ws.addRow([null, '-', 'Akku', 'Akku Y', 'AK1', '-', '-', '-', '-', 'TZ-B', 'GKW1']);
    ws.addRow([null, '-', 'Ladeschale', 'Lader', '-', '-', { formula: 'G2' }, '-', new Date(Date.UTC(2027, 10, 1)), 'TZ-B', 'GKW1']);
    ws.mergeCells('A2:A4');
    ws.addRow([2, 'TEST-2', 'HRT', 'Hersteller X100', 'SN2', 1002, '0000-002', 'Ja', '-', 'TZ-N', 'MzGW']);
    const p = wb.addWorksheet('Programmierung HRT');
    p.getCell('A1').value = 'Favoriten_1';
    p.mergeCells('A1:B1');
    p.getCell('C1').value = 'Favoriten_2';
    p.mergeCells('C1:D1');
    p.addRow(['Rufgruppe', 'Modus', 'Rufgruppe', 'Modus']);
    p.addRow(['T_A', 'TMO', 'T_C', 'TMO']);
    p.addRow(['T_B', 'DMO', null, null]);
    const r = await excelLesen((await wb.xlsx.writeBuffer()) as ArrayBuffer, 'Vorlage');
    const [s1, s2] = r.bestand.saetze;
    expect(r.bestand.saetze).toHaveLength(2);
    expect(s1?.teile.map((t) => [t.typ, t.issi, t.sanr, t.pruefTermin])).toEqual([
      ['HRT', '1001', '0000-001', ''],
      ['Akku', '', '', ''],
      ['Ladeschale', '', '0000-001', '2027-11-01'],
    ]);
    expect([s1?.nr, s1?.name, s2?.nr, s2?.einheit]).toEqual([1, 'TEST-1', 2, 'TZ-N']);
    expect(r.bestand.staende[0]?.ordner).toEqual([
      { name: 'Favoriten_1', eintraege: [{ rufgruppe: 'T_A', modus: 'TMO' }, { rufgruppe: 'T_B', modus: 'DMO' }] },
      { name: 'Favoriten_2', eintraege: [{ rufgruppe: 'T_C', modus: 'TMO' }] },
    ]);
    expect(r.bestand.einstellungen.sollStand).toBe(r.bestand.staende[0]?.id);
    expect(r.bestand.einstellungen.einheiten).toEqual(['TZ-B', 'TZ-N']);
  });

  it('lehnt fremde Dateien ab', async () => {
    await expect(excelLesen(new TextEncoder().encode('kein excel').buffer as ArrayBuffer, 'x')).rejects.toThrow();
  });
});

describe('PDF', () => {
  it('enthält die Daten zum Wiedereinlesen', async () => {
    const b = beispiel();
    umsetzen(b.saetze[0]!, 'TZ-B', 'GKW1', '2026-12-01', 'A', '');
    const pdf = await pdfErzeugen(b, new Date('2026-12-14T10:00:00'));
    const json = await datenAuslesen(pdf, PDF_DATEN_FUNKGERAETE);
    expect(dateiLesen(json ?? '')[0]).toEqual(b);
  });
});
