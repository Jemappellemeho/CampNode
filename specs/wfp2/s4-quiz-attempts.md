# S4 · Historische Quizversuche

**Abnahmebeispiel.** Dieselbe Person schließt dasselbe Quiz zuerst mit 1 von 4 und anschließend mit 3 von 4 Punkten ab. Beide Ergebniszeilen bleiben mit verschiedenen Versuchs-IDs erhalten. Die bestehende Kursstatistik zählt **einen** Ergebnisstand, zeigt **3 Punkte** und **75 %**. Ihr bisheriges Feld `attempts` zählt weiterhin die berücksichtigten letzten Stände je Person und Quiz.

Der Arbeitsstand liegt auf `feature/wfp2-quiz-attempts`. Ausgangspunkt ist der lokale Integrationsbranch nach dem Fast-Forward auf den S3-Commit `49b0c83`. Aus S7 ist die Auswahl der letzten Ergebnisse für die bestehende Kursstatistik enthalten. [Bearbeitbares Sequenzdiagramm für Start, Bewertung, Abgabe und Kursstatistik](s4-quiz-attempts.drawio)

## Vom Start zur Kursstatistik

1. **Start.** Der Quizplayer ruft `POST /api/topics/quizzes/topic/:topicId/attempts` mit der bestehenden Anmeldung auf. Für den Skip-Modus bleibt `?scope=tree` verfügbar. Der Einstieg verwendet die vorhandene Themenauflösung und bei fehlendem Quiz dessen automatische Erzeugung. Ein noch unversioniertes Altquiz erhält über den S3-Dienst seine erste belegte Revision. Die Spielerfragen und der serverseitige Versuch beziehen sich auf denselben Snapshot. Ein späterer Edit kann zwischen Startantwort und erster Frage keine andere Bewertungsgrundlage einschieben.
2. **Offener Versuch.** Das freigegebene Modell `OpenQuizAttempt` speichert die UUID, Person, Quiz, Revision, Startzeit, letzten serverseitigen Aktivitätszeitpunkt und bestätigte Fragenbewertungen. Ein zusammengesetzter Fremdschlüssel bindet die Revision an das richtige Quiz. Der Start liefert HTTP 201 mit der bisherigen Quizstruktur, `attemptId` und `maxPoints`. Die Teilnehmeransicht filtert Lösungen und Erklärungen vor der Übertragung. Die vorhandene GET-Route bleibt für die Vorschau verfügbar.
3. **Antwort prüfen.** `POST /api/topics/quizzes/:quizId/grade` erhält Versuchs-ID, Fragenindex und Antwort. Der Dienst prüft Person, Quiz, aktuellen Kurszugang, Index und Antwortformat. Er verwendet `gradeQuestion` mit der beim Start gebundenen Revision. Darum kann die erste Frage eines laufenden Versuchs an ihrem ursprünglichen Index bewertet werden, selbst wenn die Lehrperson Fragen ändert oder umsortiert. Der Player erhält wie bisher das Feedback zur beantworteten Frage. Gespeichert werden stabile Fragen-ID, Korrektheit, Teilbewertung und erreichte Punkte. Freitextantworten und Lösungstexte werden im offenen Versuch nicht abgelegt.
4. **Erste Bewertung festhalten.** Eine PostgreSQL-Zeilensperre serialisiert konkurrierende Schreibvorgänge für denselben Versuch. Eine wiederholte Antwortabfrage liefert die erste bestätigte Bewertung. Das verhindert nachträgliche Verbesserungen desselben Versuchs nach der Lösungsanzeige und erlaubt Wiederholungen nach Netzfehlern. Unterschiedliche Versuche können unabhängig voneinander laufen. Die Datenbank hält den Stand auch über einen Backend-Neustart hinweg. Bei einer konkurrierenden Transaktion wird eine veraltete Datenbanksicht intern begrenzt oft erneut geladen.
5. **Abschluss.** `POST /api/statistics/quiz-result` erhält `attemptId`, `quizId` und `topicId`. Der Server prüft erneut den Zugang und verlangt zu jeder Frage der Startrevision eine bestätigte Bewertung. Er summiert die vergebenen Punkte und ermittelt das Maximum aus den Fragegewichten. Eventuell zusätzlich gesendete Client-Summen, Fragenstatistiken oder Kontextangaben bestimmen das Ergebnis nicht. Im historischen `questionStats` stehen in Revisionsreihenfolge `questionId`, `type`, `correct` und `pointsEarned`.
6. **Atomar speichern.** Der Server verwendet die Versuchs-ID als `QuizResult.id` und schreibt `ATTEMPT`, Person, Quiz, Startrevision, konkretes Thema, Kurs und Hauptthema zum Abgabezeitpunkt, `score`, `maxPoints`, Fragenstatistiken und `recordedAt`. Bei einem Unterthema wird der Kurs bei Bedarf über die Eltern ermittelt. Ein kursloses Thema behält einen leeren Kursbezug. In derselben Transaktion wird der offene Versuch entfernt. Parallele oder spätere Wiederholungen einer berechtigten Abgabe bestätigen die vorhandene Zeile mit HTTP 201 und `{"success":true}`. Der aktuelle Player fordert mit `includeScore: true` zusätzlich den gespeicherten `score` an. Er verwendet ihn für Endanzeige und Skip-Schwelle. Das verhindert abweichende Rundungen im Browser. Zeitstempel, Punkte und Zuordnungen des bestätigten Ergebnisses bleiben erhalten.
7. **Statistik und Fortschritt.** Der bisherige Kursendpunkt wählt per PostgreSQL `DISTINCT ON` global den letzten Datensatz je Person und Quiz aus. Höheres `recordedAt` gewinnt, bei gleichem Zeitstempel die höhere eindeutige Datenbanksequenz `recordOrder`. Erst danach greifen Kursfilter und bestehende Aggregation. Die aktuelle Kursansicht folgt weiter dem aktuellen Themenbaum. Die historischen Kontextfelder stehen getrennt für spätere Auswertungen bereit. `recordOrder` bleibt intern und gelangt als Prisma-`BigInt` in keine JSON-Antwort. Der Player zeigt das Endergebnis und setzt die bisherigen Fortschrittsmerker nach Bestätigung der Abgabe. Bei einem Netzwerkfehler kann die Lehr- oder Lernperson den betroffenen Schritt erneut auslösen.

