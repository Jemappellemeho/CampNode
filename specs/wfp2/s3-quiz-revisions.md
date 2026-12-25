# S3 · Quizrevisionen in CampNode

**Stand 25.12.2026.** S3 führt die Versionsgeschichte der Quizfragen im Backend. Der lokale Branch `feature/wfp2-quiz-revisions` baut auf dem freigegebenen S2-Commit `4a25aa4` auf. Dieser Commit liegt bereits per Fast-Forward auf `feature/wfp2-analytics`. Die vorläufigen SQL-Entwürfe liegen weiterhin unter `backend/prisma/migration-drafts/wfp2/`. S3 benötigt das S2-Schema und führt keine eigene Migration ein.

## Was beim Speichern geschieht

| Vorgang | Wirkung |
|---|---|
| Quiz manuell anlegen, beim ersten Abruf automatisch erzeugen oder KI-Ergebnis direkt speichern | Quiz und Revision 1 entstehen gemeinsam. Ein KI-Entwurf zur Vorschau wird erst mit „Save Changes“ veröffentlicht. |
| Fragen hinzufügen, löschen, umsortieren oder inhaltlich ändern | Eine Revision pro Speichervorgang. Das umfasst Fragentyp, Text, Optionen und deren Reihenfolge, Lösungen, Hinweise, Erklärungen und Bewertungseinstellungen einschließlich Teilpunkten. |
| Quiz unverändert speichern oder nur eine Notiz eingeben | Die bisherige Revision behält ihre Nummer und Notiz. Es entsteht kein eigener Notizeintrag. |
| Nur Darstellung oder technische Herkunft ändern | Die aktuelle Fragenstruktur kann die Änderung übernehmen. Der fachliche Stand der Revision bleibt gültig. |
| Inhaltlich verändertes Quiz vollständig neu generieren | Der neue Fragensatz erhält durchgängig neue IDs. Auch gleichlautende Einzelfragen gelten bei einer vollständigen Neugenerierung als neu. Bei identischem geordnetem Gesamtinhalt bleiben IDs und Revisionsnummer bestehen. |

Eine Revision enthält einen vollständigen JSON-Snapshot zum Speicherzeitpunkt, ihre Nummer, den Erstellungszeitpunkt und optional `changeNote`. Der Service fügt Revisionen ausschließlich an. Er vergleicht Inhalte unabhängig von der Schlüsselreihenfolge in JSON-Objekten. Die Reihenfolge von Fragen und Antworten zählt. Fragenfelder für Darstellung (`style`, `className`, `theme`, `color`) und die Generator-Herkunft `_source` bleiben beim Vergleich außen vor. So erzeugt insbesondere ein neuer KI-Zeitstempel keine neue Revision. Fehlende Standardwerte für Punkte und Erklärung entsprechen 1 und leerem Text. Ein fehlender Teilpunkteschwellwert entspricht bei den Typen außer `reorder` dem Standard 1. Bei `reorder` hängt der Standard von der Aufgabenlänge ab. Bei offenen Antworten wird der Standardmodus mit der bestehenden Bewertungsfunktion bestimmt. Weitere Fragenfelder werden grundsätzlich verglichen. Eine Quizbezeichnung gehört im bestehenden Modell nicht zum Fragen-JSON.

Bei einer neuen Revision schreibt der Service denselben Fragenstand in `QuizRevision.questions` und `Quiz.questions` und setzt `Quiz.currentRevisionId` innerhalb einer Prisma-Transaktion. Nach einer späteren rein visuellen Änderung können sich die beiden JSON-Darstellungen visuell unterscheiden. Der historische Snapshot bleibt exakt lesbar. Neue bzw. geänderte Punktewerte werden auf höchstens zwei Dezimalstellen geprüft. Bereits gespeicherte Gewichte werden beim Initialisieren unverändert übernommen.

## Fragenidentität und parallele Bearbeitung

