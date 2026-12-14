import './style.css';
import {
  PROG_STATUS,
  PRUEF_STATUS,
  aktive,
  aktiveStaende,
  alleAuswerten,
  anzahlGeraete,
  datumDe,
  geraet,
  gruppieren,
  heute,
  istGeraet,
  nachNr,
  nachStand,
  pruefStatus,
  satzAuswerten,
  satzKurz,
  termine,
  typenListe,
  zaehlen,
  zubehoerText,
  type Gruppe,
  type ProgStatus,
  type PruefStatus,
  type SatzAuswertung,
} from './auswertung';
import { gleich, naechsteNr, neuerBestand as leererBestand, neuerSatz, neuerStand, neuesTeil, programmieren, umsetzen, zusammenfuehren } from './bestand';
import { PDF_DATEN_FUNKGERAETE, TeileSammler, dateiInhalt, dateiLesen, linkFuer, lesen, qrInhalte, type Teilstueck } from './codec';
import { excelErzeugen, excelLesen } from './excel';
import { empfangen, scannerAdresse, scannerKennungAusAdresse, verbinden, type Empfaenger, type Sender } from './fernscanner';
import * as ordner from './ordner';
import { dateiName, pdfErzeugen, vermerkText } from './pdf';
import { datenAuslesen } from './pdfdaten';
import { herunterladen, qrPdf, qrPngSpeichern, qrSvg } from './qr';
import { KameraLeser, codeAusDatei, kameraVerfuegbar } from './qrleser';
import * as speicher from './speicher';
import './thema';
import type { Bestand, Programmierstand, Satz, Teil } from './typen';
import { GERAETE_TYPEN, LEGENDE_TEXT, MODI, TYP_GERAET, TYP_LEGENDE } from './vorgaben';

