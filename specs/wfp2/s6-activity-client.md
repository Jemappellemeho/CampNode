# S6 – Lernaktivitätserfassung im Frontend

Der Branch `feature/wfp2-activity-client` baut auf dem freigegebenen S5-Stand `57a5375` auf. Im Kursplayer ersetzt eine sichtbarkeits- und inaktivitätsabhängige Messung die bisherige Stoppuhr am Themenpanel. Dashboard und Kursplayer senden ihre bisherigen Besuchsmeldungen als `VISIT`. Die neue Erfassung verwendet den [S5-Vertrag](s5-activity-api.md).

[Bearbeitbares Aktivitätsdiagramm für Erfassung und Übermittlung](s6-activity-client.drawio)

## Wann Zeit zählt

| Situation | Verhalten im Client |
|---|---|
| Studierende öffnen das Dashboard oder eine angemeldete Person betritt den Kursplayer | Pro Aufruf ein `VISIT` ohne Intervallgrenzen. Nur der Kursbesuch enthält eine Kurs-ID. Der Server speichert null Sekunden. |
| Ein Themenpanel öffnet sich | Bei sichtbarer Seite beginnt die Zeitmessung. In einem versteckten Tab beginnt sie erst bei Rückkehr. |
| Ein Thema wird gewechselt oder geschlossen | Die Messung endet im bisherigen Kontext. Ein neu geöffnetes sichtbares Panel beginnt mit eigenem Kurs-, Hauptthemen- und Themenbezug. Die Hauptthemen-ID stammt aus dem geladenen Kursbaum. |
| Der Tab wird unsichtbar, etwa beim Tabwechsel oder Minimieren | Die Messung endet. Sobald das weiterhin offene Panel wieder sichtbar ist, beginnt ein neues Intervall. |
| Die letzte Interaktion liegt fünf Minuten zurück | Das Intervall endet exakt am letzten Aktivitätszeitpunkt plus Frist, auch bei verspäteter Timer-Ausführung. Eine neue Interaktion im sichtbaren Panel startet die Messung erneut. |
| Die Seite wird verlassen | Bei Navigation innerhalb der Anwendung schließt React die Messung ab. Auf `pagehide` versucht der Client das Reststück per Fetch mit `keepalive` zu senden. Eine wiederhergestellte Seite kann auf `pageshow` erneut starten. |

Während der Messung verlängern Mausbewegung, Klick, Scrollen, Tastendruck und Touchbeginn oder Touchbewegung in der Anwendung die Frist. Die Behandlung liest keine Koordinaten, Tastenwerte oder Interaktionsinhalte. Im RAM bleibt lediglich der letzte Aktivitätszeitpunkt neben den für die laufende Messung nötigen Intervallgrenzen. Nach Inaktivität genügt eine Interaktion außerhalb des Panels nicht für den Neustart. Die Frist lässt sich mit `VITE_ACTIVITY_IDLE_SECONDS` vor dem Client-Build einstellen. Standard sind 300 Sekunden. Bei fehlendem oder ungültigem Wert gilt der Standard.

## Teilintervalle und Dauer

Jeweils nach 30 Sekunden schließt der Client ein Teilintervall ab. Die nächste Startgrenze entspricht genau der vorigen Endgrenze. Ein verspäteter Timer arbeitet die fälligen 30-Sekunden-Grenzen bis spätestens zum Inaktivitätszeitpunkt nach. Bei einem Stopp wird ein positives Reststück sofort abgeschlossen. Beispiel bei Panelöffnung um 08:00:00 und Schließen um 08:01:05:

| Beginn | Ende | Dauer nach S5 |
|---|---|---:|
| 08:00:00 | 08:00:30 | 30 s |
| 08:00:30 | 08:01:00 | 30 s |
| 08:01:00 | 08:01:05 | 5 s |

Jedes Teilintervall enthält genau `id`, `kind: INTERVAL`, `courseId`, `topicId`, `rootTopicId`, `startedAt` und `endedAt`. Beide Zeitpunkte werden in UTC mit Millisekunden übertragen. Die endgültige Rundung und Berechnung der Sekunden übernimmt S5 je Ereignis. Ein Besuch startet keine zweite Zeitmessung. Bereits vorhandene lokale Schätzwerte beim Öffnen einer Ressource dienen weiter der lokalen Anzeige und erzeugen keinen zusätzlichen API-Schreibvorgang.

## Übermittlung und Kontowechsel

Der Client erzeugt die Ereignis-ID einmal und legt den fertig serialisierten JSON-Inhalt in einer sitzungsgebundenen RAM-Warteschlange ab. Jedes Ereignis kann unabhängig zugestellt werden. Derselbe Eintrag hat höchstens einen gleichzeitig laufenden Sendeversuch.

