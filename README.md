# TZ-App Funkgeräte

Web-App zur **Überwachung der Funkgeräte (HRT, MRT, MRT-K) und ihres Zubehörs**: Zuordnung zu den Einheiten, aktuelle Verlastung,
Prüftermine und Dokumentation der Programmierung – mit Verlauf. Inhalte und Spalten entsprechen der bisherigen
Excel-Vorlage „Übersicht_HRT_TZ_2026.xlsx“. Alles läuft im Browser, kein Login, kein Server.

**Aufruf:** https://funkgeraete.tz-lehrte.de/ (DNS: CNAME `funkgeraete` → `lukas2138.github.io`)

## Funktionen

Die ausführliche Bedienungsanleitung steht in der App unter **„Anleitung“** (auf dem Handy „?“) (`anleitung.html`).
**Sie wird bei jeder Änderung der App mit angepasst** (siehe `CLAUDE.md`).

- **Übersicht**: Funkgeräte, fällige Prüftermine, Stand der Programmierung; Anzahl je Typ nach Einheit und nach
  Verlastung; Verteilung (je Einheit und Verlastung die Gerätenamen); fällige Prüftermine. Antippen öffnet die gefilterte
  Geräteliste bzw. das Gerät.
- **Geräte** wie Blatt „Übersicht TZ HRT & Zubehör“: je Lfd.-Nr. Name, Zuordnung Einheit, Aktuelle Verlastung und die Teile
  (Typ, Bezeichnung, SN, ISSI, THWin SaNr., Handsprechgarnitur, nächster Prüftermin). Filter, Suche, Sortierung, Kopie anlegen.
- **Umsetzen** (einzeln oder mehrere auf einmal): neue Einheit/Verlastung mit Datum, durchgeführt von, Bemerkung – Vermerk
  im Verlauf mit vorher/nachher. Direkte Änderung im Gerät wird ebenfalls vermerkt.
- **Programmierung** wie Blatt „Programmierung HRT“: Programmierstände mit Favoriten-Ordnern (Rufgruppe, Modus TMO/DMO),
  Soll-Stand; **Programmierung eintragen** je Gerät (Stand, Datum, von) mit Verlauf; Status Soll-Stand / Abweichend /
  Programmiert / Keine Angabe.
- **Prüftermine**: Status Überfällig / Bald fällig (Vorwarnzeit einstellbar, Vorgabe 30 Tage) / OK je Teil.
- **Typen** (Issue #1): HRT = Handheld Radio Terminal, MRT = Mobile Radio Terminal, MRT-K = Mobile Radio Terminal – Koffer
  zählen als Funkgerät (`GERAETE_TYPEN`, Legende `TYP_LEGENDE` in `src/vorgaben.ts`); Legende in App, PDF und Excel.
- **Einstellungen**: Auswahllisten Zuordnung Einheit, Aktuelle Verlastung, Typ; Vorwarnzeit.
- **Excel einlesen**: bisherige Vorlage (verbundene Lfd.-Nr., „-“, Formeln wie `=G6`, Blatt „Programmierung HRT“) oder von
  der App erzeugte Datei → neuer Bestand.
- **Weitergabe**: PDF-Bericht (A4 quer, mit eingebetteten Daten `tz-funkgeraete.json`, wieder einlesbar), Excel (.xlsx im
  Aufbau der Vorlage plus Blätter „Verlauf“ und „Einstellungen“), App-Datei (`.funkgeraete.json`, vollständig),
  Link (`#b=…`) und QR-Code (mehrteilig `#q=…`, ohne Verlauf), Handy als QR-Scanner für den PC.
- **Zusammenführen** beim Einlesen eines vorhandenen Bestands: je Gerät und Programmierstand gilt die zuletzt geänderte
  Fassung, Verlaufseinträge bleiben erhalten, Löschungen werden übernommen (`src/bestand.ts`).
- **Speicherung**: localStorage mit `navigator.storage.persist()`; zusätzlich optional **Ordner auf dem PC**
  (File System Access API, Chrome/Edge): jeder Bestand wird nach jeder Änderung als App-Datei geschrieben, beim Start und
  beim Zurückkehren in die App wird der Ordner eingelesen und zusammengeführt – auch als gemeinsamer Ordner mehrerer PCs nutzbar.
- Darstellung hell/dunkel, offline-fähig (PWA).

## Aufbau

TypeScript (strict) mit [Vite](https://vite.dev/), Tests mit Vitest. GitHub Actions baut bei jedem Push auf `main`
und veröffentlicht `dist/` auf GitHub Pages (`.github/workflows/pages.yml`). Aufbau, Design und Weitergabe wie
[tz-app-atemschutzprueftermine](https://github.com/lukas2138/tz-app-atemschutzprueftermine).

| Pfad | Inhalt |
|---|---|
| `index.html`, `src/style.css` | Oberfläche (Design wie TZ-App Einsatztagebuch) |
| `anleitung.html` | Anleitung – bei jeder Änderung mitpflegen |
| `src/main.ts` | Bedienung |
| `src/typen.ts`, `src/vorgaben.ts` | Datenmodell, Vorgaben (Auswahllisten der Vorlage) |
| `src/auswertung.ts` | Prüftermin- und Programmierstatus, Zählung, Gruppierung |
| `src/bestand.ts` | Gerät, Umsetzen, Programmieren, Zusammenführen |
| `src/speicher.ts`, `src/ordner.ts` | Browser-Speicher, Ordner auf dem PC |
| `src/codec.ts` | Link/QR-Kodierung, App-Datei |
| `src/pdf.ts`, `src/pdfdaten.ts` | PDF-Bericht; Daten in der PDF (`pdfdaten.ts` gleichlautend wie in den anderen TZ-Apps) |
| `src/excel.ts` | Excel ausgeben und einlesen (exceljs, erst bei Bedarf geladen) |
| `src/qr.ts`, `src/qrleser.ts`, `src/fernscanner.ts` | QR-Code erzeugen/lesen, Handy als Scanner |
| `src/thema.ts` | Darstellung hell/dunkel |

```bash
npm install
npm run dev     # Entwicklung
npm run build   # Typprüfung + Tests + Build nach dist/
```