// ---------- Hilfen ----------

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} fehlt`);
  return el as T;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z] ?? z);

let toastZeit = 0;
function melden(text: string, dauer = 3500): void {
  const m = $('toast');
  m.textContent = text;
  m.classList.add('sichtbar');
  clearTimeout(toastZeit);
  toastZeit = window.setTimeout(() => m.classList.remove('sichtbar'), dauer);
}

function fehler(e: unknown): void {
  melden(e instanceof Error ? e.message : String(e), 6000);
}

/** Führt eine Aktion aus, sperrt dabei den Knopf und meldet Fehler. */
async function mitKnopf(knopf: HTMLButtonElement, f: () => Promise<void>): Promise<void> {
  if (knopf.disabled) return;
  knopf.disabled = true;
  try {
    await f();
  } catch (e) {
    fehler(e);
  } finally {
    knopf.disabled = false;
  }
}

/** Zweistufiges Bestätigen ohne Browser-Dialog: erster Klick fragt nach, zweiter führt aus. */
function bestaetigen(knopf: HTMLButtonElement, frage: string): boolean {
  if (knopf.dataset.frage === '1') {
    delete knopf.dataset.frage;
    knopf.textContent = knopf.dataset.text ?? knopf.textContent;
    return true;
  }
  knopf.dataset.text = knopf.textContent ?? '';
  knopf.dataset.frage = '1';
  knopf.textContent = frage;
  setTimeout(() => {
    if (knopf.dataset.frage === '1') {
      delete knopf.dataset.frage;
      knopf.textContent = knopf.dataset.text ?? '';
    }
  }, 4000);
  return false;
}

function optionen(sel: HTMLSelectElement, werte: [string, string][], wert: string): void {
  sel.innerHTML = werte.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  sel.value = werte.some(([v]) => v === wert) ? wert : (werte[0]?.[0] ?? '');
}

/** Auswahlliste mit den Werten der Einstellungen; ein abweichender aktueller Wert bleibt wählbar. */
function auswahl(werte: string[], aktuell: string, leer = '–'): [string, string][] {
  const l: [string, string][] = [['', leer], ...werte.map((w): [string, string] => [w, w])];
  if (aktuell && !werte.includes(aktuell)) l.push([aktuell, `${aktuell} (nicht in der Liste)`]);
  return l;
}

const PRUEF_KLASSE: Record<PruefStatus, string> = { OK: 'st-ok', 'Bald fällig': 'st-bald', Überfällig: 'st-ueber' };
const PROG_KLASSE: Record<ProgStatus, string> = { 'Soll-Stand': 'st-ok', Programmiert: 'st-ok', Abweichend: 'st-bald', 'Keine Angabe': 'st-fehlt' };
const chip = (text: string, klasse: string): string => (text ? `<span class="st ${klasse}">${esc(text)}</span>` : '');
const pruefChip = (s: PruefStatus | ''): string => (s ? chip(s, PRUEF_KLASSE[s]) : '');
const progChip = (s: ProgStatus | ''): string => (s ? chip(s, PROG_KLASSE[s]) : '');

// Legende der Typen (Issue #1) an allen Stellen mit data-legende
document.querySelectorAll<HTMLElement>('[data-legende]').forEach((el) => {
  el.innerHTML = '<strong>Legende Typ:</strong> ' + Object.entries(TYP_LEGENDE).map(([t, l]) => `<strong>${esc(t)}</strong> = ${esc(l)}`).join(' · ');
});

// ---------- Zustand ----------

const AKTIV_SCHLUESSEL = 'tz-funkgeraete-aktiv';
const REITER_SCHLUESSEL = 'tz-funkgeraete-reiter';
const NAME_SCHLUESSEL = 'tz-funkgeraete-bearbeiter';

let aktiv: Bestand = leererBestand();
type Reiter = 'uebersicht' | 'geraete' | 'programmierung' | 'einstellungen';
let reiter: Reiter = 'uebersicht';
const filter = { einheit: '', verlastung: '', pruef: '', prog: '', sortierung: 'nr', suche: '' };
const gewaehlt = new Set<string>();
let stand = heute();

function bezeichnung(b: Bestand): string {
  return b.name.trim() || 'Bestand ohne Bezeichnung';
}

const bearbeiter = (): string => {
  try {
    return localStorage.getItem(NAME_SCHLUESSEL) ?? '';
  } catch {
    return '';
  }
};
const bearbeiterMerken = (n: string): void => {
  try {
    localStorage.setItem(NAME_SCHLUESSEL, n.trim());
  } catch {
    /* egal */
  }
};

function speichern(): void {
  try {
    speicher.speichere(aktiv);
  } catch (e) {
    fehler(e);
  }
  listeRendern();
  ordnerPlanen();
  teilenVorbereiten();
}

// ---------- Liste der Bestände ----------

function listeRendern(): void {
  const ul = $('bestaende');
  ul.innerHTML = '';
  const liste = speicher.alle().sort((a, b) => bezeichnung(a).localeCompare(bezeichnung(b), 'de'));
  for (const b of liste) {
    const z = zaehlen(b, alleAuswerten(b, stand), stand);
    const geraete = anzahlGeraete(z);
    const li = document.createElement('li');
    li.innerHTML = `<button class="eintrag-liste${b.id === aktiv.id ? ' aktiv' : ''}">
      <span class="liste-symbol">${geraete}</span>
      <span class="liste-text"><strong>${esc(bezeichnung(b))}</strong>
      <small class="${z.ueberfaellig ? 'rot' : ''}">${geraete} Funkgeräte${z.ueberfaellig ? ` · ${z.ueberfaellig} Prüftermin überfällig` : ''}${z.bald ? ` · ${z.bald} bald fällig` : ''}</small></span></button>`;
    li.querySelector('button')?.addEventListener('click', () => {
      laden(b.id);
      document.body.classList.remove('liste-offen');
    });
    ul.appendChild(li);
  }
}

function laden(id: string): void {
  const b = speicher.hole(id);
  if (!b) return;
  aktiv = b;
  gewaehlt.clear();
  filter.einheit = filter.verlastung = filter.pruef = filter.prog = filter.suche = '';
  $<HTMLInputElement>('flt-suche').value = '';
  try {
    localStorage.setItem(AKTIV_SCHLUESSEL, id);
  } catch {
    /* egal */
  }
  $<HTMLInputElement>('f-name').value = b.name;
  listeRendern();
  render();
  teilenVorbereiten();
}

// ---------- Darstellung ----------

function render(): void {
  stand = heute();
  $('f-stand').textContent = datumDe(stand);
  $('reiter-zahl').textContent = `(${aktive(aktiv).length})`;
  document.querySelectorAll<HTMLButtonElement>('.reiter-knopf').forEach((k) => k.classList.toggle('aktiv', k.dataset.reiter === reiter));
  for (const r of ['uebersicht', 'geraete', 'programmierung', 'einstellungen'] as Reiter[]) $('ansicht-' + r).hidden = reiter !== r;
  if (reiter === 'uebersicht') uebersichtRendern();
  if (reiter === 'geraete') geraeteRendern();
  if (reiter === 'programmierung') programmierungRendern();
  if (reiter === 'einstellungen') einstellungenRendern();
}

function reiterWechseln(r: Reiter): void {
  reiter = r;
  try {
    localStorage.setItem(REITER_SCHLUESSEL, r);
  } catch {
    /* egal */
  }
  render();
  window.scrollTo({ top: 0 });
}

/** Geräteliste gefiltert öffnen (aus der Übersicht) */
function geraeteZeigen(f: Partial<typeof filter>): void {
  filter.einheit = f.einheit ?? '';
  filter.verlastung = f.verlastung ?? '';
  filter.pruef = f.pruef ?? '';
  filter.prog = f.prog ?? '';
  filter.suche = '';
  $<HTMLInputElement>('flt-suche').value = '';
  gewaehlt.clear();
  reiterWechseln('geraete');
}

// ---------- Übersicht ----------

function gruppenTabelle(ziel: HTMLElement, titel: string, feld: 'einheit' | 'verlastung', gruppen: Gruppe[]): void {
  const typen = typenListe(aktiv);
  const zahl = (n: number, klasse: string): string => `<td class="${n ? klasse : ''}">${n}</td>`;
  const zeile = (g: Gruppe): string =>
    `<tr><td><button class="link-knopf" data-${feld}="${esc(g.name)}">${esc(g.name || '(ohne)')}</button>${g.bekannt ? '' : ' <span class="st st-ueber" title="nicht in der Liste der Einstellungen">!</span>'}</td>` +
    typen.map((t) => `<td>${g.z.typen[t] ?? 0}</td>`).join('') +
    zahl(g.z.ueberfaellig, 'zahl-warn') +
    zahl(g.z.bald, 'zahl-bald') +
    zahl(g.z.abweichend + g.z.keineAngabe, 'zahl-fehlt') +
    '</tr>';
  ziel.innerHTML =
    `<thead><tr><th>${esc(titel)}</th>${typen.map((t) => `<th>${esc(t)}</th>`).join('')}<th>Prüftermin überfällig</th><th>Prüftermin bald fällig</th><th>Nicht auf Soll-Stand</th></tr></thead><tbody>` +
    (gruppen.length ? gruppen.map(zeile).join('') : `<tr><td colspan="${typen.length + 4}" class="hinweis">Keine Geräte.</td></tr>`) +
    '</tbody>';
}

function uebersichtRendern(): void {
  const alle = alleAuswerten(aktiv, stand);
  const z = zaehlen(aktiv, alle, stand);
  const k = $('kacheln');
  const soll = aktiveStaende(aktiv).find((s) => s.id === aktiv.einstellungen.sollStand);
  if (!alle.length) {
    k.innerHTML = `<p class="hinweis" style="grid-column:1/-1">Noch keine Geräte. Unter „Geräte“ mit <strong>„+ Gerät“</strong> anlegen oder links mit <strong>„⤒ Excel einlesen“</strong> die bisherige Excel-Vorlage übernehmen.</p>`;
  } else {
    const kacheln: [string, number, string, string][] = [
      ['Funkgeräte (HRT, MRT, MRT-K)', anzahlGeraete(z), '', ''],
      ['Prüftermin überfällig', z.ueberfaellig, 'st-ueber', 'pruef:Überfällig'],
      ['Prüftermin bald fällig', z.bald, 'st-bald', 'pruef:Bald fällig'],
      [soll ? 'Programmierung abweichend' : 'Programmierung: kein Soll-Stand', z.abweichend, 'st-bald', 'prog:Abweichend'],
      ['Programmierung ohne Angabe', z.keineAngabe, 'st-fehlt', 'prog:Keine Angabe'],
    ];
    k.innerHTML = kacheln
      .map(([t, n, kl, f]) => `<button class="kachel ${kl}${n ? '' : ' leer'}" data-filter="${esc(f)}"><strong>${n}</strong><span>${esc(t)}</span></button>`)
      .join('');
  }
  const typen = typenListe(aktiv);
  $('kacheln-hinweis').textContent =
    (alle.length ? `${alle.length} Sätze (Lfd.-Nr.) mit ${typen.map((t) => `${z.typen[t] ?? 0}× ${t}`).join(', ')}. ` : '') +
    `Legende Typ: ${LEGENDE_TEXT}. ` +
    `Prüftermin: Überfällig = Termin vor heute · Bald fällig = innerhalb von ${aktiv.einstellungen.vorwarnTage} Tagen (siehe „Einstellungen“). ` +
    `Programmierung: Soll-Stand ${soll ? `„${soll.name}“` : 'nicht festgelegt (siehe „Programmierung“)'}. Kachel, Einheit oder Verlastung antippen öffnet die passend gefilterte Geräteliste.`;
  const ohne = alle.filter((a) => !aktiv.einstellungen.einheiten.includes(a.satz.einheit)).length;
  const warn = $('ohne-einheit');
  warn.hidden = !ohne;
  warn.textContent = `⚠ ${ohne} Gerät(e) ohne gültige Zuordnung Einheit – bitte unter „Geräte“ ergänzen.`;

  gruppenTabelle($('tab-einheit'), 'Einheit', 'einheit', gruppieren(aktiv, stand, 'einheit'));
  gruppenTabelle($('tab-verlastung'), 'Verlastung', 'verlastung', gruppieren(aktiv, stand, 'verlastung'));

  // Verteilung: je Einheit und Verlastung die Namen
  const zeilen: string[] = [];
  for (const g of gruppieren(aktiv, stand, 'einheit')) {
    const orte = [...new Set(g.liste.map((a) => a.satz.verlastung))].sort(
      (a, b) => (aktiv.einstellungen.verlastungen.indexOf(a) + 1 || 999) - (aktiv.einstellungen.verlastungen.indexOf(b) + 1 || 999) || a.localeCompare(b)
    );
    orte.forEach((o, i) => {
      const namen = g.liste
        .filter((a) => a.satz.verlastung === o)
        .map((a) => `<button class="link-knopf" data-id="${a.satz.id}">${esc(a.satz.name || satzKurz(a.satz))}</button>`)
        .join('');
      zeilen.push(`<tr${i === 0 && zeilen.length ? ' class="gruppe-trenner"' : ''}><td>${i === 0 ? `<strong>${esc(g.name || '(ohne)')}</strong>` : ''}</td><td>${esc(o || '(ohne)')}</td><td class="rechts">${g.liste.filter((a) => a.satz.verlastung === o).length}</td><td><div class="namen">${namen}</div></td></tr>`);
    });
  }
  $('tab-verteilung').innerHTML =
    '<thead><tr><th>Zuordnung Einheit</th><th>Aktuelle Verlastung</th><th class="rechts">Anzahl</th><th>Geräte (Name)</th></tr></thead><tbody>' +
    (zeilen.join('') || '<tr><td colspan="4" class="hinweis">Keine Geräte.</td></tr>') +
    '</tbody>';

  const faellig = termine(aktiv, stand).filter((t) => t.status !== 'OK');
  $('faellig-hinweis').textContent = `Überfällige und innerhalb von ${aktiv.einstellungen.vorwarnTage} Tagen fällige Prüftermine, früheste zuerst. Zeile antippen öffnet das Gerät.`;
  $('tab-faellig').innerHTML =
    '<thead><tr><th class="rechts">Lfd.-Nr.</th><th>Name</th><th>Typ</th><th>Bezeichnung</th><th>SN / THWin SaNr.</th><th>Einheit</th><th>Verlastung</th><th>Prüftermin</th><th class="rechts">Tage</th><th>Status</th></tr></thead><tbody>' +
    (faellig.length
      ? faellig
          .map(
            (t) => `<tr class="klickbar" data-id="${t.satz.id}"><td class="rechts">${t.satz.nr || ''}</td><td class="mono">${esc(t.satz.name)}</td><td>${esc(t.teil.typ)}</td><td>${esc(t.teil.bezeichnung)}</td>
            <td class="mono">${esc(t.teil.sn || t.teil.sanr)}</td><td>${esc(t.satz.einheit)}</td><td>${esc(t.satz.verlastung)}</td><td class="mono">${datumDe(t.datum)}</td><td class="rechts">${t.tage}</td><td>${pruefChip(t.status)}</td></tr>`
          )
          .join('')
      : '<tr><td colspan="10" class="hinweis">Keine fälligen Prüftermine.</td></tr>') +
    '</tbody>';
}

$('kacheln').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('.kachel');
  if (!k) return;
  const [art, wert] = (k.dataset.filter ?? '').split(':');
  geraeteZeigen(art === 'pruef' ? { pruef: wert ?? '' } : art === 'prog' ? { prog: wert ?? '' } : {});
});
$('tab-einheit').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('[data-einheit]');
  if (k) geraeteZeigen({ einheit: k.dataset.einheit || '∅' });
});
$('tab-verlastung').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('[data-verlastung]');
  if (k) geraeteZeigen({ verlastung: k.dataset.verlastung || '∅' });
});
for (const id of ['tab-verteilung', 'tab-faellig', 'tab-abweichend']) {
  $(id).addEventListener('click', (ev) => {
    const z = (ev.target as HTMLElement).closest<HTMLElement>('[data-id]');
    const s = aktiv.saetze.find((x) => x.id === z?.dataset.id);
    if (s) satzOeffnen(s, false);
  });
}

// ---------- Geräte ----------

function gefiltert(): SatzAuswertung[] {
  let liste = alleAuswerten(aktiv, stand);
  const { einheiten, verlastungen } = aktiv.einstellungen;
  if (filter.einheit === '∅') liste = liste.filter((a) => !einheiten.includes(a.satz.einheit));
  else if (filter.einheit) liste = liste.filter((a) => a.satz.einheit === filter.einheit);
  if (filter.verlastung === '∅') liste = liste.filter((a) => !verlastungen.includes(a.satz.verlastung));
  else if (filter.verlastung) liste = liste.filter((a) => a.satz.verlastung === filter.verlastung);
  // Prüftermin-Filter: gilt, wenn irgendein Teil des Satzes diesen Status hat
  if (filter.pruef === 'ohne') liste = liste.filter((a) => !a.naechster);
  else if (filter.pruef) liste = liste.filter((a) => a.satz.teile.some((t) => pruefStatus(t.pruefTermin, stand, aktiv.einstellungen.vorwarnTage)?.status === filter.pruef));
  if (filter.prog) liste = liste.filter((a) => a.progStatus === filter.prog);
  const s = filter.suche.trim().toLowerCase();
  if (s) {
    liste = liste.filter((a) =>
      [a.satz.name, String(a.satz.nr), a.satz.einheit, a.satz.verlastung, a.satz.bemerkung, a.standName, ...a.satz.teile.flatMap((t) => [t.typ, t.bezeichnung, t.sn, t.issi, t.sanr])].some((t) =>
        t.toLowerCase().includes(s)
      )
    );
  }
  const n = (a: SatzAuswertung, b: SatzAuswertung): number => nachNr(a.satz, b.satz);
  if (filter.sortierung === 'name') return liste.sort((a, b) => a.satz.name.localeCompare(b.satz.name, 'de', { numeric: true }) || n(a, b));
  if (filter.sortierung === 'einheit') {
    const i = (e: string): number => einheiten.indexOf(e) + 1 || 999;
    return liste.sort((a, b) => i(a.satz.einheit) - i(b.satz.einheit) || a.satz.verlastung.localeCompare(b.satz.verlastung) || n(a, b));
  }
  if (filter.sortierung === 'pruef') return liste.sort((a, b) => (a.naechster || '9999').localeCompare(b.naechster || '9999') || n(a, b));
  return liste.sort(n);
}

function geraeteRendern(): void {
  const { einheiten, verlastungen } = aktiv.einstellungen;
  const alle = alleAuswerten(aktiv, stand);
  const ohneE = alle.some((a) => !einheiten.includes(a.satz.einheit));
  const ohneV = alle.some((a) => !verlastungen.includes(a.satz.verlastung));
  optionen($<HTMLSelectElement>('flt-einheit'), [['', 'alle'], ...einheiten.map((e): [string, string] => [e, e]), ...(ohneE ? [['∅', 'ohne gültige Einheit'] as [string, string]] : [])], filter.einheit);
  optionen($<HTMLSelectElement>('flt-verlastung'), [['', 'alle'], ...verlastungen.map((e): [string, string] => [e, e]), ...(ohneV ? [['∅', 'ohne gültige Verlastung'] as [string, string]] : [])], filter.verlastung);
  optionen($<HTMLSelectElement>('flt-pruef'), [['', 'alle'], ...PRUEF_STATUS.map((s): [string, string] => [s, s]), ['ohne', 'ohne Prüftermin']], filter.pruef);
  optionen($<HTMLSelectElement>('flt-prog'), [['', 'alle'], ...PROG_STATUS.map((s): [string, string] => [s, s])], filter.prog);
  $<HTMLSelectElement>('flt-sortierung').value = filter.sortierung;

  const liste = gefiltert();
  const sichtbar = new Set(liste.map((a) => a.satz.id));
  for (const id of [...gewaehlt]) if (!sichtbar.has(id)) gewaehlt.delete(id);
  const gesamt = alle.length;
  const z = zaehlen(aktiv, liste, stand);
  $('geraete-info').textContent =
    (liste.length === gesamt ? `${gesamt} Geräte` : `${liste.length} von ${gesamt} Geräten angezeigt`) +
    ` · ${z.ueberfaellig} Prüftermin(e) überfällig · ${z.bald} bald fällig · Zeile antippen öffnet das Gerät, Kästchen wählen für „Umsetzen“ oder „Programmierung eintragen“.`;
  $('saetze').innerHTML = liste.length
    ? liste
        .map((a) => {
          const s = a.satz;
          const g = geraet(s);
          const w = gewaehlt.has(s.id);
          return `<tr class="klickbar${w ? ' gewaehlt' : ''}" data-id="${s.id}">
        <td class="sp-wahl"><input type="checkbox" data-wahl${w ? ' checked' : ''} aria-label="auswählen"></td>
        <td class="rechts">${s.nr || ''}</td>
        <td class="mono">${esc(s.name) || '<span class="klein-grau">–</span>'}${s.bemerkung ? `<span class="klein-grau">${esc(s.bemerkung)}</span>` : ''}</td>
        <td>${g ? `<strong title="${esc(TYP_LEGENDE[g.typ] ?? '')}">${esc(g.typ)}</strong> ` : ''}${esc(g?.bezeichnung ?? '') || `<span class="klein-grau">${g ? '' : 'ohne Funkgerät'}</span>`}<span class="klein-grau mono">${esc(g?.sn ?? '')}</span></td>
        <td class="nur-breit-zelle mono">${esc(g?.issi ?? '')}</td>
        <td>${esc(s.einheit)}${einheiten.includes(s.einheit) ? '' : ' <span class="st st-ueber" title="nicht in der Liste der Einheiten">!</span>'}</td>
        <td>${esc(s.verlastung)}</td>
        <td class="nur-breit-zelle">${esc(zubehoerText(s))}</td>
        <td>${a.standName ? `${esc(a.standName)}<span class="klein-grau">${datumDe(s.programmDatum)}</span>` : ''}${a.progStatus && a.progStatus !== 'Soll-Stand' && a.progStatus !== 'Programmiert' ? progChip(a.progStatus) : ''}</td>
        <td>${a.naechster ? `<span class="mono">${datumDe(a.naechster)}</span> ${pruefChip(a.pruefStatus)}` : '<span class="klein-grau">–</span>'}</td></tr>`;
        })
        .join('')
    : `<tr><td colspan="10" class="hinweis">${gesamt ? 'Kein Gerät passt zum Filter.' : 'Noch keine Geräte – „+ Gerät“ tippen oder links „⤒ Excel einlesen“.'}</td></tr>`;
  const alleBox = $<HTMLInputElement>('alle-waehlen');
  alleBox.checked = liste.length > 0 && liste.every((a) => gewaehlt.has(a.satz.id));
  alleBox.indeterminate = !alleBox.checked && liste.some((a) => gewaehlt.has(a.satz.id));
  const n = gewaehlt.size;
  const bU = $<HTMLButtonElement>('btn-umsetzen');
  const bP = $<HTMLButtonElement>('btn-programmieren');
  bU.disabled = bP.disabled = !n;
  bU.textContent = n ? `⇄ Umsetzen (${n})` : '⇄ Umsetzen';
  bP.textContent = n ? `⚙ Programmierung eintragen (${n})` : '⚙ Programmierung eintragen';
}

(['einheit', 'verlastung', 'pruef', 'prog', 'sortierung'] as const).forEach((f) =>
  $<HTMLSelectElement>('flt-' + f).addEventListener('change', (ev) => {
    filter[f] = (ev.target as HTMLSelectElement).value;
    geraeteRendern();
  })
);
$<HTMLInputElement>('flt-suche').addEventListener('input', (ev) => {
  filter.suche = (ev.target as HTMLInputElement).value;
  geraeteRendern();
});
$('saetze').addEventListener('click', (ev) => {
  const ziel = ev.target as HTMLElement;
  const id = ziel.closest<HTMLElement>('tr[data-id]')?.dataset.id;
  if (!id) return;
  if (ziel.matches('[data-wahl]') || ziel.closest('.sp-wahl')) {
    if (gewaehlt.has(id)) gewaehlt.delete(id);
    else gewaehlt.add(id);
    geraeteRendern();
    return;
  }
  const s = aktiv.saetze.find((x) => x.id === id);
  if (s) satzOeffnen(s, false);
});
$<HTMLInputElement>('alle-waehlen').addEventListener('change', (ev) => {
  const an = (ev.target as HTMLInputElement).checked;
  for (const a of gefiltert()) {
    if (an) gewaehlt.add(a.satz.id);
    else gewaehlt.delete(a.satz.id);
  }
  geraeteRendern();
});

// ---------- Gerät (Satz) bearbeiten ----------

const dlgSatz = $<HTMLDialogElement>('dlg-satz');
const sf = {
  nr: $<HTMLInputElement>('s-nr'),
  name: $<HTMLInputElement>('s-name'),
  einheit: $<HTMLSelectElement>('s-einheit'),
  verlastung: $<HTMLSelectElement>('s-verlastung'),
  bemerkung: $<HTMLInputElement>('s-bemerkung'),
};
let bearbeitet: Satz | null = null;
let istNeu = false;
/** Teile im Formular (werden beim Speichern übernommen) */
let formTeile: Teil[] = [];

function teileRendern(): void {
  const typen = [...aktiv.einstellungen.typen];
  $('s-teile').innerHTML = formTeile
    .map((t, i) => {
      const typOpt = auswahl(typen, t.typ, '–')
        .map(([v, x]) => `<option value="${esc(v)}"${v === t.typ ? ' selected' : ''}${TYP_LEGENDE[v] ? ` title="${esc(TYP_LEGENDE[v] ?? '')}"` : ''}>${esc(x)}</option>`)
        .join('');
      const hsg = [['', '–'], ['Ja', 'Ja'], ['Nein', 'Nein']].map(([v, x]) => `<option value="${v}"${v === t.hsg ? ' selected' : ''}>${x}</option>`).join('');
      return `<tr data-i="${i}"${istGeraet(t) ? ' class="ist-geraet"' : ''}>
        <td><select data-feld="typ" aria-label="Typ">${typOpt}</select></td>
        <td><input data-feld="bezeichnung" value="${esc(t.bezeichnung)}" list="bezeichnungen" aria-label="Bezeichnung"></td>
        <td><input data-feld="sn" value="${esc(t.sn)}" aria-label="SN"></td>
        <td><input data-feld="issi" value="${esc(t.issi)}" inputmode="numeric" aria-label="ISSI"></td>
        <td><input data-feld="sanr" value="${esc(t.sanr)}" aria-label="THWin SaNr."></td>
        <td><select data-feld="hsg" aria-label="Handsprechgarnitur">${hsg}</select></td>
        <td><input data-feld="pruefTermin" type="date" value="${esc(t.pruefTermin)}" aria-label="nächster Prüftermin"></td>
        <td><button class="knopf-flach" data-hoch title="nach oben"${i ? '' : ' disabled'}>▲</button><button class="knopf-flach gefahr" data-weg title="Teil entfernen">✕</button></td></tr>`;
    })
    .join('');
  if (!formTeile.length) $('s-teile').innerHTML = '<tr><td colspan="8" class="hinweis">Keine Teile – „+ Teil“ tippen.</td></tr>';
}

$('s-teile').addEventListener('input', (ev) => {
  const el = ev.target as HTMLInputElement | HTMLSelectElement;
  const i = Number(el.closest<HTMLElement>('tr')?.dataset.i);
  const t = formTeile[i];
  const feld = el.dataset.feld as keyof Teil | undefined;
  if (!t || !feld || feld === 'id') return;
  t[feld] = el.value;
  if (feld === 'typ') el.closest('tr')?.classList.toggle('ist-geraet', GERAETE_TYPEN.includes(el.value));
  formularAktualisieren();
});
$('s-teile').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
  const i = Number(b?.closest<HTMLElement>('tr')?.dataset.i);
  if (!b || Number.isNaN(i)) return;
  if (b.hasAttribute('data-hoch') && i > 0) [formTeile[i - 1], formTeile[i]] = [formTeile[i] as Teil, formTeile[i - 1] as Teil];
  else if (b.hasAttribute('data-weg')) formTeile.splice(i, 1);
  else return;
  teileRendern();
  formularAktualisieren();
});
$('s-teil-neu').addEventListener('click', () => {
  const vorher = formTeile[formTeile.length - 1];
  formTeile.push(neuesTeil({ typ: vorher && !istGeraet(vorher) ? vorher.typ : formTeile.some(istGeraet) ? '' : TYP_GERAET }));
  teileRendern();
  const zeilen = $('s-teile').querySelectorAll<HTMLSelectElement>('select[data-feld="typ"]');
  zeilen[zeilen.length - 1]?.focus();
});

/** Werte aus dem Formular als (ungespeicherter) Satz */
function formularSatz(): Satz {
  const s = structuredClone(bearbeitet ?? neuerSatz());
  s.nr = Math.max(0, Math.round(Number(sf.nr.value) || 0));
  s.name = sf.name.value.trim();
  s.einheit = sf.einheit.value;
  s.verlastung = sf.verlastung.value;
  s.bemerkung = sf.bemerkung.value.trim();
  s.teile = formTeile.map((t) => ({ ...t, typ: t.typ.trim(), bezeichnung: t.bezeichnung.trim(), sn: t.sn.trim(), issi: t.issi.trim(), sanr: t.sanr.trim() }));
  return s;
}

function formularAktualisieren(): void {
  const s = formularSatz();
  const a = satzAuswerten(aktiv, s, stand);
  const umgesetzt = !istNeu && bearbeitet && (bearbeitet.einheit !== s.einheit || bearbeitet.verlastung !== s.verlastung);
  $('s-umsetz-hinweis').textContent = umgesetzt
    ? `Zuordnung geändert: wird beim Speichern als Umsetzung am ${datumDe(heute())}${bearbeiter() ? ` durch ${bearbeiter()}` : ''} im Verlauf vermerkt. Für ein anderes Datum oder eine Bemerkung „⇄ Umsetzen“ verwenden.`
    : istNeu
      ? ''
      : 'Eine geänderte Zuordnung Einheit oder Verlastung wird beim Speichern als Umsetzung im Verlauf vermerkt.';
  const st = aktiv.staende.find((x) => x.id === s.programmStand);
  const termin = a.naechster
    ? `<div><small>Nächster Prüftermin${a.tage === null ? '' : a.tage < 0 ? ` · seit ${-a.tage} Tagen überschritten` : a.tage === 0 ? ' · heute' : ` · in ${a.tage} Tagen`}</small><strong class="mono">${datumDe(a.naechster)}</strong>${pruefChip(a.pruefStatus)}</div>`
    : '<div><small>Nächster Prüftermin</small><strong>–</strong></div>';
  const prog = geraet(s)
    ? `<div class="gesamt"><small>Programmierung${s.programmVon ? ` · von ${esc(s.programmVon)}` : ''}</small><strong>${st ? esc(st.name || '(ohne Namen)') : '–'}</strong><small class="mono">${datumDe(s.programmDatum)}</small>${progChip(a.progStatus)}</div>`
    : '<div><small>Programmierung</small><strong>–</strong><small>Kein Funkgerät (Typ HRT, MRT oder MRT-K) im Satz</small></div>';
  $('s-berechnet').innerHTML = prog + termin;
}

[sf.nr, sf.name, sf.einheit, sf.verlastung, sf.bemerkung].forEach((el) => {
  el.addEventListener('input', formularAktualisieren);
  el.addEventListener('change', formularAktualisieren);
});

function verlaufHtml(s: Satz): string {
  return [...s.verlauf]
    .reverse()
    .map(
      (v) =>
        `<li><strong>${datumDe(v.datum)}</strong> ${esc(vermerkText(v))}${v.von ? ` – ${esc(v.von)}` : ''}${v.bemerkung ? ` · ${esc(v.bemerkung)}` : ''}<span class="klein-grau">erfasst ${v.erfasst ? new Date(v.erfasst).toLocaleString('de-DE') : '–'}</span></li>`
    )
    .join('');
}

function satzOeffnen(s: Satz, neu: boolean): void {
  bearbeitet = structuredClone(s);
  istNeu = neu;
  formTeile = structuredClone(s.teile);
  const { einheiten, verlastungen } = aktiv.einstellungen;
  optionen(sf.einheit, auswahl(einheiten, s.einheit), s.einheit);
  optionen(sf.verlastung, auswahl(verlastungen, s.verlastung), s.verlastung);
  sf.nr.value = s.nr ? String(s.nr) : '';
  sf.name.value = s.name;
  sf.bemerkung.value = s.bemerkung;
  $('bezeichnungen').innerHTML = [...new Set(aktive(aktiv).flatMap((x) => x.teile.map((t) => t.bezeichnung)).filter(Boolean))]
    .sort()
    .map((t) => `<option value="${esc(t)}">`)
    .join('');
  $('satz-titel').textContent = neu ? 'Neues Gerät' : `Gerät ${satzKurz(s)}`;
  $('satz-loeschen').hidden = neu;
  $('satz-umsetzen').hidden = neu;
  $('satz-programmieren').hidden = neu;
  const box = $<HTMLDetailsElement>('s-verlauf-box');
  box.hidden = !s.verlauf.length;
  $('s-verlauf-zahl').textContent = `(${s.verlauf.length})`;
  $('s-verlauf').innerHTML = verlaufHtml(s);
  teileRendern();
  formularAktualisieren();
  dlgSatz.showModal();
  if (neu) sf.name.focus();
}

/** Übernimmt das Formular in den Bestand. Liefert den gespeicherten Satz oder null. */
function satzSpeichern(): Satz | null {
  const s = formularSatz();
  if (!s.name && !s.teile.some((t) => t.sn || t.issi || t.sanr || t.bezeichnung)) {
    fehler(new Error('Bitte mindestens einen Namen oder bei einem Teil Bezeichnung, SN, ISSI oder THWin SaNr. eintragen.'));
    sf.name.focus();
    return null;
  }
  if (!s.nr) s.nr = naechsteNr(aktiv);
  const doppelt = aktive(aktiv).find((x) => x.id !== s.id && x.nr === s.nr);
  const alt = aktiv.saetze.find((x) => x.id === s.id);
  let geaendert = false;
  // Geänderte Zuordnung als Umsetzung vermerken (Datum heute)
  if (alt && (alt.einheit !== s.einheit || alt.verlastung !== s.verlastung)) {
    const ziel = { einheit: s.einheit, verlastung: s.verlastung };
    s.einheit = alt.einheit;
    s.verlastung = alt.verlastung;
    umsetzen(s, ziel.einheit, ziel.verlastung, heute(), bearbeiter(), 'im Gerät geändert');
    s.einheit = ziel.einheit;
    s.verlastung = ziel.verlastung;
  }
  if (!alt || JSON.stringify({ ...alt, geaendert: '' }) !== JSON.stringify({ ...s, geaendert: '' })) {
    s.geaendert = new Date().toISOString();
    if (alt) Object.assign(alt, s);
    else aktiv.saetze.push(s);
    geaendert = true;
  }
  if (geaendert) {
    speichern();
    render();
  }
  if (doppelt) melden(`Hinweis: Die Lfd.-Nr. ${s.nr} ist auch bei „${doppelt.name || 'einem anderen Gerät'}“ vergeben.`, 6000);
  return alt ?? s;
}

$('satz-ok').addEventListener('click', () => {
  const s = satzSpeichern();
  if (!s) return;
  dlgSatz.close();
  if (!document.getElementById('toast')?.classList.contains('sichtbar')) melden(istNeu ? `Gerät ${satzKurz(s)} angelegt.` : 'Gespeichert.');
});
$('satz-abbrechen').addEventListener('click', () => dlgSatz.close());
$('satz-loeschen').addEventListener('click', (ev) => {
  const knopf = ev.currentTarget as HTMLButtonElement;
  if (!bearbeitet || !bestaetigen(knopf, 'Wirklich löschen?')) return;
  const s = aktiv.saetze.find((x) => x.id === bearbeitet?.id);
  if (s) {
    const jetzt = new Date().toISOString();
    s.geloescht = jetzt;
    s.geaendert = jetzt;
    gewaehlt.delete(s.id);
    speichern();
    render();
  }
  dlgSatz.close();
  melden('Gerät gelöscht.');
});
$('satz-kopie').addEventListener('click', () => {
  const s = satzSpeichern();
  if (!s) return;
  dlgSatz.close();
  const kopie = neuerSatz({
    nr: naechsteNr(aktiv),
    einheit: s.einheit,
    verlastung: s.verlastung,
    teile: s.teile.map((t) => neuesTeil({ typ: t.typ, bezeichnung: t.bezeichnung, hsg: t.hsg, pruefTermin: t.pruefTermin })),
  });
  satzOeffnen(kopie, true);
  melden('Kopie: Name, SN, ISSI und THWin SaNr. eintragen, dann „Speichern“.');
});
$('satz-umsetzen').addEventListener('click', () => {
  const s = satzSpeichern();
  if (!s) return;
  dlgSatz.close();
  umsetzenOeffnen([s.id]);
});
$('satz-programmieren').addEventListener('click', () => {
  const s = satzSpeichern();
  if (!s) return;
  dlgSatz.close();
  programmierenOeffnen([s.id]);
});
$('btn-satz-neu').addEventListener('click', () => {
  const vorlage: Partial<Satz> = { nr: naechsteNr(aktiv) };
  if (filter.einheit && filter.einheit !== '∅') vorlage.einheit = filter.einheit;
  if (filter.verlastung && filter.verlastung !== '∅') vorlage.verlastung = filter.verlastung;
  satzOeffnen(neuerSatz(vorlage), true);
});

// ---------- Umsetzen ----------

const dlgU = $<HTMLDialogElement>('dlg-umsetzen');
let umsetzZiel: string[] = [];
const UNVERAENDERT = '__unveraendert__';

function umfangText(ids: string[]): string {
  const ss = aktiv.saetze.filter((s) => ids.includes(s.id));
  return ss.length === 1 ? `Gerät ${satzKurz(ss[0] as Satz)} – bisher ${ss[0]?.einheit || '–'} / ${ss[0]?.verlastung || '–'}` : `${ss.length} Geräte: ${ss.map((s) => s.name || s.nr).slice(0, 12).join(', ')}${ss.length > 12 ? ' …' : ''}`;
}

function umsetzenOeffnen(ids: string[]): void {
  umsetzZiel = ids;
  const { einheiten, verlastungen } = aktiv.einstellungen;
  optionen($<HTMLSelectElement>('u-einheit'), [[UNVERAENDERT, '– unverändert –'], ...auswahl(einheiten, '', '(keine)')], UNVERAENDERT);
  optionen($<HTMLSelectElement>('u-verlastung'), [[UNVERAENDERT, '– unverändert –'], ...auswahl(verlastungen, '', '(keine)')], UNVERAENDERT);
  $('u-umfang').textContent = umfangText(ids);
  $<HTMLInputElement>('u-datum').value = heute();
  $<HTMLInputElement>('u-von').value = bearbeiter();
  $<HTMLInputElement>('u-bemerkung').value = '';
  dlgU.showModal();
}

$('u-abbrechen').addEventListener('click', () => dlgU.close());
$('u-ok').addEventListener('click', () => {
  const e = $<HTMLSelectElement>('u-einheit').value;
  const l = $<HTMLSelectElement>('u-verlastung').value;
  const datum = $<HTMLInputElement>('u-datum').value;
  const von = $<HTMLInputElement>('u-von').value;
  if (!datum) return fehler(new Error('Bitte ein Datum eintragen.'));
  if (datum > heute()) return fehler(new Error('Das Datum der Umsetzung liegt in der Zukunft.'));
  if (e === UNVERAENDERT && l === UNVERAENDERT) return fehler(new Error('Bitte eine neue Einheit oder Verlastung wählen.'));
  let n = 0;
  let aelter = 0;
  const jetzt = new Date();
  for (const s of aktiv.saetze) {
    if (!umsetzZiel.includes(s.id) || s.geloescht) continue;
    const ne = e === UNVERAENDERT ? s.einheit : e;
    const nl = l === UNVERAENDERT ? s.verlastung : l;
    if (ne === s.einheit && nl === s.verlastung) continue;
    if (!umsetzen(s, ne, nl, datum, von, $<HTMLInputElement>('u-bemerkung').value, jetzt)) aelter++;
    n++;
  }
  bearbeiterMerken(von);
  gewaehlt.clear();
  speichern();
  render();
  dlgU.close();
  melden(
    n
      ? `${n} Gerät${n === 1 ? '' : 'e'} umgesetzt (${datumDe(datum)}).` + (aelter ? ` Bei ${aelter} war bereits eine jüngere Umsetzung vermerkt – nur im Verlauf nachgetragen.` : '')
      : 'Keine Änderung – die Geräte haben bereits diese Zuordnung.',
    6000
  );
});
$('btn-umsetzen').addEventListener('click', () => umsetzenOeffnen([...gewaehlt]));

// ---------- Programmierung eintragen ----------

const dlgPr = $<HTMLDialogElement>('dlg-programmieren');
let progZiel: string[] = [];

function programmierenOeffnen(ids: string[]): void {
  const staende = aktiveStaende(aktiv);
  if (!staende.length) {
    fehler(new Error('Es gibt noch keinen Programmierstand – bitte zuerst unter „Programmierung“ anlegen.'));
    return;
  }
  const ss = aktiv.saetze.filter((s) => ids.includes(s.id));
  const ohne = ss.filter((s) => !geraet(s)).length;
  progZiel = ids;
  const soll = aktiv.einstellungen.sollStand;
  optionen(
    $<HTMLSelectElement>('pr-stand'),
    [...staende].sort((a, b) => Number(b.id === soll) - Number(a.id === soll)).map((s): [string, string] => [s.id, (s.name || '(ohne Namen)') + (s.id === soll ? ' (Soll-Stand)' : '')]),
    soll
  );
  $('pr-umfang').textContent = umfangText(ids).replace(/ – bisher.*$/, '') + (ohne ? ` – ${ohne} davon ohne Funkgerät (Typ HRT, MRT oder MRT-K), dort wird nichts eingetragen.` : '');
  $<HTMLInputElement>('pr-datum').value = heute();
  $<HTMLInputElement>('pr-von').value = bearbeiter();
  $<HTMLInputElement>('pr-bemerkung').value = '';
  dlgPr.showModal();
}

$('pr-abbrechen').addEventListener('click', () => dlgPr.close());
$('pr-ok').addEventListener('click', () => {
  const st = aktiv.staende.find((x) => x.id === $<HTMLSelectElement>('pr-stand').value);
  const datum = $<HTMLInputElement>('pr-datum').value;
  const von = $<HTMLInputElement>('pr-von').value;
  if (!st) return fehler(new Error('Bitte einen Programmierstand wählen.'));
  if (!datum) return fehler(new Error('Bitte ein Datum eintragen.'));
  if (datum > heute()) return fehler(new Error('Das Datum der Programmierung liegt in der Zukunft.'));
  let n = 0;
  let aelter = 0;
  const jetzt = new Date();
  for (const s of aktiv.saetze) {
    if (!progZiel.includes(s.id) || s.geloescht || !geraet(s)) continue;
    if (!programmieren(s, st, datum, von, $<HTMLInputElement>('pr-bemerkung').value, jetzt)) aelter++;
    n++;
  }
  bearbeiterMerken(von);
  gewaehlt.clear();
  speichern();
  render();
  dlgPr.close();
  melden(
    `Programmierung „${st.name}“ am ${datumDe(datum)} für ${n} Gerät${n === 1 ? '' : 'e'} eingetragen.` +
      (aelter ? ` Bei ${aelter} war bereits eine jüngere Programmierung eingetragen – nur im Verlauf vermerkt.` : ''),
    6000
  );
});
$('btn-programmieren').addEventListener('click', () => programmierenOeffnen([...gewaehlt]));

// ---------- Programmierstände ----------

function standGeaendert(st: Programmierstand): void {
  st.geaendert = new Date().toISOString();
  speichern();
}

function programmierungRendern(): void {
  const staende = aktiveStaende(aktiv);
  const soll = aktiv.einstellungen.sollStand;
  const proStand = nachStand(aktiv);
  const modi = (wert: string): string =>
    [...MODI, ...(wert && !MODI.includes(wert) ? [wert] : []), ...(wert ? [] : [''])].map((m) => `<option value="${esc(m)}"${m === wert ? ' selected' : ''}>${esc(m || '–')}</option>`).join('');
  $('staende').className = 'staende';
  $('staende').innerHTML = staende.length
    ? staende
        .map((st) => {
          const n = proStand.get(st.id) ?? 0;
          const ordnerHtml = st.ordner
            .map(
              (o, oi) => `<div class="ordner-karte" data-o="${oi}">
            <div class="ordner-kopf"><input data-feld="ordner-name" value="${esc(o.name)}" aria-label="Name des Favoriten-Ordners">
              <button class="knopf-flach" data-aktion="ordner-hoch" title="Ordner nach vorn"${oi ? '' : ' disabled'}>◀</button>
              <button class="knopf-flach gefahr" data-aktion="ordner-weg" title="Ordner entfernen">✕</button></div>
            <table class="tabelle eingabe-tabelle"><thead><tr><th>Rufgruppe</th><th>Modus</th><th></th></tr></thead><tbody>
            ${o.eintraege
              .map(
                (e, ei) => `<tr data-e="${ei}"><td><input data-feld="rufgruppe" value="${esc(e.rufgruppe)}" aria-label="Rufgruppe"></td>
              <td><select data-feld="modus" aria-label="Modus">${modi(e.modus)}</select></td>
              <td><button class="knopf-flach" data-aktion="eintrag-hoch" title="nach oben"${ei ? '' : ' disabled'}>▲</button><button class="knopf-flach gefahr" data-aktion="eintrag-weg" title="entfernen">✕</button></td></tr>`
              )
              .join('')}
            </tbody></table>
            <button class="knopf klein" data-aktion="eintrag-neu">+ Rufgruppe</button></div>`
            )
            .join('');
          return `<div class="stand-karte${st.id === soll ? ' soll' : ''}" data-st="${st.id}">
          <div class="stand-kopf">
            <label class="feld feld-breit">Bezeichnung<input data-feld="name" value="${esc(st.name)}" placeholder="z. B. Programmierung HRT 2026"></label>
            <label class="feld feld-breit">Bemerkung<input data-feld="bemerkung" value="${esc(st.bemerkung)}" placeholder="z. B. Codeplug-Version, Quelle"></label>
            <label class="soll-wahl"><input type="radio" name="soll" data-feld="soll"${st.id === soll ? ' checked' : ''}> Soll-Stand</label>
          </div>
          <p class="hinweis">${n} Funkgerät${n === 1 ? '' : 'e'} mit diesem Stand · ${st.ordner.length} Favoriten-Ordner</p>
          <div class="ordner-raster">${ordnerHtml}</div>
          <div class="aktionen">
            <button class="knopf" data-aktion="ordner-neu">+ Favoriten-Ordner</button>
            <button class="knopf" data-aktion="stand-kopie" title="Neuen Programmierstand mit denselben Ordnern und Rufgruppen anlegen, z. B. für eine neue Fassung">⧉ Als neuen Stand kopieren</button>
            <span class="trenner"></span>
            <button class="knopf gefahr" data-aktion="stand-weg"${n ? ` disabled title="Wird noch von ${n} Funkgerät(en) verwendet"` : ''}>Stand entfernen</button>
          </div></div>`;
        })
        .join('')
    : '<p class="hinweis">Noch kein Programmierstand. Mit <strong>„+ Programmierstand“</strong> anlegen oder links mit <strong>„⤒ Excel einlesen“</strong> die Vorlage übernehmen (Blatt „Programmierung HRT“).</p>';

  // Stand der Funkgeräte
  const geraete = alleAuswerten(aktiv, stand).filter((a) => geraet(a.satz));
  $('tab-stand').innerHTML =
    '<thead><tr><th>Programmierstand</th><th>Funkgeräte</th></tr></thead><tbody>' +
    staende.map((s) => `<tr><td>${esc(s.name || '(ohne Namen)')}${s.id === soll ? ' <span class="st st-ok">Soll-Stand</span>' : ''}</td><td>${proStand.get(s.id) ?? 0}</td></tr>`).join('') +
    `<tr><td>Keine Angabe</td><td class="${proStand.get('') ? 'zahl-fehlt' : ''}">${proStand.get('') ?? 0}</td></tr>` +
    `<tr class="summe"><td>Summe</td><td>${geraete.length}</td></tr></tbody>`;
  const ab = geraete.filter((a) => a.progStatus === 'Abweichend' || a.progStatus === 'Keine Angabe').sort((a, b) => nachNr(a.satz, b.satz));
  $('tab-abweichend').innerHTML =
    '<thead><tr><th class="rechts">Lfd.-Nr.</th><th>Name</th><th>Einheit</th><th>Verlastung</th><th>Programmierstand</th><th>Programmiert am</th><th>Status</th></tr></thead><tbody>' +
    (ab.length
      ? ab
          .map(
            (a) => `<tr class="klickbar" data-id="${a.satz.id}"><td class="rechts">${a.satz.nr || ''}</td><td class="mono">${esc(a.satz.name)}</td><td>${esc(a.satz.einheit)}</td><td>${esc(a.satz.verlastung)}</td>
          <td>${esc(a.standName)}</td><td class="mono">${datumDe(a.satz.programmDatum)}</td><td>${progChip(a.progStatus)}</td></tr>`
          )
          .join('')
      : `<tr><td colspan="7" class="hinweis">${geraete.length ? (soll ? 'Alle Funkgeräte haben den Soll-Stand.' : 'Kein Soll-Stand festgelegt.') : 'Keine Funkgeräte.'}</td></tr>`) +
    '</tbody>';
}

const standVon = (el: HTMLElement): Programmierstand | undefined => aktiv.staende.find((s) => s.id === el.closest<HTMLElement>('[data-st]')?.dataset.st);

$('staende').addEventListener('change', (ev) => {
  const el = ev.target as HTMLInputElement | HTMLSelectElement;
  const st = standVon(el);
  if (!st) return;
  const feld = el.dataset.feld;
  const o = st.ordner[Number(el.closest<HTMLElement>('[data-o]')?.dataset.o)];
  const e = o?.eintraege[Number(el.closest<HTMLElement>('[data-e]')?.dataset.e)];
  if (feld === 'soll') {
    aktiv.einstellungen.sollStand = st.id;
    aktiv.einstellungen.geaendert = new Date().toISOString();
    speichern();
    programmierungRendern();
    melden(`„${st.name || 'Programmierstand'}“ ist jetzt der Soll-Stand.`);
    return;
  }
  if (feld === 'name') st.name = el.value.trim();
  else if (feld === 'bemerkung') st.bemerkung = el.value.trim();
  else if (feld === 'ordner-name' && o) o.name = el.value.trim();
  else if (feld === 'rufgruppe' && e) e.rufgruppe = el.value.trim();
  else if (feld === 'modus' && e) e.modus = el.value;
  else return;
  standGeaendert(st);
});
$('staende').addEventListener('click', (ev) => {
  const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button[data-aktion]');
  if (!b) return;
  const st = standVon(b);
  if (!st) return;
  const oi = Number(b.closest<HTMLElement>('[data-o]')?.dataset.o);
  const o = st.ordner[oi];
  const ei = Number(b.closest<HTMLElement>('[data-e]')?.dataset.e);
  switch (b.dataset.aktion) {
    case 'ordner-neu':
      st.ordner.push({ name: `Favoriten_${st.ordner.length + 1}`, eintraege: [{ rufgruppe: '', modus: 'TMO' }] });
      break;
    case 'ordner-hoch':
      if (oi > 0) [st.ordner[oi - 1], st.ordner[oi]] = [st.ordner[oi] as (typeof st.ordner)[number], st.ordner[oi - 1] as (typeof st.ordner)[number]];
      break;
    case 'ordner-weg':
      if (!bestaetigen(b, 'Entfernen?')) return;
      st.ordner.splice(oi, 1);
      break;
    case 'eintrag-neu':
      o?.eintraege.push({ rufgruppe: '', modus: o.eintraege[o.eintraege.length - 1]?.modus ?? 'TMO' });
      break;
    case 'eintrag-hoch':
      if (o && ei > 0) [o.eintraege[ei - 1], o.eintraege[ei]] = [o.eintraege[ei] as (typeof o.eintraege)[number], o.eintraege[ei - 1] as (typeof o.eintraege)[number]];
      break;
    case 'eintrag-weg':
      o?.eintraege.splice(ei, 1);
      break;
    case 'stand-kopie': {
      const k = neuerStand(`${st.name || 'Programmierstand'} (Kopie)`);
      k.ordner = structuredClone(st.ordner);
      aktiv.staende.push(k);
      speichern();
      programmierungRendern();
      melden('Kopie angelegt – Bezeichnung anpassen und bei Bedarf als Soll-Stand wählen.');
      return;
    }
    case 'stand-weg': {
      if (!bestaetigen(b, 'Wirklich entfernen?')) return;
      const jetzt = new Date().toISOString();
      st.geloescht = jetzt;
      st.geaendert = jetzt;
      if (aktiv.einstellungen.sollStand === st.id) {
        aktiv.einstellungen.sollStand = '';
        aktiv.einstellungen.geaendert = jetzt;
      }
      speichern();
      programmierungRendern();
      melden('Programmierstand entfernt. Einträge im Verlauf bleiben erhalten.');
      return;
    }
    default:
      return;
  }
  standGeaendert(st);
  programmierungRendern();
  if (b.dataset.aktion === 'eintrag-neu' || b.dataset.aktion === 'ordner-neu') {
    const karte = $('staende').querySelector<HTMLElement>(`[data-st="${st.id}"]`);
    const felder = karte?.querySelectorAll<HTMLInputElement>(b.dataset.aktion === 'eintrag-neu' ? `[data-o="${oi}"] input[data-feld="rufgruppe"]` : 'input[data-feld="ordner-name"]');
    felder?.[felder.length - 1]?.focus();
  }
});
$('btn-stand-neu').addEventListener('click', () => {
  const st = neuerStand(`Programmierung ${new Date().getFullYear()}`);
  st.ordner.push({ name: 'Favoriten_1', eintraege: [{ rufgruppe: '', modus: 'TMO' }] });
  aktiv.staende.push(st);
  if (!aktiveStaende(aktiv).some((s) => s.id === aktiv.einstellungen.sollStand)) {
    aktiv.einstellungen.sollStand = st.id;
    aktiv.einstellungen.geaendert = new Date().toISOString();
  }
  speichern();
  programmierungRendern();
  $('staende').querySelector<HTMLInputElement>(`[data-st="${st.id}"] input[data-feld="name"]`)?.focus();
});

// ---------- Einstellungen ----------

type ListenFeld = 'einheiten' | 'verlastungen' | 'typen';
const LISTEN: ListenFeld[] = ['einheiten', 'verlastungen', 'typen'];

function einstellungenGeaendert(): void {
  aktiv.einstellungen.geaendert = new Date().toISOString();
  speichern();
}

/** Anzahl der Verwendungen eines Listenwerts */
function verwendet(feld: ListenFeld, wert: string): number {
  if (feld === 'typen') return aktive(aktiv).reduce((n, s) => n + s.teile.filter((t) => t.typ === wert).length, 0);
  const k = feld === 'einheiten' ? 'einheit' : 'verlastung';
  return aktive(aktiv).filter((s) => s[k] === wert).length;
}

function einstellungenRendern(): void {
  for (const feld of LISTEN) {
    const liste = aktiv.einstellungen[feld];
    $('liste-' + feld).innerHTML = liste
      .map((e, i) => {
        const n = verwendet(feld, e);
        const fest = feld === 'typen' && GERAETE_TYPEN.includes(e);
        const was = feld === 'typen' ? 'Teil' : 'Gerät';
        return `<li data-i="${i}"><input value="${esc(e)}" aria-label="${esc(e)}"${fest ? ' readonly title="Typ des Funkgeräts – fest"' : ''}><small>${n} ${was}${n === 1 ? '' : 'e'}${feld === 'typen' && TYP_LEGENDE[e] ? ` · ${esc(TYP_LEGENDE[e] ?? '')}` : ''}</small>
        <button class="knopf-flach" data-hoch title="nach oben"${i ? '' : ' disabled'}>▲</button>
        <button class="knopf-flach gefahr" data-weg title="${n ? 'Wird noch verwendet' : 'Entfernen'}"${n || fest ? ' disabled' : ''}>✕</button></li>`;
      })
      .join('');
  }
  $<HTMLInputElement>('e-vorwarn').value = String(aktiv.einstellungen.vorwarnTage);
}

for (const feld of LISTEN) {
  const ul = $('liste-' + feld);
  ul.addEventListener('change', (ev) => {
    const el = ev.target as HTMLInputElement;
    const i = Number(el.closest<HTMLElement>('li')?.dataset.i);
    const liste = aktiv.einstellungen[feld];
    const alt = liste[i];
    const neu = el.value.trim();
    if (alt === undefined || alt === neu) return;
    if (!neu || liste.some((e, j) => j !== i && e === neu) || (feld === 'typen' && GERAETE_TYPEN.includes(neu))) {
      fehler(new Error('Der Name fehlt oder ist schon vergeben.'));
      el.value = alt;
      return;
    }
    liste[i] = neu;
    const jetzt = new Date().toISOString();
    let n = 0;
    for (const s of aktive(aktiv)) {
      let ge = false;
      if (feld === 'einheiten' && s.einheit === alt) (s.einheit = neu), (ge = true);
      if (feld === 'verlastungen' && s.verlastung === alt) (s.verlastung = neu), (ge = true);
      if (feld === 'typen') for (const t of s.teile) if (t.typ === alt) (t.typ = neu), (ge = true);
      if (ge) {
        s.geaendert = jetzt;
        n++;
      }
    }
    einstellungenGeaendert();
    einstellungenRendern();
    if (n) melden(`Umbenannt – ${n} Gerät${n === 1 ? '' : 'e'} angepasst.`);
  });
  ul.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('button');
    const i = Number(b?.closest<HTMLElement>('li')?.dataset.i);
    const liste = aktiv.einstellungen[feld];
    if (!b || Number.isNaN(i)) return;
    if (b.hasAttribute('data-hoch') && i > 0) [liste[i - 1], liste[i]] = [liste[i] as string, liste[i - 1] as string];
    else if (b.hasAttribute('data-weg')) {
      if (!bestaetigen(b, 'Entfernen?')) return;
      liste.splice(i, 1);
    } else return;
    einstellungenGeaendert();
    einstellungenRendern();
  });
}
document.querySelectorAll<HTMLButtonElement>('[data-hinzu]').forEach((b) => {
  const feld = b.dataset.hinzu as ListenFeld;
  const eingabe = document.querySelector<HTMLInputElement>(`[data-neu="${feld}"]`);
  const hinzu = (): void => {
    const name = eingabe?.value.trim() ?? '';
    if (!name || !eingabe) return;
    if (aktiv.einstellungen[feld].includes(name)) return fehler(new Error('Diesen Eintrag gibt es schon.'));
    aktiv.einstellungen[feld].push(name);
    eingabe.value = '';
    einstellungenGeaendert();
    einstellungenRendern();
  };
  b.addEventListener('click', hinzu);
  eingabe?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') hinzu();
  });
});
$<HTMLInputElement>('e-vorwarn').addEventListener('change', (ev) => {
  const el = ev.target as HTMLInputElement;
  const n = Math.max(0, Math.round(Number(el.value) || 0));
  el.value = String(n);
  if (n === aktiv.einstellungen.vorwarnTage) return;
  aktiv.einstellungen.vorwarnTage = n;
  einstellungenGeaendert();
});

// ---------- Kopf ----------

$<HTMLInputElement>('f-name').addEventListener('input', (ev) => {
  aktiv.name = (ev.target as HTMLInputElement).value;
  speichern();
});
document.querySelectorAll<HTMLButtonElement>('.reiter-knopf').forEach((k) => k.addEventListener('click', () => reiterWechseln(k.dataset.reiter as Reiter)));

$('btn-neu').addEventListener('click', () => {
  if (istLeer(aktiv)) {
    $<HTMLInputElement>('f-name').focus();
    return;
  }
  const b = leererBestand();
  speicher.speichere(b);
  laden(b.id);
  reiterWechseln('uebersicht');
  $<HTMLInputElement>('f-name').focus();
});
$('btn-liste').addEventListener('click', () => document.body.classList.toggle('liste-offen'));

// ---------- Einlesen (Link, QR-Code, App-Datei, PDF, Excel) ----------


function istLeer(b: Bestand): boolean {
  return !b.name.trim() && !b.saetze.length && !b.staende.length;
}

/** Ein noch leerer, unbenannter Bestand (z. B. beim ersten Start angelegt) wird beim Einlesen nicht gebraucht. */
function leerenEntfernen(ausser: string): void {
  if (aktiv.id !== ausser && istLeer(aktiv)) speicher.loesche(aktiv.id);
}

/** Übernimmt einen eingelesenen Bestand: neu anlegen oder mit der vorhandenen Fassung zusammenführen. */
function uebernehmen(ein: Bestand, zeigen = true): string {
  const hier = speicher.hole(ein.id);
  let text: string;
  if (!hier) {
    speicher.speichere(ein, false);
    text = `„${bezeichnung(ein)}“ übernommen (${aktive(ein).length} Geräte).`;
  } else {
    const r = zusammenfuehren(hier, ein);
    if (gleich(r.bestand, hier)) text = `„${bezeichnung(hier)}“ ist bereits auf dem neuesten Stand.`;
    else {
      speicher.speichere(r.bestand, false);
      text = `„${bezeichnung(r.bestand)}“ zusammengeführt: ${r.neu} neu, ${r.aktualisiert} aktualisiert.`;
    }
  }
  if (zeigen) {
    leerenEntfernen(ein.id);
    laden(ein.id);
    ordnerPlanen();
  } else if (ein.id === aktiv.id) {
    const b = speicher.hole(ein.id);
    if (b) aktiv = b;
  }
  return text;
}

async function dateiEinlesen(datei: File): Promise<void> {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  const istPdf = datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name) || new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  let text: string | null;
  if (istPdf) {
    text = await datenAuslesen(bytes, PDF_DATEN_FUNKGERAETE);
    if (!text) throw new Error('Diese PDF enthält keine Daten der App Funkgeräte (nur PDFs aus dieser App lassen sich einlesen).');
  } else if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new Error('Das ist eine Excel-Datei – bitte über „⤒ Excel einlesen“ übernehmen.');
  } else text = new TextDecoder().decode(bytes);
  const liste = dateiLesen(text);
  const texte = liste.map((b, i) => uebernehmen(b, i === liste.length - 1));
  melden(texte.join(' '), 8000);
}

async function excelEinlesen(datei: File): Promise<void> {
  melden('Excel-Datei wird gelesen …');
  const name = datei.name.replace(/\.xlsx$/i, '').replace(/[_]+/g, ' ').trim();
  const r = await excelLesen(await datei.arrayBuffer(), name);
  speicher.speichere(r.bestand);
  leerenEntfernen(r.bestand.id);
  laden(r.bestand.id);
  ordnerPlanen();
  reiterWechseln('uebersicht');
  melden(
    `Excel übernommen: ${aktive(r.bestand).length} Geräte` +
      (r.staende ? `, ${r.staende} Programmierstand${r.staende === 1 ? '' : 'stände'}` : '') +
      (r.verlauf ? `, ${r.verlauf} Verlaufseinträge` : '') +
      ` als neuer Bestand „${name}“. Bezeichnung oben bei Bedarf anpassen.`,
    9000
  );
}

$<HTMLInputElement>('datei-import').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (datei) dateiEinlesen(datei).catch(fehler);
});
$<HTMLInputElement>('excel-import').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (datei) excelEinlesen(datei).catch(fehler);
});

// ---------- Ausgabe: PDF, Excel, App-Datei ----------

async function pdfBlob(b = aktiv): Promise<Blob> {
  const bytes = await pdfErzeugen(b);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

const btnPdf = $<HTMLButtonElement>('btn-pdf');
btnPdf.addEventListener('click', () => void mitKnopf(btnPdf, async () => herunterladen(await pdfBlob(), dateiName(aktiv, '.pdf'))));
const btnDrucken = $<HTMLButtonElement>('btn-drucken');
btnDrucken.addEventListener('click', () => {
  // Fenster sofort öffnen (sonst blockiert der Browser das Pop-up), PDF danach hineinladen
  const w = window.open('', '_blank');
  void mitKnopf(btnDrucken, async () => {
    try {
      const blob = await pdfBlob();
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url;
      else herunterladen(blob, dateiName(aktiv, '.pdf'));
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      w?.close();
      throw e;
    }
  });
});

const btnExcel = $<HTMLButtonElement>('btn-excel');
btnExcel.addEventListener('click', () => void mitKnopf(btnExcel, async () => herunterladen(await excelErzeugen(aktiv), dateiName(aktiv, '.xlsx'))));

const appDatei = (b = aktiv): Blob => new Blob([dateiInhalt([b])], { type: 'application/json' });
$('btn-datei').addEventListener('click', () => herunterladen(appDatei(), dateiName(aktiv, ordner.ENDUNG)));

// Teilen über das Teilen-Menü des Geräts (Web Share API): navigator.share() muss unmittelbar aus dem Klick heraus
// aufgerufen werden – deshalb wird die PDF vorab im Hintergrund erzeugt. Chrome & Co. teilen nur bestimmte
// Dateitypen; .json gehört nicht dazu, Text (.txt) schon. Der Inhalt ist in beiden Fällen dieselbe App-Datei.
const teilenMoeglich = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
function teilbar(f: File): boolean {
  try {
    return teilenMoeglich && navigator.canShare({ files: [f] });
  } catch {
    return false;
  }
}
const pdfTeilbar = teilbar(new File(['%PDF'], 'test.pdf', { type: 'application/pdf' }));
function teilbareAppDatei(blob: Blob, basis: string): File | null {
  for (const f of [new File([blob], basis + ordner.ENDUNG, { type: 'application/json' }), new File([blob], basis + '.funkgeraete.txt', { type: 'text/plain' })]) {
    if (teilbar(f)) return f;
  }
  return null;
}
const appDateiTeilbar = !!teilbareAppDatei(new Blob(['{}']), 'test');

const standSchluessel = (b: Bestand): string => `${b.id}:${b.geaendert}:${heute()}`;
let fertigePdf: { schluessel: string; blob: Blob } | null = null;
let teilenZeit = 0;

function teilenVorbereiten(): void {
  if (!pdfTeilbar) return;
  clearTimeout(teilenZeit);
  teilenZeit = window.setTimeout(() => {
    const b = aktiv;
    const schluessel = standSchluessel(b);
    if (fertigePdf?.schluessel === schluessel) return;
    pdfBlob(b)
      .then((blob) => {
        if (standSchluessel(aktiv) === schluessel) fertigePdf = { schluessel, blob };
      })
      .catch(() => undefined);
  }, 800);
}

function teilenAbgelehnt(e: unknown, blob: Blob, name: string, was: string): void {
  if ((e as Error).name === 'AbortError') return;
  herunterladen(blob, name);
  melden(`Teilen wurde vom Browser abgelehnt – ${was} gespeichert.`, 6000);
}

const btnPdfTeilen = $<HTMLButtonElement>('btn-pdf-teilen');
btnPdfTeilen.hidden = !pdfTeilbar;
btnPdfTeilen.addEventListener('click', () => {
  const bereit = fertigePdf?.schluessel === standSchluessel(aktiv) ? fertigePdf.blob : null;
  const name = dateiName(aktiv, '.pdf');
  if (bereit) {
    // ohne vorheriges await – sonst verfällt die Nutzeraktion
    navigator.share({ files: [new File([bereit], name, { type: 'application/pdf' })], title: `Funkgeräte ${bezeichnung(aktiv)}` }).catch((e: unknown) => teilenAbgelehnt(e, bereit, name, 'PDF'));
    return;
  }
  void mitKnopf(btnPdfTeilen, async () => {
    herunterladen(await pdfBlob(), name);
    melden('Die PDF war noch nicht fertig vorbereitet – sie wurde gespeichert.', 6000);
  });
});

const btnDateiTeilen = $<HTMLButtonElement>('btn-datei-teilen');
btnDateiTeilen.hidden = !appDateiTeilbar;
btnDateiTeilen.addEventListener('click', () => {
  const blob = appDatei();
  const datei = teilbareAppDatei(blob, dateiName(aktiv, ''));
  if (!datei) {
    herunterladen(blob, dateiName(aktiv, ordner.ENDUNG));
    return;
  }
  navigator.share({ files: [datei], title: `Funkgeräte ${bezeichnung(aktiv)}` }).catch((e: unknown) => teilenAbgelehnt(e, blob, dateiName(aktiv, ordner.ENDUNG), 'App-Datei'));
});

// ---------- Link & QR ----------

let qrCodes: string[] = [];
let qrIndex = 0;

function qrZeigen(): void {
  $('qr').innerHTML = qrSvg(qrCodes[qrIndex] ?? '');
  $('qr-blaettern').hidden = qrCodes.length < 2;
  $('qr-stand').textContent = `Code ${qrIndex + 1} von ${qrCodes.length}`;
}

$('btn-teilen').addEventListener('click', () => {
  try {
    qrCodes = qrInhalte(aktiv);
    qrIndex = 0;
    $<HTMLTextAreaElement>('link').value = linkFuer(aktiv);
    $('teilen-umfang').textContent =
      (qrCodes.length > 1 ? `QR-Code: verteilt auf ${qrCodes.length} Codes – alle nacheinander einlesen.` : 'QR-Code: der ganze Bestand in einem Code.') +
      ' Der Verlauf ist nur im Link und in App-Datei/PDF enthalten, nicht im QR-Code. Stand jetzt – spätere Änderungen bitte erneut weitergeben.';
    qrZeigen();
    $<HTMLDialogElement>('dlg-teilen').showModal();
  } catch (e) {
    fehler(e);
  }
});
$('qr-zurueck').addEventListener('click', () => {
  qrIndex = (qrIndex - 1 + qrCodes.length) % qrCodes.length;
  qrZeigen();
});
$('qr-weiter').addEventListener('click', () => {
  qrIndex = (qrIndex + 1) % qrCodes.length;
  qrZeigen();
});
$('btn-link-kopieren').addEventListener('click', () => {
  const t = $<HTMLTextAreaElement>('link').value;
  navigator.clipboard.writeText(t).then(
    () => melden('Link kopiert.'),
    () => {
      $<HTMLTextAreaElement>('link').select();
      melden('Bitte den markierten Link kopieren.');
    }
  );
});
const btnLinkTeilen = $<HTMLButtonElement>('btn-link-teilen');
btnLinkTeilen.hidden = !('share' in navigator);
btnLinkTeilen.addEventListener('click', () => {
  navigator.share({ title: `Funkgeräte ${bezeichnung(aktiv)}`, url: $<HTMLTextAreaElement>('link').value }).catch(() => undefined);
});
const btnQrPng = $<HTMLButtonElement>('btn-qr-png');
btnQrPng.addEventListener('click', () =>
  void mitKnopf(btnQrPng, () => qrPngSpeichern(qrCodes[qrIndex] ?? '', dateiName(aktiv, qrCodes.length > 1 ? ` QR ${qrIndex + 1} von ${qrCodes.length}.png` : ' QR.png')))
);
const btnQrPdf = $<HTMLButtonElement>('btn-qr-pdf');
btnQrPdf.addEventListener('click', () =>
  void mitKnopf(btnQrPdf, async () => {
    const bytes = await qrPdf(qrCodes, `Funkgeräte ${bezeichnung(aktiv)}`);
    herunterladen(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), dateiName(aktiv, ' QR-Codes.pdf'));
  })
);

// ---------- Löschen und Sicherung ----------

$('btn-loeschen').addEventListener('click', () => {
  $('loeschen-name').textContent = bezeichnung(aktiv);
  void ordner.status().then((s) => ($('loeschen-ordner').hidden = s !== 'verbunden'));
  $<HTMLDialogElement>('dlg-loeschen').showModal();
});
$('loeschen-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-loeschen').close());
$('loeschen-sichern').addEventListener('click', () => $('btn-datei').click());
$('loeschen-ok').addEventListener('click', () => {
  const weg = aktiv;
  speicher.loesche(weg.id);
  void ordner.loeschen(weg).catch(() => undefined);
  $<HTMLDialogElement>('dlg-loeschen').close();
  let b = speicher.alle()[0];
  if (!b) {
    b = leererBestand();
    speicher.speichere(b);
  }
  laden(b.id);
  melden('Bestand gelöscht.');
});

$('btn-alle-sichern').addEventListener('click', () => {
  herunterladen(new Blob([dateiInhalt(speicher.alle())], { type: 'application/json' }), `Funkgeraete Sicherung ${heute()}${ordner.ENDUNG}`);
});

// ---------- Ordner auf dem PC ----------

let ordnerZeit = 0;
let letzterAbgleich = 0;
let zuletztGeschrieben = '';

async function ordnerUi(): Promise<void> {
  if (!ordner.ordnerMoeglich()) {
    $('ordner-status').textContent = 'Ablage in einem Ordner auf dem PC ist nur in Chrome oder Edge am PC möglich. Bitte regelmäßig „Alle als Datei sichern“.';
    ['btn-ordner', 'btn-ordner-erlauben', 'btn-ordner-abgleich', 'btn-ordner-trennen'].forEach((id) => ($(id).hidden = true));
    return;
  }
  const s = await ordner.status();
  const name = ordner.ordnerName() || 'Ordner';
  $('btn-ordner').hidden = s === 'verbunden' || s === 'erneut-erlauben';
  $('btn-ordner-erlauben').hidden = s !== 'erneut-erlauben';
  $('btn-ordner-abgleich').hidden = s !== 'verbunden';
  $('btn-ordner-trennen').hidden = s === 'keiner';
  $('ordner-status').textContent =
    s === 'verbunden'
      ? `📁 Ordner „${name}“ verbunden – jede Änderung wird dort als App-Datei gespeichert.${zuletztGeschrieben ? ` Zuletzt gespeichert ${zuletztGeschrieben}.` : ''}`
      : s === 'erneut-erlauben'
        ? `📁 Ordner „${name}“: Zugriff nach dem Neustart bitte wieder erlauben.`
        : s === 'verweigert'
          ? `📁 Zugriff auf „${name}“ wurde verweigert – Ordner neu wählen.`
          : 'Kein Ordner gewählt. Optional: Ordner auf dem PC wählen, in dem jeder Bestand automatisch als Datei gespeichert wird.';
  $('kopf-hinweis').textContent = s === 'verbunden' ? `Daten lokal und im Ordner „${name}“` : 'Daten bleiben lokal auf diesem Gerät';
}

function ordnerPlanen(): void {
  clearTimeout(ordnerZeit);
  ordnerZeit = window.setTimeout(() => {
    const b = speicher.hole(aktiv.id);
    if (!b || istLeer(b)) return;
    ordner
      .schreiben(b)
      .then((ok) => {
        if (!ok) return;
        zuletztGeschrieben = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
        void ordnerUi();
      })
      .catch((e: unknown) => {
        $('ordner-status').textContent = '⚠ Speichern im Ordner fehlgeschlagen: ' + (e instanceof Error ? e.message : String(e));
      });
  }, 800);
}

/** Dateien im Ordner einlesen, mit dem Browser zusammenführen und den Stand zurückschreiben. */
async function ordnerAbgleich(still = false): Promise<void> {
  if ((await ordner.status()) !== 'verbunden') return;
  letzterAbgleich = Date.now();
  const { bestaende, fehler: f } = await ordner.lesen();
  const texte: string[] = [];
  for (const b of bestaende) {
    const vorher = speicher.hole(b.id);
    const t = uebernehmen(b, false);
    if (!vorher || !gleich(vorher, speicher.hole(b.id) ?? vorher)) texte.push(t);
  }
  // Ein leerer, unbenannter Bestand (Start ohne Daten) wird durch die Bestände aus dem Ordner ersetzt
  if (bestaende.length && istLeer(aktiv) && !bestaende.some((b) => b.id === aktiv.id)) {
    speicher.loesche(aktiv.id);
    const erster = speicher.hole(bestaende[0]?.id ?? '');
    if (erster) aktiv = erster;
  }
  const imOrdner = new Map(bestaende.map((b) => [b.id, b]));
  for (const b of speicher.alle()) {
    const datei = imOrdner.get(b.id);
    if (!istLeer(b) && (!datei || !gleich(datei, b))) await ordner.schreiben(b);
  }
  zuletztGeschrieben = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  laden(aktiv.id);
  await ordnerUi();
  if (texte.length || f.length) melden(['Aus dem Ordner: ' + (texte.join(' ') || 'nichts Neues.'), ...f.map((x) => '⚠ ' + x)].join(' '), 9000);
  else if (!still) melden('Ordner abgeglichen – alles auf dem neuesten Stand.');
}

const btnOrdner = $<HTMLButtonElement>('btn-ordner');
btnOrdner.addEventListener('click', () =>
  void mitKnopf(btnOrdner, async () => {
    if (!(await ordner.waehlen())) return;
    await ordnerAbgleich(true);
    melden(`Ordner „${ordner.ordnerName()}“ verbunden – die Bestände werden dort gespeichert.`, 6000);
  })
);
const btnErlauben = $<HTMLButtonElement>('btn-ordner-erlauben');
btnErlauben.addEventListener('click', () =>
  void mitKnopf(btnErlauben, async () => {
    if (await ordner.erlauben()) await ordnerAbgleich();
    else await ordnerUi();
  })
);
const btnAbgleich = $<HTMLButtonElement>('btn-ordner-abgleich');
btnAbgleich.addEventListener('click', () => void mitKnopf(btnAbgleich, () => ordnerAbgleich()));
$('btn-ordner-trennen').addEventListener('click', (ev) => {
  if (!bestaetigen(ev.currentTarget as HTMLButtonElement, 'Wirklich trennen?')) return;
  void ordner.trennen().then(() => {
    zuletztGeschrieben = '';
    void ordnerUi();
    melden('Ordner getrennt. Die Dateien im Ordner bleiben erhalten.');
  });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - letzterAbgleich > 30_000) void ordnerAbgleich(true).catch(() => undefined);
});

// ---------- QR-Code einlesen ----------

const sammler = new TeileSammler();
const gefunden = new Map<string, Bestand>();
const teilStand = new Map<string, string>();
const leser = new KameraLeser($<HTMLVideoElement>('qrl-video'), (t) => codeVerarbeiten(t));
let letzterCode = '';

function qrlStatus(text: string, istFehler = false): void {
  const s = $('qrl-status');
  s.textContent = text;
  s.classList.toggle('fehler', istFehler);
}

function qrlListe(): void {
  const ul = $('qrl-liste');
  ul.innerHTML = '';
  for (const [, t] of teilStand) ul.insertAdjacentHTML('beforeend', `<li>▦ <span>${esc(t)}</span></li>`);
  for (const b of gefunden.values()) ul.insertAdjacentHTML('beforeend', `<li>✓ <span>${esc(bezeichnung(b))} (${aktive(b).length} Geräte)</span></li>`);
  $<HTMLButtonElement>('qrl-uebernehmen').disabled = !gefunden.size;
}

function teilAufnehmen(t: Teilstueck): void {
  const r = sammler.hinzu(t);
  if (r.bestand) {
    teilStand.delete(t.kennung);
    gefunden.set(r.bestand.id, r.bestand);
    qrlStatus(`Alle ${r.n} Codes gelesen: ${bezeichnung(r.bestand)}.`);
    if (leser.aktiv) leserStoppen();
  } else {
    teilStand.set(t.kennung, `Mehrteiliger Code: ${r.vorhanden} von ${r.n} gelesen`);
    qrlStatus(`Code ${t.i} von ${t.n} gelesen – weiter mit dem nächsten.`);
  }
  qrlListe();
}

function codeVerarbeiten(text: string): void {
  if (text === letzterCode) return;
  letzterCode = text;
  try {
    const g = lesen(text);
    if (g.art === 'bestand') {
      gefunden.set(g.bestand.id, g.bestand);
      qrlStatus(`Gelesen: ${bezeichnung(g.bestand)}.`);
      if (leser.aktiv) leserStoppen();
      qrlListe();
    } else teilAufnehmen(g.teil);
  } catch {
    qrlStatus('Kein Code der App Funkgeräte.', true);
  }
}

function leserStoppen(): void {
  leser.stoppen();
  $('qrl-kamera').hidden = true;
  $('qrl-kamera-btn').textContent = '📷 Kamera starten';
}

function qrLesenOeffnen(): void {
  gefunden.clear();
  teilStand.clear();
  letzterCode = '';
  qrlStatus('');
  qrlListe();
  $('qrl-kamera-btn').hidden = !kameraVerfuegbar();
  $<HTMLDialogElement>('dlg-qr-lesen').showModal();
}

$('btn-qr-lesen').addEventListener('click', qrLesenOeffnen);
$('qrl-kamera-btn').addEventListener('click', () => {
  if (leser.aktiv) {
    leserStoppen();
    return;
  }
  $('qrl-kamera').hidden = false;
  $('qrl-kamera-btn').textContent = '■ Kamera stoppen';
  leser.starten().catch((e: unknown) => {
    leserStoppen();
    qrlStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), true);
  });
});
$<HTMLInputElement>('qrl-datei').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const dateien = [...(input.files ?? [])];
  input.value = '';
  void (async () => {
    for (const d of dateien) {
      const t = await codeAusDatei(d).catch(() => null);
      if (t) codeVerarbeiten(t);
      else qrlStatus(`In „${d.name}“ wurde kein QR-Code gefunden.`, true);
    }
  })();
});

// ---------- Handy als Scanner (PC-Seite) ----------

let empfaenger: Empfaenger | null = null;

function handyStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('qrl-handy-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function handyBeenden(): void {
  empfaenger?.beenden();
  empfaenger = null;
  $('qrl-handy').hidden = true;
  $('qrl-handy-btn').hidden = false;
}

async function handyKoppeln(): Promise<void> {
  if (leser.aktiv) leserStoppen();
  $('qrl-handy').hidden = false;
  $('qrl-handy-btn').hidden = true;
  $('qrl-handy-qr').innerHTML = '';
  handyStatus('Verbindung wird vorbereitet …');
  try {
    empfaenger = await empfangen({
      verbunden: (g) => handyStatus(`✓ Handy verbunden (${g}) – QR-Codes jetzt mit dem Handy scannen.`, 'ok'),
      getrennt: () => handyStatus('Handy getrennt. Zum erneuten Verbinden den Code noch einmal scannen.'),
      fehler: (t) => handyStatus(t, 'fehler'),
      code: (text) => {
        letzterCode = '';
        codeVerarbeiten(text);
        const st = $('qrl-status');
        return { ok: !st.classList.contains('fehler'), text: st.textContent || 'Übertragen.' };
      },
    });
    $('qrl-handy-qr').innerHTML = qrSvg(scannerAdresse(empfaenger.kennung));
    handyStatus('Warte auf das Handy …');
  } catch (e) {
    handyStatus(e instanceof Error ? e.message : String(e), 'fehler');
  }
}

$('qrl-handy-btn').addEventListener('click', () => void handyKoppeln());
$('qrl-handy-ende').addEventListener('click', handyBeenden);

// ---------- Scanner-Modus (Handy-Seite) ----------

let sender: Sender | null = null;
let fsLeser: KameraLeser | null = null;
let fsLetzter = '';

function fsStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('fs-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function fsKameraStarten(): void {
  if (!fsLeser || fsLeser.aktiv) return;
  $('fs-kamera').hidden = false;
  $('fs-kamera-btn').hidden = true;
  fsLeser.starten().catch((e: unknown) => {
    $('fs-kamera').hidden = true;
    $('fs-kamera-btn').hidden = false;
    fsStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), 'fehler');
  });
}

function scannerModus(kennung: string): void {
  $<HTMLDialogElement>('dlg-fernscanner').showModal();
  fsLeser = new KameraLeser($<HTMLVideoElement>('fs-video'), (text) => {
    if (text === fsLetzter || !sender) return;
    fsLetzter = text;
    sender.senden(text);
    fsStatus('Gesendet – warte auf den PC …');
  });
  verbinden(kennung, {
    verbunden: () => {
      fsStatus('✓ Mit dem PC verbunden – QR-Code vor die Kamera halten.', 'ok');
      fsKameraStarten();
    },
    getrennt: () => {
      fsStatus('Verbindung zum PC beendet.', 'fehler');
      fsLeser?.stoppen();
    },
    fehler: (t) => fsStatus(t, 'fehler'),
    antwort: (ok, text) => {
      fsStatus(`${ok ? '✓' : '⚠'} PC: ${text}`, ok ? 'ok' : 'fehler');
      $('fs-liste').insertAdjacentHTML('afterbegin', `<li>${ok ? '✓' : '⚠'} <span>${esc(text)}</span></li>`);
      if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
      if (!ok) setTimeout(() => (fsLetzter = ''), 2500);
    },
  })
    .then((s) => (sender = s))
    .catch((e: unknown) => fsStatus(e instanceof Error ? e.message : String(e), 'fehler'));
}

$('fs-kamera-btn').addEventListener('click', fsKameraStarten);
$('fs-ende').addEventListener('click', () => {
  fsLeser?.stoppen();
  sender?.beenden();
  sender = null;
  history.replaceState(null, '', location.pathname + location.search);
  $<HTMLDialogElement>('dlg-fernscanner').close();
});
$<HTMLDialogElement>('dlg-fernscanner').addEventListener('cancel', (ev) => ev.preventDefault());

const dlgQr = $<HTMLDialogElement>('dlg-qr-lesen');
dlgQr.addEventListener('close', () => {
  leserStoppen();
  handyBeenden();
});
$('qrl-abbrechen').addEventListener('click', () => dlgQr.close());
$('qrl-uebernehmen').addEventListener('click', () => {
  const liste = [...gefunden.values()];
  const texte = liste.map((b, i) => uebernehmen(b, i === liste.length - 1));
  dlgQr.close();
  melden(texte.join(' '), 7000);
});

// ---------- Start ----------

async function speicherHinweis(): Promise<void> {
  const d = await speicher.dauerhaftAnfordern();
  $('speicher-dauerhaft').textContent =
    d === 'ja'
      ? '💾 Browser-Speicher: dauerhaft – der Browser löscht die Daten nicht von sich aus.'
      : d === 'nein'
        ? '💾 Browser-Speicher: nicht dauerhaft zugesagt. Zusätzlich einen Ordner wählen oder regelmäßig als Datei sichern.'
        : '💾 Daten im Browser-Speicher. Zusätzlich einen Ordner wählen oder regelmäßig als Datei sichern.';
}

function start(): void {
  const liste = speicher.alle();
  const gemerkt = localStorage.getItem(AKTIV_SCHLUESSEL);
  const r = localStorage.getItem(REITER_SCHLUESSEL);
  if (r === 'geraete' || r === 'programmierung' || r === 'einstellungen' || r === 'uebersicht') reiter = r;
  let b = liste.find((e) => e.id === gemerkt) ?? liste[0];
  if (!b) {
    b = leererBestand();
    speicher.speichere(b);
  }
  laden(b.id);

  // Handy als Scanner für einen PC: #scanner=…
  const scannerKennung = scannerKennungAusAdresse(location.hash);
  if (scannerKennung) scannerModus(scannerKennung);

  // Weitergabe per Link: #b=… (komplett) oder #q=… (Teil eines mehrteiligen QR-Codes)
  const hash = location.hash;
  if (/#[bq]=/.test(hash)) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const g = lesen(hash);
      if (g.art === 'bestand') melden(uebernehmen(g.bestand), 7000);
      else {
        qrLesenOeffnen();
        teilAufnehmen(g.teil);
      }
    } catch (e) {
      fehler(e);
    }
  }

  void speicherHinweis();
  void ordner
    .gemerkterOrdner()
    .then(() => ordnerUi())
    .then(() => ordnerAbgleich(true))
    .catch((e: unknown) => ($('ordner-status').textContent = '⚠ ' + (e instanceof Error ? e.message : String(e))));

  // Tageswechsel: Prüftermine neu bewerten
  setInterval(() => {
    if (heute() !== stand) {
      listeRendern();
      render();
    }
  }, 60_000);
}

start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => undefined);
}