| Ergebnis | Folge |
|---|---|
| HTTP 201 oder 200 mit `ok: true` | Neu gespeichert oder als identische Wiederholung bestätigt. Der Client entfernt den Eintrag. |
| Verbindungsfehler, Timeout, 408, 429, 5xx oder fehlende Bestätigung bei 200/201 | Der Eintrag bleibt erhalten. Der nächste geplante Versuch erfolgt nach 30 Sekunden oder früher beim Browserereignis `online`. ID, Inhalt und historische Zuordnung bleiben gleich. |
| Endgültiger Fehler, etwa 400, 401, 403, 404 oder 409 | Der Client entfernt den Eintrag. Auch bei einer inzwischen verschobenen Themenzuordnung sendet er keine fachlich veränderte Ersatzmeldung. |
| Logout oder Kontowechsel | Bei offenem Panel versucht der Client das Reststück einmalig mit dem bisherigen gültigen Token zu senden. Die Anwendung verwirft unbestätigte Warteschlangeneinträge der bisherigen Sitzung. Unterwegs befindliche Requests sind an den bereits verwendeten Bearer-Token gebunden. |

Vor jedem Versand müssen das im Client angezeigte Profil und die Personen-ID des aktuellen Zugriffstokens zum ursprünglichen Konto passen. Ein abgelaufener Token kann vor dem Versand über die bestehende Refresh-Schnittstelle erneuert werden. Nach der asynchronen Erneuerung prüft der Client die Sitzung und die Identität des zurückgegebenen Tokens erneut. Die verbindliche Authentifizierung und Kursprüfung liegen weiterhin beim Backend.

**Grenzen.** Beim Schließen, Neuladen oder Beenden durch das Betriebssystem können unbestätigte Ereignisse verloren gehen. Das gilt auch bei zu langer Offline-Zeit und anschließendem Schließen. Die Warteschlange liegt ausschließlich im Arbeitsspeicher. Verschiedene Tabs oder Geräte messen unabhängig. Die erfasste Dauer ist eine Schätzung der Lernaktivität. Sichtbarkeit und Interaktionen belegen keine tatsächliche Aufmerksamkeit. Die Zeitgrenzen beruhen auf der Systemuhr des Clients. S5 kann Intervalle ablehnen, deren Ende nach der Serverzeit in der Zukunft liegt.

## Dateien

| Dateien | Aufgabe in S6 |
|---|---|
| `client/src/pages/Retro.tsx`, `client/src/components/NodeDetailPanel.tsx` | Kursbesuch, Zuordnung des offenen Panels zum konkreten Thema und Hauptthema sowie Zugriff auf das Panel für die lokale Signalerkennung. |
| `client/src/pages/Dashboard.tsx`, `client/src/utils/learningTime.ts` | Typisierter Dashboardbesuch und Entfernung des alten Dauer-Schreibpfads. Lokale Ressourcenanzeigen und bestehende Statistikabfragen bleiben verfügbar. |
| `client/src/utils/useLearningActivity.ts`, `client/.env.example` | Anbindung an den React-Lebenszyklus und Konfiguration der Inaktivitätsfrist. |
| `client/src/utils/activityIntervals.ts` | Sichtbarkeit, Aktivitätssignale, Inaktivitätsgrenze und Aufteilung der Zeit. |
| `client/src/utils/activityDelivery.ts`, `client/src/utils/api.ts` | RAM-Warteschlange, Bestätigung, Wiederholung und Bindung an die bestehende Anmeldung. |
| `backend/tests/wfp2/activity-client.test.js`, `backend/tests/wfp2/run.sh`, `backend/package.json` | Automatisierte Browserprüfungen und Einstiegspunkt für den vollständigen WFP2-Lauf. |
| `specs/wfp2/s6-activity-client.md`, `specs/wfp2/s6-activity-client.drawio` | Bericht und bearbeitbarer Ablauf mit zwei Diagrammblättern. |

## Anforderungsabdeckung

