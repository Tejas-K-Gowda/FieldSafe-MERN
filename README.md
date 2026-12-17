# FieldSafe MERN

P11 Food Safety Inspection Portal for BCS503 and BCS502. This separate implementation uses React, Express on Node.js, and MongoDB Community through Mongoose. It follows the layout and workflow of the [original P11 project](https://github.com/sumukhalraju/105_124_P11) and the fixes in local revision 2f8bce1.

## Run on this computer

Double-click **Start-FieldSafe-MERN.cmd**. Open http://127.0.0.1:5001/ if the browser does not open automatically. The launcher starts MongoDB and serves the compiled React interface and JSON API together. Keep the terminal open if you started it interactively. Double-click **Stop-FieldSafe-MERN.cmd** to request a clean shutdown. Wait for both processes to stop before restarting.

MongoDB listens on 127.0.0.1 port 27018. The database is `fieldsafe_demo`. Its files are in `.data/db`. Startup uses stable keys for the 24 sample reports, so it preserves your edits and does not duplicate examples. The original Flask application on port 5000 and its SQLite files remain separate.

The tracked snapshot in `database/` contains the synthetic reports and handler records from this computer. To restore it without overwriting the active demo database, use MongoDB Database Tools to import into a fresh database:

```powershell
mongoimport --uri="mongodb://127.0.0.1:27018/fieldsafe_demo_restore" --collection=reports --file=database\reports.ejsonl
mongoimport --uri="mongodb://127.0.0.1:27018/fieldsafe_demo_restore" --collection=handlers --file=database\handlers.ejsonl
```

Set `MONGO_URI` to `mongodb://127.0.0.1:27018/fieldsafe_demo_restore` when serving the restored snapshot. The live MongoDB files and logs in `.data/` remain ignored; do not copy WiredTiger files while MongoDB is running.

## Demonstration

1. Open **New report**. Use Demo Inspector and demo@example.gov. Enter inspector ID `INSAB1234`, violation code `V01-CRITICAL`, PIN `560001` and Critical urgency. Describe contamination near a food preparation area.
2. Submit the form. Copy the new report ID and confirm priority P1 and Zone 5. In **User dashboard**, search by ID and open the report to compare the DFA and regex verdicts.
3. In **Handler desk**, locate the report and change Assigned to In Progress, then Resolved. Reopen the report through the dashboard and check the history. Export JSON or CSV, or use Print / Save PDF.
4. In **Routing management**, compare each officer's load and capacity. In **Analytics**, compare the category, zone and assignment totals. The initial 24 examples include 23 accepted reports and one rejection. Two valid reports with unconfigured PIN prefixes wait for correction.

## Design and limits

- React components in `client/src` implement the five views. Vite builds them to `dist`. The production build uses relative API requests.
- `server/validation.js` checks both identifiers with independent deterministic finite automata and regular expressions. The category precedence is Critical, Major, Minor, Advisory, Passed. Description matching uses keywords and may miss context.
- `server/dispatch.js` checks the first PIN digit against six zones. The eligible local officer with the fewest open cases takes the case. The district officer wins ties. Critical reports can use another zone if required. The maximum is ten open cases per officer.
- `server/app.js` implements submission, filtering, status updates, roster changes and MongoDB aggregation. `server/models.js` keeps a report, its routing decision and history in one document. Handler availability and capacity live in a separate collection. Changes to capacity and resolutions trigger queue retries.
- Run one API process per database. The single Node process serializes assignments. When a batch is interrupted, the next start retries eligible pending reports. Unknown PIN prefixes require manual correction. The application has no user authentication or roles. Use synthetic data for this local demonstration.

## Development and tests

Node 26.13.1 and npm 11.20.0 were used on Windows. The project includes its own MongoDB Community 8.0.40 runtime on this computer. For a fresh Windows checkout, use Node 26, run `npm ci`, then `npm run build`. Extract the [MongoDB Community Windows x64 archive](https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-8.0.40.zip) inside `.runtime` so the executable is at `.runtime/<archive folder>/bin/mongod.exe`. The archive SHA-256 is `24f564e8287ffde78bf7504452ca077f81e3f9f80412fac52b278691da9b2720`.

| Command | Purpose |
| --- | --- |
| `npm start` | Start the local demo, including MongoDB |
| `npm run dev` | Start the Vite developer interface on port 5173 alongside the demo API |
| `npm run build` | Rebuild the React interface after source edits |
| `npm test` | Run the API and validation suite with the local MongoDB server running |
| `npm run test:browser` | Use installed Microsoft Edge to exercise a separate temporary database |
| `npm run seed` | Add any missing sample reports to the running local demo |
| `npm run serve` | Use an already running MongoDB server with MONGO_URI and optional PORT. Set SEED_DEMO=1 to include examples. |

Both integration suites use unique test databases and remove them at the end. The demo does not require Python, an Atlas account or an internet connection after setup. Use `.data/mongodb.log` to diagnose database startup problems.