## Migration, Altclients und gemeinsame Einführung

Die geprüfte Reihenfolge umfasst den vorläufigen Ausgangsentwurf `000_provisional_baseline`, die additive S2-Erweiterung `001_wfp2_expand`, die historischen Versuche aus `002_wfp2_quiz_attempts` und die Aufbewahrungsfrist aus `003_wfp2_open_attempt_retention`. Alle vier liegen außerhalb des automatischen Deploymentverzeichnisses. Die S4-SQL läuft in einer Transaktion und sperrt die Ergebnistabelle für die Umstellung.

| Daten | Behandlung in S4 |
|---|---|
| Bestehender letzter Stand | `LEGACY_LAST`, dieselbe ID und unveränderte Leistungsdaten, Fragenstatistiken, `createdAt` und `updatedAt`. `recordedAt` übernimmt `updatedAt`, `maxPoints` den früheren Nenner `totalQuestions`. Unbekannte Revisionen, frühere Kurs-/Hauptthemenzuordnungen und Fragen-IDs bleiben unbekannt. |
| Neuer abgeschlossener Versuch | Eine Zeile je Versuchs-ID. Die Eindeutigkeit auf Person und Quiz entfällt. Der Leistungsteiler heißt wie im Exposé `maxPoints` und unterstützt gebrochene Werte. Das frühere Integer-Feld bleibt als nullable Bestandsspalte erhalten, damit originale Werte direkt vergleichbar bleiben. Neue Versuche befüllen es nicht. |
| Offener Versuch | Separater Arbeitsstand ohne Auswirkung auf Statistiken. Erst der Abschluss erzeugt ein Ergebnis. Das zusätzliche Modell erlaubt es, eine bereits aufgelöste Frage über mehrere HTTP-Anfragen und Backend-Instanzen hinweg an die erste bestätigte Bewertung zu binden. |
| Älterer Client | Lesen und Vorschau funktionieren weiter. Eine alte Registerkarte ohne nachweisbaren Start erhält beim Bewerten oder Speichern eines ansonsten gültigen Versuchs HTTP 409. CampNode neu laden und das Quiz erneut beginnen. Ein alter Client kann seine eigenen bisherigen Fehleranzeigen bzw. lokalen Fortschrittsmerker verwenden. Auf dem Server entsteht daraus kein historisches Ergebnis. |

