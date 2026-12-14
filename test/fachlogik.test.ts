import { describe, expect, it } from 'vitest';
import { alleAuswerten, gruppieren, pruefStatus, termine, zaehlen } from '../src/auswertung';
import { programmieren, umsetzen, zusammenfuehren } from '../src/bestand';
import { dateiInhalt, dateiLesen, lesen, linkFuer, qrInhalte, TeileSammler } from '../src/codec';
import { beispiel } from './beispiel';

const H = '2026-12-14';

describe('Prüftermine', () => {
  it('Überfällig, Bald fällig (Vorwarnzeit), OK, ohne Termin', () => {
    expect(pruefStatus('2026-12-13', H, 30)?.status).toBe('Überfällig');
    expect(pruefStatus('2026-12-14', H, 30)?.status).toBe('Bald fällig');
    expect(pruefStatus('2027-01-13', H, 30)?.status).toBe('Bald fällig');
    expect(pruefStatus('2027-01-14', H, 30)?.status).toBe('OK');
    expect(pruefStatus('2026-12-15', H, 0)?.status).toBe('OK');
    expect(pruefStatus('', H, 30)).toBeNull();
  });
  it('Auswertung und Zählung', () => {
    const b = beispiel();
    const z = zaehlen(b, alleAuswerten(b, H), H);
    expect(z.typen).toEqual({ HRT: 4, Akku: 8, Ladeschale: 4 });
    expect([z.ueberfaellig, z.bald, z.keineAngabe]).toEqual([1, 1, 4]);
    expect(termine(b, H).map((t) => t.satz.name)).toEqual(['TEST-101', 'TEST-102', 'TEST-100']);
    const g = gruppieren(b, H, 'verlastung');
    expect(g.map((x) => [x.name, x.liste.length, x.bekannt])).toContainEqual(['Werkstatt', 1, false]);
  });
});

describe('Umsetzen und Programmieren', () => {
  it('vermerkt vorher/nachher und schreibt nur jüngere Daten fort', () => {
    const s = beispiel().saetze[1]!;
    expect(umsetzen(s, 'TZ-N', 'MzGW', '2026-12-10', 'A', '')).toBe(true);
    expect([s.einheit, s.verlastung]).toEqual(['TZ-N', 'MzGW']);
    expect(umsetzen(s, 'TZ-SB', 'GKW2', '2026-12-01', 'A', 'nachgetragen')).toBe(false);
    expect([s.einheit, s.verlastung]).toEqual(['TZ-N', 'MzGW']);
    expect(s.verlauf.map((v) => [v.einheitVorher, v.einheit])).toEqual([['TZ-B', 'TZ-N'], ['TZ-N', 'TZ-SB']]);
  });
  it('Status der Programmierung', () => {
    const b = beispiel();
    const [soll, alt] = b.staende;
    programmieren(b.saetze[0]!, soll!, '2026-11-01', 'B', '');
    programmieren(b.saetze[1]!, alt!, '2026-11-01', 'B', '');
    programmieren(b.saetze[1]!, soll!, '2026-10-01', 'B', '');
    const st = alleAuswerten(b, H).map((a) => a.progStatus);
    expect(st).toEqual(['Soll-Stand', 'Abweichend', 'Keine Angabe', 'Keine Angabe']);
    expect(b.saetze[1]!.verlauf).toHaveLength(2);
    b.einstellungen.sollStand = '';
    expect(alleAuswerten(b, H)[0]?.progStatus).toBe('Programmiert');
  });
});

describe('Zusammenführen', () => {
  it('jüngere Fassung je Gerät, Verlauf vereinigt, Löschung bleibt', () => {
    const a = beispiel();
    const b = structuredClone(a);
    umsetzen(a.saetze[0]!, 'TZ-B', 'GKW1', '2026-12-01', 'A', '', new Date('2026-12-01T10:00:00Z'));
    umsetzen(b.saetze[0]!, 'TZ-N', 'MzGW', '2026-12-02', 'B', '', new Date('2026-12-02T10:00:00Z'));
    b.saetze[3]!.geloescht = b.saetze[3]!.geaendert = '2030-01-01T00:00:00.000Z';
    const r = zusammenfuehren(a, b);
    expect(r.bestand.saetze[0]!.einheit).toBe('TZ-N');
    expect(r.bestand.saetze[0]!.verlauf).toHaveLength(2);
    expect(r.bestand.saetze[3]!.geloescht).toBeTruthy();
  });
});

describe('Weitergabe', () => {
  it('Link enthält alles inkl. Verlauf', () => {
    const b = beispiel();
    umsetzen(b.saetze[0]!, 'TZ-B', 'GKW1', '2026-12-01', 'A', 'x');
    const g = lesen(linkFuer(b));
    if (g.art !== 'bestand') throw new Error('erwartet: bestand');
    const f = (x: typeof b) => JSON.stringify([x.einstellungen, x.staende, x.saetze.map((s) => [s.nr, s.name, s.einheit, s.verlauf.length, s.teile.map((t) => [t.typ, t.sn, t.issi, t.sanr, t.hsg, t.pruefTermin])])]);
    expect(f(g.bestand)).toBe(f(b));
    expect(linkFuer(b).startsWith('https://funkgeraete.tz-lehrte.de/#b=')).toBe(true);
  });
  it('mehrteilige QR-Codes werden wieder zusammengesetzt', () => {
    const b = beispiel();
    for (let i = 0; i < 6; i++) b.saetze.push(...structuredClone(beispiel().saetze));
    const codes = qrInhalte(b);
    expect(codes.length).toBeGreaterThan(1);
    const s = new TeileSammler();
    let fertig;
    for (const c of codes.reverse()) {
      const g = lesen(c);
      if (g.art === 'teil') fertig = s.hinzu(g.teil).bestand ?? fertig;
    }
    expect(fertig?.saetze).toHaveLength(b.saetze.length);
  });
  it('App-Datei', () => {
    const b = beispiel();
    expect(dateiLesen(dateiInhalt([b]))[0]).toEqual(b);
    expect(() => dateiLesen('{"format":"tz-prueftermine"}')).toThrow();
  });
});

describe('Typen MRT und MRT-K (Issue #1)', () => {
  it('zählen als Funkgerät', async () => {
    const { anzahlGeraete } = await import('../src/auswertung');
    const b = beispiel();
    b.saetze[0]!.teile[0]!.typ = 'MRT';
    b.saetze[1]!.teile[0]!.typ = 'MRT-K';
    const a = alleAuswerten(b, H);
    expect(a.map((x) => x.progStatus)).toEqual(['Keine Angabe', 'Keine Angabe', 'Keine Angabe', 'Keine Angabe']);
    expect(anzahlGeraete(zaehlen(b, a, H))).toBe(4);
  });
  it('ältere Bestände bekommen die Typen in der Auswahl ergänzt', async () => {
    const { einstellungenNormalisieren } = await import('../src/typen');
    const { einstellungenVorgabe, TYP_LEGENDE } = await import('../src/vorgaben');
    const e = einstellungenNormalisieren({ typen: ['HRT', 'Akku', 'Ladeschale'] }, einstellungenVorgabe);
    expect(e.typen).toEqual(['HRT', 'MRT', 'MRT-K', 'Akku', 'Ladeschale']);
    expect(TYP_LEGENDE).toEqual({ HRT: 'Handheld Radio Terminal', MRT: 'Mobile Radio Terminal', 'MRT-K': 'Mobile Radio Terminal – Koffer' });
  });
});
