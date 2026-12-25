# WFP2 S2 – Additive Schemaerweiterung und Migrationsprobe

**Stand 25.12.2026.** Auf dem lokalen Branch `feature/wfp2-schema-migration` kann die bisherige Anwendung ihre Quizze, letzten Ergebnisstände und Aktivitätsdaten weiterhin lesen und schreiben. Das Schema stellt die Felder für die spätere Historie bereit. Die Migrationsproben liefen auf zwei temporären PostgreSQL-Datenbanken. Die Freigabe für eine gemeinsam genutzte Installation steht aus.

Ausgangsstand ist `feature/wfp2-analytics` bei `28229f0`. Der separate Worktree schützt die lokalen IDE-Dateien auf `main`. Bezugsgrundlage sind die Abbildungen 2 und 4 des Exposés, FR-W01 bis FR-W13, NFR-W01 bis NFR-W08 sowie die für S2 freigegebenen Entscheidungen.

**Bearbeitbare Diagramme:** [Implementiertes S2-Übergangsmodell](s2-uebergangsmodell.drawio) · [Geplantes Zielmodell](s2-zielmodell.drawio). Beide Dateien enthalten native draw.io-Elemente. Die Pfeile zeigen vom verweisenden Modell zum Ziel. Ein Fragezeichen kennzeichnet optionale Felder.

## Was S2 speichert

| Modell | Ergänzung | Verhalten während der Übergangszeit |
|---|---|---|
| `Quiz` | Optionaler Zeiger `currentRevisionId` sowie Beziehungen zur aktuellen Revision und zur Revisionsliste. | `questions` bleibt die von den bestehenden Pfaden verwendete Fragenquelle. Alle migrierten Quizze haben zunächst einen leeren Revisionszeiger. |
| `QuizRevision` | Neue Tabelle mit `id`, `quizId`, `revisionNumber`, `questions` (JSON), `createdAt` und optionaler `changeNote`. | Die Migration erzeugt keine Revisionen. Jede Nummer ist je Quiz eindeutig. Ein zusammengesetzter Schlüssel auf `(id, quizId)` stellt sicher, dass aktuelle Revision und einem Ergebnis zugeordnete Revision zum richtigen Quiz gehören. |
| `QuizResult` | `kind` mit `LEGACY_LAST` oder `ATTEMPT`. Optional sind `quizRevisionId`, `courseIdAtSubmission`, `rootTopicIdAtSubmission`, `maxPoints Float?` und `recordedAt`. | Der existierende konkrete Themen-FK `topicId`, `score Float`, `totalQuestions Int`, `questionStats`, beide Zeitstempel und `@@unique([userId, quizId])` bestehen fort. Alte Writer können genau denselben Datensatz erneut aktualisieren. Der Default kennzeichnet solche Zeilen als `LEGACY_LAST`. |
| `ActivityLog` | `kind` mit `LEGACY`, `VISIT` oder `INTERVAL` sowie optionale `startedAt`, `endedAt` und `rootTopicId`. | Bestehende und weiterhin vom alten Writer erzeugte Zeilen heißen `LEGACY`. Die bisherigen Spalten, insbesondere `seconds`, `createdAt` und die optionalen Kurs-/Themen-IDs, behalten ihre Werte und Bedeutung. |

Die historischen Kontext-IDs sind einfache Zeichenketten. So kann ein späterer Themenwechsel eine bereits gespeicherte Zuordnung nicht über eine FK-Aktualisierung verändern. Der spätere Schreibdienst muss ihre fachliche Konsistenz prüfen. Beide neuen Enums beschreiben bereits das Zielvokabular. Die S2-Anwendung veröffentlicht noch keine Revisionen, erzeugt keine `ATTEMPT`-Zeilen und klassifiziert aufgezeichnete Besuche oder Intervalle noch nicht anhand ihrer Dauer.

## Erhalt der Altdaten und spätere Umschaltung

Die Erweiterung fügt Spalten, Typen, eine Tabelle, eindeutige Indizes und drei neue Fremdschlüssel hinzu. Sie enthält kein UPDATE der alten Nutzdaten. Dadurch bleiben unter anderem `QuizResult.createdAt` und `updatedAt` millisekundengenau erhalten. Eine alte Null-Sekunden-Zeile bleibt `LEGACY`, weil aus null Sekunden allein kein sicher belegter Besuch folgt. Alte Fragen-IDs, Revisionen, Kurs- und Hauptthemen-Snapshots werden nicht rekonstruiert.