Vor dem gemeinsamen Rollout muss das Team die tatsächliche Prisma-Historie prüfen und Ergebnis-Writer, Schema und Statistikleser koordiniert umstellen. Ein alter laufender Backend-Writer stützt sein Upsert noch auf den wegfallenden Index. Ein bloßer Austausch des Frontends genügt deshalb nicht. Die Tests haben weder eine gemeinsame Datenbank noch deren Migrationsmetadaten angesprochen.

## Löschkonflikt und weitere Grenzen

Die Projektverantwortliche hat freigegeben, die bisherigen Löschpfade beizubehalten. **Beim Löschen eines Quiz können seine Revisionen und abgeschlossenen Ergebnisse weiterhin verschwinden.** Der Test mit einem synthetischen Quiz bestätigt, dass auch dessen offener Versuch entfernt wird. Ein solcher Versuch kann anschließend nicht abgeschlossen werden. Beim Kurslöschen können bestehende Pfade mehrere Quizze löschen. Die bestehenden Löschregeln für Benutzerkonten gelten weiter.

Für die Teamentscheidung stehen zwei Varianten offen. Mit den bisherigen Kaskaden bleibt die bisherige Bedienung erhalten, einschließlich des möglichen Historienverlusts. Eine gesondert freizugebende Löschprüfung könnte das Löschen bei offenen oder abgeschlossenen Versuchen abweisen und Quizze ohne betroffene Versuche weiter freigeben. Sie müsste auch indirekte Löschungen und parallele Starts berücksichtigen. S4 führt keine Archivierung ein.

### Aufbewahrung offener Versuche

Die Frist beträgt standardmäßig **sieben volle Tage**. `QUIZ_ATTEMPT_RETENTION_DAYS` setzt sie in ganzen positiven Tagen. Für Compose steht die Einstellung in der Projektvorlage `.env.example`, beim direkten Backend-Start in `backend/.env.example`. Eine Änderung wird beim nächsten Start des Backends mit der neuen Konfiguration wirksam. Alle parallel betriebenen Backend-Instanzen sollten denselben Wert und synchronisierte Uhren verwenden.

| Ereignis | Wirkung |
|---|---|
| Erfolgreicher Quizstart | Innerhalb der Starttransaktion löscht der Dienst alle offenen Versuche mit `lastActivityAt` am oder vor dem Stichtag und legt den neuen Versuch an. Der Index auf `lastActivityAt` unterstützt die Suche. |
| Erfolgreiche Einzelbewertung oder berechtigte erneute Abfrage einer bestätigten Bewertung | Setzt `lastActivityAt` auf die aktuelle Serverzeit. Auch bei einer Wiederholung bleibt die erste Bewertung verbindlich. Bloßes Offenlassen der Seite, Tippen vor dem Absenden und abgewiesene Anfragen verlängern die Frist nicht. |
| Bewertung oder Abschluss nach Ablauf | Der Dienst prüft den adressierten Versuch unter Zeilensperre. Er entfernt den abgelaufenen offenen Datensatz und bestätigt die Löschung in der Datenbank, bevor er HTTP 409 mit dem Hinweis auf einen Neustart zurückgibt. Es entsteht kein Ergebnis. |
| Keine weiteren Quizaufrufe | Abgelaufene Zeilen können physisch bis zum nächsten erfolgreichen Start oder zum nächsten passenden Zugriff liegen bleiben. Es läuft kein zeitgesteuerter Hintergrundprozess. |
| Wiederholung eines bestätigten Abschlusses | Das vorhandene Ergebnis wird anhand derselben Versuchs-ID bestätigt. Die Frist gilt ausschließlich für offene Versuche. |

