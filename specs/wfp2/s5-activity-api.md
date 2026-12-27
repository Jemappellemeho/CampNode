# S5 – Serverseitige Aktivitätserfassung

Der bestehende Endpunkt `POST /api/statistics/track` speichert typisierte Aktivitätsereignisse. Ein Client mit Ereignis-ID kann nach einer unterbrochenen Übermittlung dieselben Daten erneut senden und eine eindeutige Speicherbestätigung erhalten. Die Umsetzung liegt auf `feature/wfp2-activity-api`, ausgehend vom lokalen S4-Abschluss `ace3a5a`. Sie verwendet das in S2 vorbereitete Modell `ActivityLog` ohne weitere Migration.

## Schnittstelle für den Client

Jede Anfrage benötigt die bestehende CampNode-Anmeldung und einen JSON-Body. Die Personen-ID stammt ausschließlich aus der geprüften Anmeldung. Eine Personen-ID, ein Speicherzeitpunkt oder zusätzliche Felder wie Browserinteraktionen im Body führen zu einem Validierungsfehler.

| Ereignis | Pflichtfelder | Zeit und Kontext |
|---|---|---|
| `VISIT` | `kind`, `id` | Dashboard ohne Zuordnung, Kursbesuch mit `courseId` oder Themenbesuch mit vollständigem Themenkontext. `seconds` entfällt oder ist die Zahl 0. Beide Intervallgrenzen entfallen oder sind null. |
| `INTERVAL` | `kind`, `id`, `startedAt`, `endedAt`, `topicId`, `rootTopicId`, `courseId` | Das konkrete Thema kann selbst das Hauptthema sein. Bei einem kurslosen Thema muss `courseId` explizit null sein. Optionale numerische `seconds` müssen genau der serverseitig berechneten Dauer entsprechen. |
| `LEGACY` | `seconds` | `kind` darf entfallen. Alte Clients können Kurs und konkretes Thema wie bisher mitsenden. Die Grenzen bleiben null, auch wenn die Dauer positiv ist. Eine alte Nullsekundenmeldung bleibt ebenfalls `LEGACY`. |

Für ein neues identifiziertes Ereignis erzeugt der Client einmal eine eindeutige Zeichenkette, beispielsweise eine UUID. Diese `id` wird direkt zum Primärschlüssel. Bei einem Themenereignis mit ID hält der Client beim Erfassen konkretes Thema, damaliges Hauptthema und damaligen Kurs fest. Bei einer Wiederholung übermittelt er dieselbe ID und denselben Inhalt. `rootTopicId` allein ist unzulässig.

**Beispiel für einen Kursbesuch**

```json
{"id":"demo-visit-01","kind":"VISIT","courseId":"kurs-a"}
```

**Beispiel für ein abgeschlossenes Intervall**

```json
{
  "id": "demo-interval-01",
  "kind": "INTERVAL",
  "courseId": "kurs-a",
  "topicId": "unterthema-b",
  "rootTopicId": "hauptthema-a",
  "startedAt": "2025-01-16T08:00:00.000Z",
  "endedAt": "2025-01-16T08:00:30.500Z"
}
```

Bei passender Zuordnung und Kursberechtigung speichert der Server für dieses Intervall 31 Sekunden. Er akzeptiert ISO-Zeitpunkte mit expliziter Zeitzone und höchstens drei Nachkommastellen. Das Ende muss nach dem Beginn liegen und darf zur Prüfung nach Serverzeit nicht in der Zukunft liegen. Ein Intervall darf höchstens 3.600 Sekunden lang sein. Die Grenze gilt vor dem Runden. Der Server rundet das positive Zeitdelta auf die nächste ganze Sekunde, ab einer halben Sekunde aufwärts. Auch ein gültiges Intervall von 499 Millisekunden bleibt als `INTERVAL` mit seinen exakten Grenzen und null ganzen Sekunden erkennbar.

**Beispiel für einen bisherigen Client**

```json
{"courseId":"kurs-a","topicId":"unterthema-b","seconds":91}
```

Ohne ID vergibt die Datenbankanbindung eine neue ID pro Speicherung. Für diese Altanfragen bleibt die bisherige Rundung und Begrenzung auf 0 bis 3.600 Sekunden erhalten. Endliche Zahlen und numerische Zeichenketten werden akzeptiert. Eine solche Altanfrage lässt sich bei Wiederholung nicht eindeutig erkennen. Falls ein Übergangsclient für `LEGACY` bereits eine ID verwendet, sendet er numerische ganze Sekunden im gültigen Bereich und bei Themenbezug den vollständigen Kontext.

