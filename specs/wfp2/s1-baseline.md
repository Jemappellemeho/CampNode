# WFP2 S1 – Regressionsbaseline für CampNode

**Stand 25.12.2026.** Ausgangspunkt ist `origin/main` bei `60e7aaf`. Davon wurde lokal `feature/wfp2-analytics` und daraus `feature/wfp2-baseline` abgeleitet. Die S1-Dateien wurden im separaten Baseline-Worktree erstellt. Der ursprüngliche Arbeitsbaum auf `main` enthält bereits vorgemerkte und unversionierte IDE-Dateien.

## Aufbau und Prüfumfang

Der vorhandene Prisma-Check `backend/scripts/checkSubtopicMove.js` setzt einen eigenen Verschiebe-Testkurs voraus. Die Root-Skripte `test.js` und `test2.js` lesen Daten aus. Der Playwright-Lauf unter `scripts/measure/` untersucht die Navigation. Eine automatisierte Regression für Quiz- und Aktivitätsstatistiken gab es auf diesem Stand nicht. S1 verwendet Node-Testläufer, Express, Prisma und die vorhandene Playwright-Version. Es kamen keine Bibliotheken hinzu.

| Datei | Aufgabe |
|---|---|
| `backend/package.json` | Fügt den Befehl `test:wfp2-baseline` hinzu. |
| `backend/tests/wfp2/run.sh` | Startet einen neuen PostgreSQL-16-Container mit pgvector auf einem freien Loopback-Port. Er verwendet ein zufälliges Testpasswort und temporären Speicher. Prisma wendet das unveränderte Schema ausschließlich dort an. Der Container wird beim regulären oder abgefangenen Testende entfernt. |
| `backend/tests/wfp2/fixtures.js` | Legt synthetische Personen, Einschreibungen, Kurse, Themen, Quizfragen und datierte Aktivitäten an. |
| `backend/tests/wfp2/baseline.test.js` | Prüft HTTP-Status, JSON-Antworten und Datenbankzustand über die echten Statistik-, Themen-, Kurs- und Fortschrittsrouten. Der Testserver bindet an Loopback. |
| `backend/tests/wfp2/quiz-player.js` | Startet den bestehenden Vite-Client und prüft Quizabschluss, lokale Markierungen, synchronisierten Fortschritt und Dashboardanzeige in Chrome/Chromium. Der Sitzungsstart wird mit einem synthetischen Testtoken simuliert. Bewertungen und Ergebnisabgaben laufen über die echten Routen. |
| `specs/wfp2/s1-baseline.md` | Hält Sollwerte, Ausführung, Grenzen und KI-Unterstützung fest. |

## Testdaten, Sollwerte und Beobachtungen

Zwei Lehrende führen je einen eigenen Kurs. Anna und Ben sind in Kurs A eingeschrieben, Cara in Kurs B. Kurs A enthält „Logik“ und zwei Unterthemen: „Aussagen“ erbt den Kurs vom Hauptthema, „Beispiel“ trägt zusätzlich eine eigene Kurs-ID. Drei Quizze enthalten jeweils eine Wahr/Falsch-Frage zu drei Punkten und eine Auswahlfrage zu einem Punkt. Sieben fest datierte Aktivitätszeilen enthalten auch globale Besuche, Altdaten außerhalb des Zeitfensters und Aktivität aus Kurs B.

| Prüfung | Beobachteter Sollwert auf dem Ausgangsstand |
|---|---|
| Letztes Ergebnis | Nach 1/4 und 3/4 Punkten derselben Person im selben Quiz existiert eine Zeile mit derselben ID und ursprünglichen Erstellzeit. Die Statistik liefert einen Ergebnisstand mit 75 %. |
| Kurs- und Themenstatistik | Anna und Ben haben am Hauptthema 75 % und 100 %, Anna am geerbten Unterthema 25 %. Der Kurs meldet drei Ergebnisstände, zwei Personen, 2,7 Punkte und 67 % im Mittel. Die Fragentypen, Unterthemenwerte und der leere Statistikblock werden einzeln verglichen. Caras Ergebnis gehört zu Kurs B. |
| Fokuszeit, Streak und tägliche Beteiligung | Mit Referenzzeit 15.01.2026, 12 Uhr UTC, ergeben sich für Anna 3 Minuten und 2 Tage Streak, für Ben 0 Minuten und 2 Tage. In Kurs A ist am 14.01. eine Person aktiv und am 15.01. sind es zwei. Die mittlere Themenzeit beträgt 2 Minuten bei 8 Minuten Schätzwert. |
| Schreibpfad für Aktivität | Ein neuer Besuch mit 0 Sekunden zählt als aktiver Tag, ohne Fokuszeit zu erzeugen. Ein übermittelter Wert von 91 Sekunden bleibt als solcher gespeichert und ergibt 2 gerundete Fokusminuten. |
| Zugriff und API-Vertrag | Fehlende Anmeldung ergibt 401. Eingeschriebene Studierende und die fremde Kursleitung erhalten für die Lehrendenstatistik 403. Einschreibung und Kursleitung erlauben den Zugriff auf das geerbte Quiz mit rollengerechter Fragenausgabe. Eine widersprüchliche Quiz-/Themenzuordnung ergibt 400. Die Tests vergleichen auch die Erfolgsantworten sowie die Feldstruktur der Statistik. |
| Quizplayer und Fortschritt | Normaler Abschluss mit 1/4 markiert das Quiz lokal. Im Skip-Modus reicht 1/4 nicht. Bei 3/4 werden die vom Backend gelieferten Themen lokal und serverseitig abgeschlossen. Das Dashboard zeigt danach 2 von 3 Themen, also 67 %. |