Bei der **endgültigen Überführung** ist für einen letzten Altstand `recordedAt = updatedAt` und `maxPoints = totalQuestions` vorgesehen. Bis dahin bleiben beide neuen Felder bei Altresultaten leer. Andernfalls könnte ein weiteres altes Upsert den Originalwert aktualisieren und den kopierten Wert veralten lassen. Eine Rohdatenprobe mit 1,5 von 3 Punkten und unterschiedlichen Anlage- und Änderungszeiten prüft genau diese Ausgangslage.

Im **Zielmodell** entsteht pro abgeschlossenem Versuch eine eigene Zeile. Der neue Writer bindet sie an die beim Start geladene Revision und speichert bei der Abgabe den Kurs und das Hauptthema. Die bisherige Statistik muss vorher oder gleichzeitig auf den letzten Ergebnisstand pro Person und Quiz umgestellt werden. Erst dann kann die Eindeutigkeit dieses Paars entfallen. `Quiz.questions` und `QuizResult.totalQuestions` können entfallen, sobald ihre bisherigen Leser und Writer abgelöst sind. Erst der Revisionsdienst darf nach der gemeinsamen Umstellung aller Quiz-Schreibpfade den ersten belegten Snapshot erzeugen. Neue Fragegewichte sind auf höchstens zwei Dezimalstellen zu begrenzen. Die spätere Eingabevalidierung setzt diese fachliche Regel um. Die S2-Migration rundet kein vorhandenes Fragen-JSON. In der synthetischen Typprüfung wird ein gebrochenes Maximum von 2,75 separat vom weiterhin obligatorischen Integer-Altfeld geschrieben. Eine reale Abgabe mit gebrochenem Maximum setzt die koordinierte Ablösung dieser alten Pflichtspalte voraus.

**API-Verträglichkeit.** `recordOrder` ist in S2 zurückgestellt. Es gibt noch genau einen Stand pro Person und Quiz und deshalb keinen Zeitgleichstand zwischen mehreren solchen Ergebnissen aufzulösen. Ein Prisma-`BigInt` in einem unselektierten Modellobjekt könnte die JSON-Serialisierung unterbrechen. Falls es bei der Umstellung eingeführt wird, bleibt es intern und erhält einen eigenen API-Vertragstest. Die bestehenden Statistik-DTOs wurden unverändert geprüft. Quizrouten, die das komplette Prisma-Quizobjekt zurückgeben, können beim neuen Client das zusätzliche Feld `currentRevisionId: null` ausgeben. Die vorhandenen Felder bleiben verfügbar. Strikte externe Konsumenten sind vor einem Deployment abzuklären.

### Vereinbarte Löschregeln

| Situation | Freigegebene Zielregel und Stand in S2 |
|---|---|
| Quiz ohne laufenden oder abgeschlossenen Versuch | Löschen soll auch nach einer ersten Revision möglich sein. Die neue Eigentümerbeziehung lässt beim Löschen des Quiz das Entfernen seiner Revisionen zu. Eine isolierte Probe löscht ein Quiz mit aktueller Revision und ohne Ergebnis erfolgreich. |
| Quiz mit laufendem Versuch | Im Ziel muss der Löschpfad einen laufenden Versuch erkennen und das Löschen verhindern. Derzeit speichert CampNode keinen belastbaren Start-/Abschlusszustand dafür. Vor S4 sind Nachweis, Ablauf bei Abbruch und die Atomarität von Start, Abschluss und Löschung zu entscheiden. |
| Historischer Versuch und verwendete Revision | Im Ziel müssen direkte und indirekte Inhaltslöschungen die Historie schützen, einschließlich Themen- und Sammellöschpfaden. Eine unmittelbar von einem Ergebnis referenzierte Revision kann über den neuen FK nicht einzeln gelöscht werden. Die alten Kaskaden `Quiz → QuizResult` und `Topic → QuizResult` gelten in S2 weiterhin. Der vollständige Schutz vor einer Inhaltslöschung ist erst beim koordinierten Wechsel wirksam und muss **vor dem ersten produktiven historischen Versuch** gewährleistet sein. |
| Kurs und Benutzerkonto | Der vorhandene Kurslöschpfad kann Themen abkoppeln. Historische Snapshot-IDs sollen bestehen bleiben. Die vorhandenen Benutzer-FKs zu Ergebnissen und Aktivitätslogs behalten ihre Löschkaskaden. Andere Kontorelationen können eine Kontolöschung weiterhin beschränken. |

