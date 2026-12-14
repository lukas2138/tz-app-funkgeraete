# Regeln für Änderungen an tz-app-funkgeraete

## Anleitung immer mitpflegen (verbindlich)

`anleitung.html` beschreibt die Nutzung und alle Möglichkeiten der App. **Bei jeder Änderung** an Funktionen,
Bedienung, Knopf- oder Feldbeschriftungen, Auswertung (Prüftermin- und Programmierstatus), PDF- oder Excel-Ausgabe,
Speicherung (Browser, Ordner), Weitergabe/Einlesen, Grenzen oder Verhalten **wird `anleitung.html` im selben Commit
angepasst**. Die Anleitung darf nie etwas beschreiben, das es nicht (mehr) gibt, und muss jede neue Funktion enthalten.
Danach `README.md` auf Stimmigkeit prüfen. `test/anleitung.test.ts` prüft, dass jeder Knopf und Reiter der App in der
Anleitung vorkommt.

Ausnahme: rein interne Änderungen ohne sichtbare Auswirkung (Refactoring, Tests, Build).

## Weitere Arbeitsweise

- Vom Nutzer im Chat genannte Issues als GitHub-Issue im Repo anlegen und mit `Fixes #n` im Commit schließen.
- Sprache in Oberfläche, Anleitung, Commits und Issues: Deutsch.
- `npm run build` (Typprüfung + Tests + Build) muss vor dem Push durchlaufen.
- Link und QR-Code verwenden die feste Adresse `https://funkgeraete.tz-lehrte.de/` (`src/codec.ts`, `APP_ADRESSE`).
- Grundsätze der App: Inhalte und Spalten nach der Excel-Vorlage „Übersicht_HRT_TZ_2026.xlsx“ (Blätter
  „Übersicht TZ HRT & Zubehör“ und „Programmierung HRT“) – keine eigenen Regeln erfinden. Ergänzt (vom Nutzer so
  entschieden): Programmierstände mit Soll-Stand und Programmierung je Gerät mit Verlauf, Verlauf der Umsetzungen
  (Zuordnung Einheit/Verlastung), Prüftermin-Status mit einstellbarer Vorwarnzeit (Vorgabe 30 Tage).
  Daten bleiben lokal (Browser, optional Ordner auf dem PC). Beim Einlesen wird zusammengeführt, nie überschrieben.
- Datenmodell (`src/typen.ts`): Satz = eine Lfd.-Nr. (Funkgerät mit Zubehör), Teil = eine Zeile der Vorlage. Als Funkgerät
  zählen die Typen HRT, MRT und MRT-K (`GERAETE_TYPEN`, Issue #1), Legende in `TYP_LEGENDE` (`src/vorgaben.ts`).
  Verlaufseinträge werden nie geändert.
- Excel-Ausgabe und -Einlesen nutzen den Aufbau der Vorlage (Spalten über die Kopfzeile erkannt, „-“ = leer,
  verbundene Lfd.-Nr., Formeln wie `=G6` werden aufgelöst). Die Vorlage selbst und echte Geräte-, ISSI- oder
  Rufgruppendaten gehören nicht ins Repo (auch nicht in Tests – dort erfundene Daten aus `test/beispiel.ts`).
- PDFs tragen die Datei `tz-funkgeraete.json` (Format `tz-funkgeraete`, siehe `src/codec.ts`). `src/pdfdaten.ts` ist
  gleichlautend in tz-app-meldung, tz-app-atemschutzueberwachung, tz-app-einsatztagebuch und
  tz-app-atemschutzprueftermine – nicht abweichend ändern.