- Neue Fragen erhalten serverseitig eine UUID in `questionId`. Der Editor sendet bei manuellen Bearbeitungen die vorhandenen IDs zurück. Für eine neu eingefügte Frage lässt er die ID weg. Diese Regel funktioniert auch dann, wenn eine Lehrperson eine Frage löscht und anschließend eine gleichlautende neue Frage einfügt.
- Beide bestehenden PUT-Routen akzeptieren optional `expectedRevisionId` und `identitiesProvided: true`. Der Editor sendet beides und bei einem vollständig generierten Entwurf zusätzlich `regenerated: true`. Die Änderungsnotiz ist auf POST und PUT optional. Das Feld „Change note (optional)“ steht unter den Fragen. Leerzeichen am Rand werden entfernt, eine leere Notiz wird als `null` gespeichert.
- Ältere Clients dürfen Fragen ohne ID senden. Bei identischer Liste bleibt die Zuordnung bestehen. Sonst ordnet der Service eindeutige Treffer anhand des vollständigen Frageninhalts, dann anhand des Fragetextes zu. Bleiben genau eine bisherige und eine eingehende Frage übrig, wird sie als Bearbeitung behandelt. Bleiben ausschließlich neue oder entfernte Fragen übrig, sind dies Einfügungen bzw. Löschungen. Bei mehreren möglichen Zuordnungen greift die freigegebene Entscheidung **HTTP 409**. Die Lehrperson kann den aktuellen Stand mit IDs laden, ihre Änderungen zuordnen und erneut speichern. Unbekannte oder doppelt gesendete IDs werden ebenfalls abgewiesen.
- PostgreSQL sperrt beim Bearbeiten die Quizzeile mit `FOR UPDATE`. Unter dieser Sperre liest der Service den tatsächlichen Stand, prüft die erwartete Revision und vergibt die nächste Nummer. Die S2-Eindeutigkeit auf Quiz und Revisionsnummer sichert den Wert zusätzlich. Bei zwei Bearbeitungen derselben Ausgangsrevision gewinnt eine Speicherung. Die zweite erhält 409. Der Editor hält die Eingaben offen und lädt den Kurs im Hintergrund neu. Nach Schließen und erneutem Öffnen zeigt er den aktuellen Stand. Ein automatisches Zusammenführen von Texten erfolgt nicht.
- Ohne `expectedRevisionId` bleiben bestehende API-Clients schreibfähig. Ihre gültigen Änderungen werden nacheinander als vollständige Stände gespeichert. Eine Sperre kann bei diesen Clients nicht erkennen, wie lange die geladene Vorlage bereits veraltet war. Die zuletzt verarbeitete Änderung bestimmt dann die aktuelle Ansicht, die Zwischenstände bleiben erhalten.
- Beim erstmaligen Anlegen sperrt der Service die Themenzeile. Parallele automatische Abrufe erzeugen so nur ein Quiz. Der Editor kann beim Erstanlegen mit `expectEmptyTopic: true` die leere Quizliste voraussetzen. Das bisherige POST erlaubt weiterhin das bewusste Anlegen weiterer Quizze. KI-Aufrufe laufen außerhalb der Transaktion. Vor Veröffentlichung wird überprüft, ob Quiz und Revision noch dem Ausgangsstand entsprechen.

## Vorhandene Quizze und Ergebnisse

Eine Lehransicht liefert für Fragen eines noch unversionierten Quiz eine deterministische ID aus Quiz-ID und ursprünglichem Platz, beispielsweise `legacy:<quizId>:2`. Das Lesen erzeugt keine Datenbankeinträge. Dieselbe ID wird beim Initialisieren gespeichert und bleibt danach auch beim Verschieben erhalten. Die ursprüngliche Position bezeichnet ausschließlich den ersten belegten Stand. Frühere Bearbeitungen lassen sich daraus nicht ableiten.

Beim ersten Speichern eines Altquiz sichert der Service zuerst den vorhandenen Stand als Revision 1. Hat sich der Inhalt verändert, erhält die Bearbeitung Revision 2 und die zugehörige Notiz. Alternativ kann das Team nach der gemeinsamen Umstellung aller schreibenden Backend-Instanzen vorhandene Quizze gesammelt initialisieren. `backend/scripts/initializeQuizRevisions.js` zählt ohne Argumente nur die ausstehenden Quizze. Mit `--apply` verarbeitet es diese in kleinen Gruppen und je Quiz in einer gesperrten Transaktion. Ein erneuter Lauf überspringt fertige Quizze. In S3 wurde der Befehl ausschließlich im Testcontainer ausgeführt. Vorhandene `QuizResult`-Zeilen behalten auch nach der Initialisierung ihre bisherigen Daten und ihren bisherigen Revisionsbezug.