S2 ändert keinen produktiven Löschhandler und keine existierende FK-Aktion. Eine Archivierung gehört nicht zum WFP2. Die S1-Abweichung beim Quiz-Skip bleibt im [Baseline-Bericht](s1-baseline.md) dokumentiert.

## Migrationsentwürfe und tatsächlicher Testlauf

Die beiden SQL-Entwürfe liegen bewusst unter [prisma/migration-drafts/wfp2](../../backend/prisma/migration-drafts/wfp2/), außerhalb des Verzeichnisses, das der normale Compose-Start mit `prisma migrate deploy` verarbeitet.

1. [000_provisional_baseline](../../backend/prisma/migration-drafts/wfp2/000_provisional_baseline/migration.sql) bildet das versionierte Vor-S2-Schema bei `28229f0` auf einer leeren Datenbank ab. Die SQL-Datei aktiviert pgvector vor Erzeugung der AI-Tabellen. Sie ist **vorläufig**. Aus dem Repository allein lassen sich weder der tatsächliche Team-DDL-Stand noch vorhandene Migrationsmetadaten, RLS-Policies, Grants oder zusätzliche Trigger nachweisen.
2. [001_wfp2_expand](../../backend/prisma/migration-drafts/wfp2/001_wfp2_expand/migration.sql) enthält ausschließlich die additive Erweiterung. Beide Skripte besitzen explizite Transaktionsgrenzen. Erst beim Test kopiert der Starter die freigegebenen Entwurfsdateien in ein temporäres Prisma-Migrationsverzeichnis.

**Leerdatenbank.** Im neuen Wegwerfcontainer erhielt `wfp2_baseline` beide Migrationen per `migrate deploy`. Ein wiederholtes Deploy hatte keine weitere Migration anzuwenden. Prisma meldete beim Vergleich mit dem S2-Schema keine von Prisma erkennbare Differenz. Auf genau dieser migrierten Datenbank liefen anschließend die unveränderten S1-Erwartungen.

**Synthetische Bestandsdatenbank.** Auf `wfp2_upgrade` lief zuerst nur die Ausgangsmigration. Anschließend wurden über die alten Spalten eine Kursleitung, ein Studierender, Einschreibung, Kurs, Haupt- und Unterthema, zwei Quizze, ein Ergebnis mit Teilpunkten und zwei Aktivitäten (0 und 91 Sekunden) eingefügt. Danach wurde die S2-Migration tatsächlich angewandt. Die Prüfung verglich alle ursprünglichen Spalten jeder Fixture-Zeile und die Definitionen der bereits vorhandenen Fremdschlüssel vor und nach dem Upgrade.

| Ausgeführte Prüfung | Ergebnis vom 25.12.2026 |
|---|---|
| Leerer Aufbau, wiederholtes Deploy, Modellvergleich | Bestanden. Beide Migrationen sind genau einmal als erfolgreich verzeichnet. |
| Upgrade mit synthetischem Altbestand | Bestanden. IDs, Beziehungen, Punkte, JSON und Originalzeitstempel sind erhalten. Alle erwarteten Legacy-Kennzeichen und leeren historischen Felder stimmen. Es wurde keine Revision initialisiert. |
| Alte Schreibweise | Bestanden. Das erneute Upsert erhält die Ergebnis-ID und erzeugt keine zweite Zeile. Die alte Aktivitätsabgabe erhält den Legacy-Default. Das vom Prisma-Client gelieferte Ergebnis lässt sich als JSON serialisieren. |
| Neue Aktivitätsfelder | Bestanden. Synthetische `VISIT`- und `INTERVAL`-Zeilen lassen sich speichern, eine doppelte Ereignis-ID wird abgewiesen. Das ist eine Datenmodellprobe, die spätere Übermittlungslogik folgt in S5/S6. |
| Neue Revisionsbeziehungen | Bestanden. Falsche Quizzuordnung, unbekanntes Quiz und doppelte Nummer je Quiz werden abgewiesen. Gültige Referenzen und Float-Punkte sind lesbar. Eine referenzierte Revision ist vor Einzellöschung geschützt. Ein unbenutztes Quiz mit aktueller Revision bleibt löschbar. Revisionen wurden hierfür ausschließlich als synthetische Testfälle erzeugt. |
| S1-Regression auf dem migrierten Schema | Bestanden. Acht API-/Datenbankfälle und drei Browserfälle, einschließlich Überschreiben des letzten Ergebnisses, 75-%-Statistik, Null-Sekunden-Besuch, Rollen und Quiz-Skip. |

