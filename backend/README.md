

> **Note:** The `migration:show` and `migration:run` scripts in `package.json` target local SQLite + compiled `dist/` only and must be updated to use the shared DataSource config before moving to PostgreSQL.


## Environment Variables & Phone Testing
- `FRONTEND_URL` (default `http://127.0.0.1:8080`, set to `http://<PC-LAN-IP>:8080` for phone testing)
- `SMTP_HOST` (default `127.0.0.1`), `SMTP_PORT` (default `1025`, Mailpit), `MAIL_FROM_ADDRESS`
- Flutter LAN run: `flutter run -d web-server --web-port 8080 --web-hostname 0.0.0.0 --dart-define=API_BASE_URL=http://<PC-LAN-IP>:3000`
- Production TODOs: read allowed CORS origins from env, configure SPA `index.html` fallback for `/activate`, and point `migration:show` / `migration:run` to the shared PostgreSQL DataSource.