- **FR-W04, FR-W05, FR-W12** sind zusammen mit S5 für die beiden Besuchsstellen und das Themenpanel umgesetzt. Ereignisarten, Sichtbarkeit, Inaktivität, Kontext, Zwischenmeldungen und temporäre Wiederholung sind unterscheidbar und überprüfbar.
- **FR-W06, FR-W07, FR-W08** werden durch den unveränderten S5-Schreibvertrag und die Regressionstests mit abgedeckt. Die Backendberechnung, Bestandsdaten und bestehenden Statistikabfragen bleiben maßgeblich.
- **FR-W09, NFR-W01, NFR-W02, NFR-W03 und NFR-W04** sind im S6-Umfang durch automatisierte Zeit-, Integrations-, Wiederholungs- und Sitzungsprüfungen abgedeckt. Die Bestätigung identischer Ereignisse und die Berechtigungen beruhen auf S5.
- **NFR-W05, NFR-W07, NFR-W08** sind für die Frontenderfassung durch die getrennten Module, dokumentierte Messbedeutung und lokale Verarbeitung der Interaktionen abgedeckt.
- Die Browserfälle verwenden kontrollierte Uhren und synthetische Lernverläufe. Der für **FR-W10 und NFR-W06** vorgesehene parametrisierte Datengenerator ist ein gesonderter Arbeitsschritt.

## Abnahme und Reproduktion

Aus dem S6-Worktree mit installierten Projektabhängigkeiten, laufendem Docker und lokalem Chrome:

```sh
WFP2_BROWSER_CHANNEL=chrome npm run test:wfp2-activity-client --prefix backend
npm run build --prefix client
```

Der vollständige Lauf am 27. Dezember 2026 ergab **63 von 63 bestandene Tests** laut Node-Testreport, ohne übersprungene oder abgebrochene Tests. Der Runner verwendete einen temporären PostgreSQL-16-Container mit pgvector, zwei isolierte Datenbanken und synthetische Daten. Der Client-Produktionsbuild einschließlich TypeScript-Prüfung war erfolgreich. Vite meldete ein JavaScript-Bundle über 500 kB und Browserslist veraltete Kompatibilitätsdaten.

| Gruppe | Bestanden |
|---|---:|
| Migrationsproben und Bestandserhalt | 8 |
| S1-Bestandsverhalten | 12 |
| S3-Quizrevisionen | 13 |
| S4-Quizversuche und Lösungsschutz | 13 |
| S5-Aktivitäts-API | 9 |
| S6-Browsertests | 8 (7 Szenarien und ihr übergeordneter Test) |

Die sieben S6-Szenarien prüfen:

1. Öffnen und Schließen im echten Kursplayer, Wechsel zwischen zwei Unterthemen, angezeigter Panelinhalt und Besuch beider Ansichten. PostgreSQL enthielt 30, 30 und 5 Sekunden für das erste Thema sowie 7 für das zweite. Die Grenzen schlossen aneinander an.
2. Öffnen bei ausgeblendetem Dokument, Rückkehr, verspätete Timer, Sichtbarkeitswechsel und Seitenende. Ein verspäteter Timer nach sechs Minuten ohne Interaktion erfasste nur die ersten fünf Minuten. Eine Aktion außerhalb des inaktiven Panels startete keine Messung. Nach einer Eingabe im Panel wurden wieder sieben Sekunden erfasst.
3. Alle sechs registrierten Ereignistypen aus den fünf Signalgruppen setzen die Messung nach Inaktivität fort. Die Intervallgrenzen wurden mit kontrollierter Uhr geprüft, die erlaubten Felder der übertragenen Daten am echten Kursplayer.
4. Eine Übermittlung scheiterte zunächst an einer simulierten Verbindungsunterbrechung und dann an HTTP 503. Nach der ersten tatsächlichen Speicherung ging die Antwort verloren. Die Wiederholung erhielt 200. Alle vier Anfragen hatten denselben JSON-Inhalt, PostgreSQL enthielt genau einen Eintrag.
5. Logout bei offenem Panel schloss sieben Sekunden mit der bisherigen Anmeldung ab. Weitere Interaktion im noch angezeigten Panel erzeugte keinen zweiten Eintrag.
6. Ein abgelaufener Zugriffstoken konnte für dasselbe Konto erneuert werden. Als die Erneuerung ein anderes Testkonto lieferte, wurde kein Ereignis unter diesem Konto gespeichert.
7. HTTP 400, 401, 403, 404 und 409 wurden endgültig behandelt. Nach HTTP 500, Logout und Kontowechsel wurde die ausstehende Meldung nicht mit dem Token des anderen Kontos gesendet.

Die Prüfungen laufen in Chrome mit Playwright und kontrollierter Browserzeit. Sichtbarkeits- und Seitenwechselereignisse werden gezielt ausgelöst. Ein manuelles Minimieren des Betriebssystemfensters wurde nicht separat geprüft. Im ersten Entwicklungslauf beschleunigte die Testuhr auch Netzwerk-Timeouts, während HTTP-Anfragen an PostgreSQL noch liefen. Die Tests warten deshalb zwischen Zeitsprüngen auf den Abschluss der laufenden Testanfragen. Der gezielte Ausfalltest unterbricht die Bestätigung weiterhin nach einer echten Speicherung.