## Geänderte Dateien

| Dateien | Aufgabe |
|---|---|
| `backend/src/services/quizRevisionService.js` (neu) | Vergleich, Fragen-IDs, Schreibtransaktionen, Konfliktbehandlung und Initialisierung eines Quiz |
| `backend/src/controllers/quizController.js`, `topicController.js`, `courseController.js` im selben Verzeichnis | Beide manuellen Schreibwege, automatische Anlage und KI-Schreibwege anbinden. Vorhandene Quizze in Lehransichten mit bearbeitbaren IDs liefern. |
| `backend/src/services/quizGrading.js` | Zwei vorhandene Hilfsfunktionen für den Vergleich impliziter Bewertungsstandards exportiert. Die Bewertungsberechnung bleibt dieselbe. |
| `backend/scripts/initializeQuizRevisions.js` (neu) | Kontrollierter, wiederholbarer Einstieg für vorhandene Quizze |
| `client/src/pages/CourseManager.tsx`, `client/src/pages/courseManager/useCourseManagerQuiz.ts`, `QuizEditorModal.tsx` im selben Unterverzeichnis | Optionales Notizfeld, Weitergabe von Fragen-IDs und Ausgangsrevision, Behandlung von Konflikten. Fehlende JSON-Eigenschaften werden beim unveränderten Speichern im Editor bewahrt. |
| `backend/tests/wfp2/quiz-revisions.test.js`, `browser.js` (beide neu), `quiz-player.js` im selben Verzeichnis | Neue Integrations- und Editortests. Der Browseraufbau des S1-Quizplayers wird gemeinsam verwendet. Seine fachlichen Erwartungen bleiben bestehen. |
| `backend/tests/wfp2/run.sh`, `backend/package.json` | Gemeinsamer Testbefehl für S2, S1 und S3 |
| `specs/wfp2/s3-quiz-revisions.md` (neu) | Umsetzungsbericht, Anforderungszuordnung und Testnachweis |

## Anforderungen und Grenzen

| Anforderung | Stand nach S3 |
|---|---|
| FR-W11 | Für die Erstellung einer Revision vollständig erfüllt, einschließlich optionaler Eingabe durch Lehrende im Editor. |
| FR-W03 | Fragenidentität und Revisionierung umgesetzt. Die Bindung eines Versuchs an die beim Start verwendete Revision folgt mit S4. |
| FR-W07, FR-W08, NFR-W03 | Kompatibilität für die getesteten Bestandsresultate, Statistiken, Quizplayer- und Migrationsfälle bestätigt. Der Nachweis bezieht sich auf synthetische Bestände. |
| FR-W09, NFR-W01, NFR-W04 | Der S3-Anteil ist durch HTTP-, Datenbank- und Browsertests abgedeckt. Sperren, atomare Veröffentlichung, unveränderte frühere Snapshots sowie vorhandene Rollenprüfungen sind geprüft. Der Schutz historischer Versuche bei Löschungen gehört zur späteren gemeinsamen Umstellung. |
| NFR-W05, NFR-W07 | Für S3 sind Schnittstellen, Felder, Vergleichsregeln, Grenzen und Testablauf dokumentiert. |

**Abstimmung im Team.** Vor der Bestandsinitialisierung müssen alle schreibenden Backend-Instanzen den Service verwenden. Weitere Editoren sollten Fragen-IDs und Ausgangsrevision übernehmen. Neue reine Darstellungsfelder im Fragen-JSON sind beim Vergleich ausdrücklich zu kennzeichnen. Die bestehenden Schreibrechte und Leseprojektionen wurden beibehalten. Der Quizplayer filtert Lösungen für Studierende. Die ältere allgemeine Quizlisten-Route hat bereits in S2 einen anderen Lesevertrag. S3 liefert dort weder zusätzliche Lösungsschlüssel noch Revisionssnapshots oder Notizen. Der Schutz der Snapshots gilt für Anwendungsschreibpfade. Direkter administrativer SQL-Zugriff und bestehende Löschkaskaden sind davon getrennt.