**Bestehende Abweichung.** Beim Skip fehlen im geprüften Themenbaum die Unterthemen ohne eigene Kurs-ID. `getTopicTree` in `backend/src/controllers/topicController.js` sucht die Kinder über deren direkte Kurs-ID. Die bestehende Kursstatistik berücksichtigt dagegen auch die Zuordnung über das Hauptthema. Die Erfolgsmeldung im Quizplayer bezeichnet alle verschachtelten Themen als abgeschlossen. Der Test hält das beobachtete Ergebnis fest. Die Behebung liegt außerhalb des WFP2.

**Weitere Grenze.** Die Ergebnisroute übernimmt im Bestand den vom Quizplayer gemeldeten Punktestand. Die Tests belegen das Verhalten bei regulären Abgaben und die geprüften Zugriffsregeln. Eine umfassende Prüfung sämtlicher Rollen- und Schreibpfade oder des Login-/Refresh-Flows ist damit nicht erfolgt.

## Ausführung und Ergebnis

Voraussetzungen sind Docker mit laufender Engine, Node.js (geprüft mit 22.16.0), npm und Chrome oder Playwright-Chromium. Befehle im Stamm des Baseline-Worktrees ausführen. Die Abhängigkeiten anhand der vorhandenen Lockfiles installieren:

```sh
npm ci --prefix backend
npm ci --prefix client
npm ci --prefix scripts/measure
```

Mit installiertem Google Chrome lautet der Testbefehl:

```sh
WFP2_BROWSER_CHANNEL=chrome npm run test:wfp2-baseline --prefix backend
```

Für Playwright-Chromium einmal den passenden Browser installieren und den Lauf ohne Kanalangabe starten:

```sh
(cd scripts/measure && npx playwright install chromium)
npm run test:wfp2-baseline --prefix backend
```

Es werden keine CampNode-Zugangsdaten oder Datenbank-URLs benötigt. Der Starter setzt `DATABASE_URL` und `DIRECT_URL` für seinen Prozess. Jeder Aufruf erzeugt eine neue Testdatenbank. `docker compose up`, ein laufender CampNode-Server und der vorhandene Testkurs sind dafür entbehrlich.

**Testergebnis vom 25.12.2026.** Node 22.16.0, Prisma 6.4.1, PostgreSQL 16, Playwright 1.65.1 und Google Chrome 159. Der Node-Testläufer meldet 12 bestandene, 0 fehlgeschlagene und 0 übersprungene Tests. Das sind acht API-/Datenbankfälle, drei Browserfälle und deren mitgezählter übergeordneter Test. Die bestehenden Verschiebe- und Navigationschecks wurden bei S1 nur untersucht. Beim Interpretieren der Ergebnisse ist die fachliche Abweichung beim Skip zu berücksichtigen.

## Anforderungen und KI-Einsatz

Das S1-Abnahmekriterium „automatisierte Baseline für das Bestandsverhalten“ ist erfüllt. **FR-W08** erhält überprüfbare Referenzwerte für die vorhandenen Statistiken, **FR-W09** ausführbare Tests für die heutige Erfassung und Speicherung. **FR-W07** wird durch einen synthetischen Bestand für spätere Migrationsvergleiche vorbereitet. **NFR-W03** und **NFR-W04** sind hinsichtlich der konkret geprüften Verträge und Zugriffsregeln teilweise abgedeckt. Dieser Bericht und die Startanleitung liefern den S1-Anteil an **NFR-W05**. Der Nachweis nach einer Schemaänderung sowie Tests für neue WFP2-Logik stehen aus. Die kleine Fixture ersetzt auch nicht den späteren Datengenerator aus FR-W10/NFR-W06.

Codex untersuchte Git, Testwerkzeuge, Prisma-Schema, Routen und Frontend-Aufrufer, formulierte die synthetischen Fälle und erzeugte Testcode und Bericht. Zur Kontrolle wurden die erwarteten Punkt-, Zeit- und Fortschrittswerte aus den festen Eingaben bestimmt und mit HTTP-Antworten, Datenbankzeilen und sichtbaren Browserergebnissen verglichen. Fachliche Rückschlüsse aus dem Skip-Befund bleiben der Projektverantwortlichen vorbehalten. Für S4 ist die heutige Ein-Zeilen-Erwartung gezielt durch einen Historientest abzulösen. Die 75-%-Erwartung der Bestandsstatistik bleibt dabei ein separater Kompatibilitätsmaßstab.
