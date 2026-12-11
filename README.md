# SAARK BMS — Multi-Tenant Building Management System

Developed for **Saark Exploration Private Limited**.

For full architecture, ERD, RBAC matrix, and screen structure, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 1. Prerequisites

- **Node.js** v20+ & **npm**
- **Flutter SDK** 3.19+ & **Dart** 3.3+ (for Flutter Web & Android builds)

---

## 2. Backend Setup (NestJS + SQLite + Swagger)

```bash
cd backend
npm install
npm run build
npm run start:prod
```

- **API Base URL**: `http://localhost:3000`
- **Swagger / OpenAPI Docs**: `http://localhost:3000/api/docs`
- **SQLite Database**: `backend/saark_bms.sqlite` (auto-created and seeded on first boot)

### Demo Login Credentials

- **Username**: `superadmin` (or `superadmin@saark.in`)
- **Password**: `Saark@123`

On first startup, the backend automatically seeds:
- Default Distributor: **Saark Exploration Private Limited**
- Sample Organisation: **ABC Organisation**
- Sample Society: **Green Valley Society**
- Sample Tower: **Tower A**
- Sample Device: **Water Level Sensor** (`Connection Status: Not Connected`)

---

## 3. Frontend Setup (Flutter Web & Android)

```bash
cd frontend
flutter pub get
flutter run -d chrome
# Or for Android:
flutter run -d android
```

---

## 4. Testing Procedures

1. Start the backend (`npm run start:prod` in `backend/`).
2. Open Swagger at `http://localhost:3000/api/docs` or launch the Flutter Web app.
3. Log in with `superadmin` / `Saark@123`.
4. Verify dynamic dashboard counts, Hierarchy Explorer tree, Distributor/Organisation limit enforcement, and Device configuration (`Not Connected` hardware status).