Die historische Ergebnisablage, die Bewertung laufender Versuche anhand der Startrevision und das spätere Löschen bei vorhandenen Versuchen benötigen die Folgearbeiten. Dazu gehört auch die in S2 dokumentierte Grenze des Integer-Altfelds `QuizResult.totalQuestions` bei gebrochenen Maximalpunktzahlen. Die Auswertung von Änderungsnotizen im Dashboard gehört zur Bachelorarbeit.

## Testnachweis

Ausgeführt im S3-Worktree mit Node.js 22.16.0, Docker, PostgreSQL 16 mit pgvector und lokalem Chrome. Der Runner startete einen eigenen Container mit temporärem Datenverzeichnis, zufälligem Passwort und freiem Loopback-Port. Er setzte beide Prisma-URLs auf Testziele. Der Container wurde nach dem Lauf entfernt. Lehrende, Lernende, Kurs, Themen, Fragen, Altresultat und Zugangstokens waren synthetisch. Für die KI-Tests wurden Textquelle, Generatorantworten und RAG-Anbindung kontrolliert. Der Konkurrenztest für eine langsame Generierung wartete gezielt auf die zwischenzeitliche manuelle Speicherung.

| Ausgeführte Prüfung | Ergebnis |
|---|---|
| S2 · Leere Datenbank, befüllter Vorbestand, erneutes Deployment, bisherige Schreibvorgänge, Aktivitätsarten und Relationen | 6/6 bestanden |
| S1 · Bestandsstatistiken, Zugriff, Ergebnis- und Fortschrittsspeicherung einschließlich der drei Quizplayer-Szenarien in Chrome | 12/12 bestanden |
| S3 · Erstanlage, beide manuellen PUT-Routen, fachliche Änderungen, visuelle Änderungen, unveränderte und teilweise ID-lose Eingaben, Konflikt und erneutes Laden, Einfügen/Entfernen, ungültige IDs und Gewichte, Konflikte zwischen zwei Lehrenden, automatische Anlage, KI-Entwurf und direkte Generierung, Rollen, Initialisierung und Altresultat | Durch die S3-Suite geprüft |
| S3 · Echter Kurseditor in Chrome, Notiz ohne Inhaltsänderung, danach inhaltliche Änderung mit gespeicherter Notiz und unveränderter zweiter Frage | Zusammen mit den S3-Integrationsfällen **13/13 bestanden** |
| Produktionsbuild des Clients mit TypeScript und Vite | Erfolgreich. Vite meldete die Bundlegröße und veraltete Browserslist-Daten. |

Der Node-Testreport zählt Eltern- und Untertests. Insgesamt meldeten die drei Suiten **31 bestanden, 0 fehlgeschlagen, 0 übersprungen**. Die Regressionserwartungen aus S1 und S2 blieben erhalten. Der in S1 beschriebene Unterschied zwischen Quiz-Skip und Themenfortschritt ist weiterhin dokumentiert.

**Selbst ausführen.** Docker starten und im Stamm des S3-Worktrees die folgenden Befehle verwenden. Die drei Installationen sind nur bei fehlenden Abhängigkeiten nötig.

```sh
npm ci --prefix backend
npm ci --prefix client
npm ci --prefix scripts/measure
WFP2_BROWSER_CHANNEL=chrome npm run test:wfp2-revisions --prefix backend
npm run build --prefix client
```

Der Testbefehl deckt auch die Bestandsinitialisierung ab. Ein separater Aufruf des Initialisierungsskripts gegen eine lokale Entwicklerdatenbank ist für die Prüfung entbehrlich. Bei Verwendung des von Playwright installierten Chromium kann `WFP2_BROWSER_CHANNEL=chrome` entfallen.

**KI-Einsatz.** Codex hat die bestehenden Schreibpfade untersucht, den Revisionsservice und die Editoranbindung umgesetzt, synthetische Integrations- und Browsertests erstellt sowie die isolierten Testläufe und den Build ausgeführt. Die fachliche Entscheidung zum mehrdeutigen ID-losen Speichern traf die Projektverantwortliche. Der S3-Arbeitsstand liegt zur Prüfung ohne Commit vor.