Für offene Altversuche vor Migration 003 war die letzte Antwortzeit unbekannt. Die Migration lässt ihnen ab ihrer Anwendung eine volle Frist, erhält die ursprüngliche Startzeit und sämtliche bestätigten Ergebnisse. Ein Neuladen des Players beginnt weiterhin einen neuen Versuch.

### Punkte bei alten Fragegewichten

Für neue Abschlüsse begrenzt der Dienst die gerundeten Einzelpunkte auf das jeweilige unveränderte Fragegewicht. Das gilt auch beim Wiederabruf und bei der Übernahme einer bereits bestätigten Einzelbewertung aus einem noch offenen Vorversionsversuch. Centgenaue Summen werden nach Möglichkeit in ganzen Cent gebildet. Bei feineren Altgewichten bleibt deren Genauigkeit erhalten. Vor dem Einfügen gilt zusätzlich `score ≤ maxPoints` für die Gesamtsumme. Teilpunktregeln und die bisherige Rundung unterhalb der Obergrenze gelten weiter.

Der reproduzierte Grenzfall ergibt nun **2,125 von 2,125 Punkten (100 %)**. Eine Teilantwort bei 2,75 möglichen Punkten liefert weiterhin 1,38 Punkte. Ein bereits abgeschlossenes historisches Ergebnis mit 2,13 von 2,125 Punkten bleibt auch bei erneuter Bestätigung unverändert. Eine historische Statistik kann daher weiterhin einen früher gespeicherten Überhang enthalten.

### Prüfung der Lösungen vor der Beantwortung

**Korrektur der älteren Quizliste.** Der vorhandene GET-Listenendpunkt prüft jetzt die Kurszuordnung einschließlich geerbter Zuordnung und den Kurszugang in derselben Datenbanksicht wie die Quizabfrage. Eingeschriebene Studierende erhalten dieselbe Fragenprojektion wie im Player. Die zuständige Kursleitung erhält weiterhin die Editoransicht mit Fragen-IDs und Bewertungsgrundlagen. Bei kurslosen Themen bleibt die bisherige Anmeldung maßgeblich; die Studierendenansicht wird auch dort gefiltert. Für fehlende Themen bleibt das leere Array erhalten.

Beim regulären Quizstart und der Themenvorschau filtert `sanitizeQuestionsForStudent` die für die fünf unterstützten Fragetypen bekannten Lösungsfelder und Erklärungen. Die Kursdetailansicht liefert eingeschriebenen Studierenden nur Quizmetadaten. Die vollständige Kursleitungsansicht dient der Bearbeitung. Die Einzelbewertung löst im normalen Ablauf die jeweils beantwortete Frage auf. Der Test für Start und Themenvorschau prüft die studentische Antwortstruktur für alle fünf Typen. Der Filter entfernt bekannte Felder; neue Editorfelder mit Lösungsinformationen müssten ausdrücklich berücksichtigt werden.

**Abhängigkeiten.** Die Suche in den versionierten Anwendungen und Skripten ergab keinen produktiven Leser der alten Liste. Zwei S3-Tests laden darüber die Lehransicht für die Bearbeitung. Beide bleiben Teil des Testlaufs. Für externe Clients sind der Listenpfad und das Arrayformat kompatibel. Zugänge ohne Kursberechtigung erhalten HTTP 403. Die Korrektur betrifft den Listenleser in `backend/src/controllers/quizController.js`, die Kontextauflösung in `backend/src/utils/courseAccess.js` und die HTTP-Regression in `backend/tests/wfp2/quiz-attempts.test.js`.

## Änderungen und Anforderungen