### Antworten und Wiederholungen

| HTTP | Bedeutung für den Client |
|---|---|
| 201 | Neue Speicherung abgeschlossen. Antwortkörper `{"ok":true}`. |
| 200 | Identische Speicherung unter dieser ID und für dieselbe Person bestätigt. Antwortkörper `{"ok":true}`. |
| 400 | Ungültige Felder, Zeitangaben oder widersprüchliche Dauer. Beispiel `{"error":"Duration does not match interval."}`. |
| 401 / 403 | Anmeldung oder aktuelle Kursberechtigung fehlt. Es erfolgt keine neue Speicherung. |
| 404 | Das angegebene konkrete Thema ist bei der Erstübermittlung nicht auffindbar. |
| 409 | Erfasste und aktuelle Zuordnung widersprechen sich oder die ID ist bereits anders belegt. Beispiel `{"error":"Captured topic context no longer matches."}`. Den Kontext eines historischen Ereignisses nicht auf das heutige Thema umschreiben. |
| 500 | Keine Speicherbestätigung. Beispiel `{"error":"Could not store activity."}`. Bei einem Speicher- oder Verbindungsfehler kann der Client dieselbe ID mit demselben Inhalt erneut senden. |

## Verarbeitung und historische Zuordnung

1. Die Route prüft die Anmeldung. Der Service validiert Ereignisart und Felder, normalisiert Zeitpunkte und bestimmt die Dauer. Zwei Zeitangaben mit unterschiedlichem UTC-Offset können denselben Zeitpunkt bezeichnen.
2. In einer PostgreSQL-Transaktion prüft der Service zuerst, ob die ID bereits existiert. Für eine Bestätigung müssen Person, Ereignisart, Kurs, konkretes Thema, Hauptthema, Sekunden und beide Zeitpunkte übereinstimmen. Der serverseitige Speicherzeitpunkt gehört nicht zum Vergleich.
3. Bei einer neuen Speicherung verfolgt der Server die Themenhierarchie bis zum Hauptthema. Er ermittelt den zugehörigen Kurs, prüft dessen Eigentümer beziehungsweise Einschreibung und vergleicht den ermittelten mit dem übermittelten Kontext. Die Prüfungen und das Schreiben verwenden dieselbe Transaktionssicht. Ein kursloses Thema bleibt als solches erkennbar.
4. Eine verspätete Erstübermittlung hat keine feste Altersgrenze und benötigt keine vorangehenden Meldungen. Bei inzwischen anderem Hauptthema oder Kurs lehnt der Server sie ab. Ist der Kurs inzwischen unzugänglich, greift die Berechtigungsprüfung. Ein bereits gespeichertes Ereignis derselben Person kann auch nach einer Verschiebung identisch bestätigt werden. Seine historische Zuordnung bleibt dabei erhalten.
5. PostgreSQL entscheidet über konkurrierende Schreibvorgänge über den Primärschlüssel. Gewinnt eine andere Transaktion, liest der Service den gespeicherten Datensatz erneut und vergleicht ihn. Erst ein erfolgreicher Commit oder eine bestätigte Übereinstimmung führt zu `ok: true`.

`createdAt` bleibt der Speicherzeitpunkt. Für die zeitliche Lage eines gemessenen Intervalls gelten `startedAt` und `endedAt`. Bei einem verspäteten Besuch ohne Grenzen ist der tatsächliche Besuchszeitpunkt unbekannt. Für neu eintreffende Altanfragen ohne historischen Kontext kann der Server nur die bei Eingang vorgefundene Zuordnung speichern. Diese Einträge bleiben als `LEGACY` gekennzeichnet. Die Änderung liest oder schreibt keine historischen Intervalle nach. Die bestehende Statistik ordnet Aktivität weiterhin nach `createdAt` zu.

## Dateien

| Datei | Änderung |
|---|---|
| `backend/src/routes/statisticsRoutes.js` | Übergibt den bestehenden Schreibendpunkt an den Service und unterscheidet neue Speicherung, Wiederholung und Fehler. |
| `backend/src/services/activityLogService.js` | Validierung, Dauerberechnung, Zuordnungs- und Zugriffskontrolle, transaktionale Speicherung und Vergleich bei Wiederholung. Verwendet die vorhandenen Kurshilfsfunktionen. |
| `backend/tests/wfp2/activity.test.js` | HTTP- und Datenbanktests mit synthetischen Konten, Kursen, Themenbäumen und Aktivitätseinträgen. |
| `backend/tests/wfp2/run.sh`, `backend/package.json` | Neuer Testruf für die gesamte WFP2-Suite einschließlich S5. |
| `specs/wfp2/s5-activity-api.md` | Vertrag für S6, Entscheidungen und Abnahmeergebnisse. |