Der Node-Testläufer meldete **6/6 für die Migrationsprobe** und **12/12 für S1**, jeweils einschließlich eines übergeordneten Tests. Keine Fehler oder übersprungenen Tests. Verwendet wurden Prisma 6.4.1, PostgreSQL 16 mit pgvector und Playwright mit installiertem Google Chrome. Eine Verbindung zur gemeinsam genutzten Datenbank, ein `migrate resolve` oder eine Datenübernahme aus echten Nutzerbeständen war für den Lauf nicht erforderlich und wurde nicht vorgenommen.

### Selbst ausführen

Im Stamm des S2-Worktrees, mit laufendem Docker und installiertem Chrome:

```sh
npm ci --prefix backend
npm ci --prefix client
npm ci --prefix scripts/measure
WFP2_BROWSER_CHANNEL=chrome npm run test:wfp2-migration --prefix backend
```

Der Befehl erzeugt einen neuen PostgreSQL-Container, bindet ihn an einen freien Loopback-Port, setzt beide Prisma-Verbindungsvariablen auf Testziele und entfernt den Container beim Testende. Er führt auch S1 aus. Für Playwright-Chromium gilt die Browserinstallation aus dem S1-Bericht. Der separate Befehl `test:wfp2-baseline` mit dem ursprünglichen S1-Aufbau steht weiterhin zur Verfügung.

## Anforderungsabdeckung und Teamabstimmung

| Stand | Anforderungen | Nachweis bzw. verbleibende Arbeit |
|---|---|---|
| Im S2-Umfang vollständig | FR-W04 auf Datenmodellebene, FR-W07 für den geprüften Vor-S2-Bestand | Die drei Aktivitätsarten sind darstellbar. Bestehende Daten sind eindeutig als Legacy erkennbar. Der Originalbestand der Probe bleibt wertgleich. Der Nachweis für die reale Teaminstallation hängt von deren Ausgangsstand ab. |
| Kompatibilität in S2 bestätigt | FR-W08, NFR-W03 | Die geprüften bestehenden Statistik- und Quizfunktionen funktionieren auf dem erweiterten Schema. Dieselben fachlichen Tests werden bei Aktivierung der Historie erneut benötigt. |
| Teilweise vorbereitet | FR-W01–W03, FR-W05, FR-W06, FR-W11, FR-W13, NFR-W01 | Tabellen, Identitäten, Kontextfelder, Änderungsnotiz und Referenzen bestehen. Historische Abgabe, revisionsgebundene Bewertung, inhaltliche Validierung, Intervallberechnung und Schutz der Gesamthistorie folgen in ihren jeweiligen Schritten. |
| Für S2 umgesetzt, projektweit teilweise | FR-W09, NFR-W05, NFR-W07 | Automatisierte Migrationsproben, Modellgrenzen, Attribute und Testanleitung sind dokumentiert. Die späteren Schreibdienste und Messregeln erhalten jeweils eigene Tests und Dokumentation. |

FR-W10 und NFR-W06 bleiben dem Testdatengenerator vorbehalten. Die kleine deterministische Migrationsfixture deckt den dafür vorgesehenen Funktionsumfang nicht ab. Der unveränderte S1-Lauf prüft bestehende Zugriffsregeln, neue Schreibpfade für NFR-W04 sind noch nicht aktiv. FR-W12, NFR-W02 und NFR-W08 gehören zur späteren Aktivitätserfassung.

**Vor gemeinsamem Einsatz zu klären**

- Die echte Migrationshistorie und den DDL-Stand mit dem CampNode-Team vergleichen, einschließlich pgvector, RLS, Grants und anderer außerhalb von Prisma verwalteter Objekte. Entscheiden, ob eine vorhandene Historie wiederhergestellt werden kann. Die vorläufige Ausgangsmigration darf bis dahin weder ausgerollt noch für die Teamdatenbank als erledigt markiert werden.
- Die Umstellung aller Quiz-Schreibpfade mit den parallel arbeitenden Studierenden koordinieren, insbesondere beim Quiz-Editor. Vorgänge mit kurslosen Themen, bereits offenen Alt-Quizplayern und bei gleichzeitigem Verschieben oder Löschen von Inhalten festlegen.
- Vor der ersten historischen Abgabe die Löschprüfung für laufende und abgeschlossene Versuche, den gemeinsamen Wechsel von Ergebnis-Writer und Statistikleser sowie das Verhalten bei zeitgleichen Abgaben festlegen. Bei Einführung von `recordOrder` muss der API-Vertrag das interne Feld ausschließen.