| Dateien | Inhalt |
|---|---|
| `backend/prisma/schema.prisma`, `backend/prisma/migration-drafts/wfp2/002_wfp2_quiz_attempts/migration.sql` | Offene Versuche, historische Ergebnisse, Backfill und Sortierindex |
| `.env.example`, `backend/.env.example`, `docker-compose.yml`, `backend/prisma/migration-drafts/wfp2/003_wfp2_open_attempt_retention/migration.sql` | Frist konfigurieren und indizierten Aktivitätszeitpunkt für offene Versuche ergänzen |
| `backend/src/services/quizAttemptService.js` | Start, Identitäts- und Zugangsprüfung, Revisionsbindung, erste Bewertung, Abgabekontext und idempotenter Abschluss |
| `backend/src/services/quizGrading.js`, `backend/src/utils/courseAccess.js` | Gerundete Punkte begrenzen, vorhandene Rückmeldung bei Wiederholungen verwenden, bestehende Kursberechtigung innerhalb der Versuchstransaktion prüfen |
| `backend/src/controllers/topicController.js`, `backend/src/routes/topicRoutes.js`, `backend/src/routes/statisticsRoutes.js` | Start und Bewertung anbinden, bisherige Abschlussroute umstellen, letzte Ergebnisstände auswählen |
| `client/src/pages/Quiz.tsx` | Versuch starten, ID mitführen, bestätigte Einzelbewertungen und Maximum anzeigen, Fehler und Wiederholungen bedienen |
| `backend/tests/wfp2/quiz-attempts.test.js`, `baseline.test.js`, `migration.test.js`, `quiz-player.js`, `quiz-revisions.test.js` im selben Verzeichnis | Neue S4-Nachweise und Anpassungen der Bestandsproben |
| `backend/tests/wfp2/run.sh`, `backend/package.json` | Isolierter Gesamtlauf |
| `specs/wfp2/s4-quiz-attempts.md`, `specs/wfp2/s4-quiz-attempts.drawio` | Umsetzungsbericht und editierbares Sequenzdiagramm |

**Anforderungsabdeckung.** FR-W01, FR-W02 und FR-W13 sind für abgeschlossene Versuche umgesetzt. Zusammen mit S3 ist auch die Versuchsbindung aus FR-W03 erfüllt. FR-W07 ist für die geprüfte Quizdatenmigration belegt, FR-W08 für die bestehenden Quizstatistiken. FR-W09 sowie NFR-W03, NFR-W04, NFR-W05 und NFR-W07 sind im Quizumfang durch Tests, wiederverwendete Berechtigungen und Dokumentation abgedeckt. Für NFR-W04 ist auch die rollenabhängige Quizliste geprüft. NFR-W01 ist hinsichtlich konsistenter Speicherung und Wiederholbarkeit erfüllt. Für den Bestand nach expliziten Löschungen gilt der dokumentierte Vorbehalt. Aktivitätsmessung, weitere S7-Arbeiten und analytische Darstellungen gehören nicht zu diesem Stand.

## Regressionstests und Ausführung

Der bisherige S1-Test verlangte nach der zweiten Abgabe genau eine überschriebene Zeile mit derselben ID. Er erwartet jetzt zwei IDs, einen in allen gespeicherten Feldern unveränderten ersten Ergebnisstand und stabile Fragen-IDs im neuen Datensatz. **Die fachlichen Erwartungen an die Kursstatistik bleiben gleich.** Die Testhilfe durchläuft Start und Bewertung über HTTP. Die drei bestehenden Player-Szenarien prüfen ihre bisherigen Punkte- und Fortschrittswerte, den Nenner lesen sie aus `maxPoints`. Die S3-Altfixture befüllt das nun erforderliche Maximum. Die S2-Relationstests prüfen weiterhin ausdrücklich den Zwischenstand. Das historische Upsert wird dort mit SQL ausgeübt, weil der aktuelle Prisma-Client den entfernten zusammengesetzten Schlüssel nicht mehr anbietet. Der SQL/Prisma-Schemavergleich erfolgt am Ende der vollständigen Migrationskette für beide Testdatenbanken.

Die Fixtures verwenden synthetische Lehrende und Lernende, zwei Kurse, verschiebbare Unterthemen sowie Single- und Multiple-Select- bzw. Wahr/Falsch-Fragen. Die KI-Erzeugung in den S3-Regressionen verwendet kontrollierte Antworten. Der Browser spricht ausschließlich mit dem lokalen Testserver.