## Ausgeführte Tests

Im S5-Worktree wurde mit laufendem Docker, installierten Backend- und Client-Abhängigkeiten und lokalem Chrome ausgeführt:

```sh
WFP2_BROWSER_CHANNEL=chrome npm run test:wfp2-activity --prefix backend
```

Der Runner startete einen temporären PostgreSQL-16-Container mit pgvector, zwei isolierten Datenbanken und synthetischen Daten. Gemeinsame Datenbanken waren nicht beteiligt.

| Testgruppe | Bestanden |
|---|---:|
| Migration und Bestandserhalt | 8 |
| S1-Bestandsverhalten | 12 |
| S3-Quizrevisionen | 13 |
| S4-Quizversuche einschließlich geschützter Quizliste | 13 |
| S5-Aktivitäts-API | 9 |
| **Gesamt** | **55 von 55** |

Keine fehlgeschlagenen oder übersprungenen Tests. Die S5-Tests prüfen Dashboard-, Kurs- und Themenbesuche, kurslose und verschachtelte Themen, Rundungsgrenzen, ungültige Daten, Anmeldung, Kurszugang und Identität. Bei acht parallelen identischen Übermittlungen ergaben sich einmal HTTP 201 und siebenmal HTTP 200. Zwei parallele unterschiedliche Inhalte unter derselben ID ergaben einmal 201 und einmal 409. Ein gespeicherter Eintrag blieb auch bei einer Wiederholung nach Themenverschiebung unverändert.

Ein nur in der Testdatenbank gesetzter Constraint wies einen gültigen Schreibvorgang gezielt zurück. Die API antwortete mit HTTP 500, es existierte kein Datensatz. Nach Entfernen des Constraints gelang derselbe Request mit HTTP 201. Ein synthetischer Altbestand blieb feldweise gleich. Die bestehende persönliche Statistik lieferte für 91 Legacy-Sekunden, 29 Intervallsekunden und einen Besuch wie erwartet zwei Minuten und einen aktiven Tag.

## Abdeckung des Exposés und Grenzen

| Anforderungen | Stand nach S5 |
|---|---|
| FR-W04, FR-W06 | Die drei Ereignisarten sind unterscheidbar. Für identifizierte Aktivitätsereignisse sind Prüfung, Dauerberechnung und Schutz gegen Mehrfachspeicherung umgesetzt. Der Quizanteil von FR-W06 wird im Regressionslauf mitgeprüft. |
| FR-W05, FR-W12, NFR-W02 | Serverseitiger Anteil umgesetzt. Die API akzeptiert abgeschlossene und verspätete Intervalle sowie Wiederholungen. Sichtbarkeitswechsel, Inaktivität, regelmäßige Übermittlung und Offline-Pufferung im Browser gehören zu S6. |
| FR-W07, FR-W08, FR-W09 | Erhaltung und Kennzeichnung bestehender Daten, bisheriges Statistikverhalten und automatisierte Prüfungen sind für die getesteten Fälle belegt. |
| NFR-W01, NFR-W03, NFR-W04 | Konsistente Speicherung, Nutzung der bestehenden Architektur und Berechtigungen sowie Kompatibilität der bisherigen Daueranfragen sind im S5-Umfang geprüft. |
| NFR-W05, NFR-W07 | Zuständigkeit des Services, Bedeutung der Felder, Rundung und Grenzen sind hier dokumentiert. |
| NFR-W08 | Der Endpunkt nimmt ausschließlich die dokumentierten Ereignisfelder an. Einzelne Browserinteraktionen, Koordinaten und Tastaturinhalte gehören nicht zum Vertrag. |
| FR-W10, NFR-W06 | S5 nutzt kontrollierte synthetische Testfälle. Der geplante parametrisierte Testdatengenerator bleibt ein eigener Schritt. |

Die Zuordnungsprüfung kann nur den mitgesendeten Kontext mit dem aktuellen Datenbestand vergleichen. Eine historische Themen- oder Berechtigungshistorie existiert hier nicht. Unterschiedliche Ereignis-IDs werden unabhängig gespeichert, auch wenn sich ihre Intervalle überlappen. Das Frontend sendet bis S6 weiterhin die bisherigen Daueranfragen. S5 führt weder eine analytische Aggregation noch Änderungen an Löschregeln ein.
