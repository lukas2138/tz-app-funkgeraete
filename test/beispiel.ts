// Erfundene Beispieldaten für die Tests (keine echten Geräte-, ISSI- oder Rufgruppendaten).
import { neuerBestand, neuerSatz, neuerStand, neuesTeil } from '../src/bestand';
import type { Bestand } from '../src/typen';

export function beispiel(): Bestand {
  const b = neuerBestand('OV Test – HRT');
  const st = neuerStand('Programmierung Test');
  st.ordner = [
    { name: 'Favoriten_1', eintraege: [{ rufgruppe: 'T_TEST-1', modus: 'TMO' }, { rufgruppe: '999_X*TEST', modus: 'DMO' }] },
    { name: 'Favoriten_2', eintraege: [{ rufgruppe: 'F_TEST_2', modus: 'TMO' }] },
  ];
  const alt = neuerStand('Programmierung alt');
  b.staende = [st, alt];
  b.einstellungen.sollStand = st.id;
  const satz = (nr: number, name: string, einheit: string, verlastung: string, pruef: string) =>
    neuerSatz({
      nr,
      name,
      einheit,
      verlastung,
      teile: [
        neuesTeil({ typ: 'HRT', bezeichnung: 'Hersteller X100', sn: `SN-${nr}`, issi: String(1000 + nr), sanr: `0000-00${nr}`, hsg: 'Ja' }),
        neuesTeil({ typ: 'Akku', bezeichnung: 'Akku Y', sn: `AK-${nr}-1` }),
        neuesTeil({ typ: 'Akku', bezeichnung: 'Akku Y', sn: `AK-${nr}-2` }),
        neuesTeil({ typ: 'Ladeschale', bezeichnung: 'Lader Z', sanr: `0000-00${nr}`, pruefTermin: pruef }),
      ],
    });
  b.saetze = [
    satz(1, 'TEST-100', 'TZ-ZTR', 'MTW-ZTR', '2027-11-01'),
    satz(2, 'TEST-101', 'TZ-B', 'GKW1', '2026-12-01'),
    satz(3, 'TEST-102', 'TZ-B', 'GKW1', '2027-01-05'),
    satz(4, 'TEST-103', 'TZ-N', 'Werkstatt', ''),
  ];
  return b;
}