Im S4-Worktree mit laufendem Docker und lokalem Chrome ausführen. Die Installationszeilen sind bei bereits vorhandenen Abhängigkeiten entbehrlich.

```sh
npm ci --prefix backend
npm ci --prefix client
npm ci --prefix scripts/measure
WFP2_BROWSER_CHANNEL=chrome npm run test:wfp2-attempts --prefix backend
npm run build --prefix client
```

Der Runner bindet PostgreSQL 16 mit pgvector an einen freien Loopback-Port, verwendet temporären Speicher und setzt beide Prisma-Verbindungsvariablen auf die isolierten Testziele. Er entfernt den Container beim Testende. Der S4-Bericht und das Diagramm wurden zusammen mit Implementierung und Testfällen durch Codex erstellt. Die Entscheidungen zur persistenten ersten Bewertung und zum Beibehalten der Löschpfade traf die Projektverantwortliche.

### Tatsächliche Ergebnisse

| Ausgeführt | Ergebnis |
|---|---|
| Migrationssuite auf leerer und synthetisch vorbefüllter PostgreSQL-Testdatenbank | **8/8** bestanden. Die Aufbewahrungsmigration gab einem lange zuvor gestarteten offenen Versuch eine volle Frist ab Migration. Alle Ergebniszeilen waren vor und nach Migration 003 feldgleich. Die vollständige Migration und das erneute Deploy liefen auf beiden Datenbanken. Beide entsprachen anschließend dem Prisma-Schema. Die Probe vergleicht auch die ursprünglichen IDs, Felder, Zeitstempel und die Unterscheidung der Ergebnisarten. |
| S1-Baseline mit aktualisierter Speichererwartung | **12/12** bestanden, einschließlich des zentralen 1/4–3/4-Abnahmefalls sowie der Chrome-Szenarien für regulären Abschluss, Skip unter und Skip über der Schwelle. |
| S3-Revisionssuite | **13/13** bestanden, einschließlich Editor, konkurrierender Bearbeitung, Altinitialisierung und kontrollierter KI-Schreibpfade. |
| S4-Versuchssuite | **13/13** bestanden. Der abschließende Listentest prüfte das Arrayformat, die studentische Projektion, die vollständige Editoransicht sowie 401/403. Hinzu kamen die Standardfrist samt Erneuerung und exakter Ablaufgrenze, eine konfigurierte Zweitagesfrist bei Bewertung und Abschluss, die Kappung einer alten offenen Bewertung bei Erhalt des historischen Ergebnisses sowie der studentische Fragenvertrag für Start und Themenvorschau. Geprüft wurden außerdem Revisionswechsel während der Bearbeitung, 1,38/2,75 Teilpunkte gegenüber 4/4 im Folgeversuch, parallele und verspätete Wiederholungen, erste Bewertung, Berechtigungsentzug, unvollständige Abgabe, Themen-/Kurswechsel, Zeitgleichstand, bestehende Löschkaskaden und ein kursloses Altquiz. |
| Wiederholung im echten Quizplayer, enthalten in der S4-Suite | Der Test verwarf die HTTP-Bestätigung **nach** erfolgreichem Speichern. „Continue“ bestätigte danach denselben Datensatz. Im Browser standen 1,25/1,25 Punkte, in der Datenbank genau ein unverändertes Ergebnis und kein offener Versuch für das Quiz. |
| Client-Produktionsbuild | TypeScript und Vite erfolgreich. Buildhinweise betrafen die Bundlegröße und den Stand der Browserslist-Daten. |
| Arbeitsstand und Diagramm | `git diff --check` und Syntaxprüfung der geänderten JavaScript-Dateien erfolgreich. Die draw.io-Datei lässt sich als XML mit 32 eindeutig identifizierten Zellen einlesen. |

Insgesamt meldete der Node-Testreport einschließlich übergeordneter Tests **46 bestanden, 0 fehlgeschlagen, 0 übersprungen**. Der Testnachweis umfasst synthetische Daten und die lokale Browserumgebung. Die vorläufigen Migrationen wurden auf keiner gemeinsam genutzten Installation ausgeführt oder registriert.
