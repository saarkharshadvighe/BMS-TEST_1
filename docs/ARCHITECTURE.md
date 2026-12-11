# SAARK BMS — Architecture, Schema & Design Plan

## 1. Application Architecture

SAARK BMS is a multi-tenant Building Management System designed for **Saark Exploration Private Limited** with a five-level business/physical hierarchy and a decoupled, scope-based RBAC user model:

```
Platform (Super Admin)
 └── Distributor (e.g., Saark Exploration Private Limited)
      └── Organisation (e.g., ABC Organisation)
           └── Society (e.g., Green Valley Society)
                └── Tower (e.g., Tower A)
                     └── Devices (Sensors, Meters, Controllers)
```

### Backend (`backend/`)
- **Framework**: NestJS (TypeScript)
- **API**: RESTful API with OpenAPI/Swagger (`/api/docs`)
- **Database**: SQLite (`saark_bms.sqlite`) via TypeORM repository pattern (swappable to PostgreSQL by changing TypeORM datasource config)
- **Auth & Security**: JWT authentication, `bcryptjs` password hashing, `Guards` + `@Roles()` / scope enforcement on every endpoint
- **Audit Logging**: Transactional/interceptor-driven audit logs excluding sensitive fields
- **Future Hardware Layer**: Decoupled `CommunicationModule` with interfaces for MQTT, LoRaWAN, and Modbus RTU/TCP, plus a clearly labelled **Simulation Mode** (never faking hardware connections).

### Frontend (`frontend/`)
- **Framework**: Flutter & Dart (targeting Flutter Web and Android)
- **State Management**: `provider`
- **Networking**: `http` client with JWT token interceptor & error handling
- **Responsive Layout**:
  - Desktop/Web: Collapsible dark sidebar + top bar + main workspace
  - Mobile/Android: Navigation drawer + responsive cards + vertically stacked forms
- **White-Label Branding**: Dynamic `ThemeProvider` applying Organisation → Distributor → SAARK default branding.

---

## 2. Folder Structure

```
BMS-TEST_1/
├── docs/
│   └── ARCHITECTURE.md
├── backend/
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── common/              # Guards, decorators, enums, interceptors
│   │   ├── database/            # TypeORM config, seed service
│   │   ├── auth/                # Login, JWT strategy, current user
│   │   ├── users/               # Central Users + UserRoleAssignments
│   │   ├── distributors/        # Distributor CRUD + org limits
│   │   ├── organisations/       # Organisation CRUD + device limits
│   │   ├── societies/           # Society CRUD + dashboard stats
│   │   ├── towers/              # Tower CRUD
│   │   ├── devices/             # Device CRUD + Master/Slave controller refs
│   │   ├── hierarchy/           # Dynamic tree explorer & platform stats
│   │   ├── audit-logs/          # Audit trail & JSON export
│   │   └── communication/       # Future MQTT/LoRaWAN/Modbus interfaces + Sim
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── lib/
│   │   ├── main.dart
│   │   ├── core/                # Theme, API client, constants, models
│   │   ├── providers/           # AuthProvider, ThemeProvider, HierarchyProvider
│   │   ├── widgets/             # AppShell, Sidebar, TopBar, StatCard, StatusBadge
│   │   └── screens/             # Login, Dashboard, HierarchyExplorer, Distributors,
│   │                            # Organisations, Societies, Towers, Devices, Users,
│   │                            # AuditLogs, Settings
│   └── pubspec.yaml
└── README.md
```

---

## 3. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    DISTRIBUTORS ||--o{ ORGANISATIONS : "has many (org_limit)"
    ORGANISATIONS ||--o{ SOCIETIES : "has many"
    SOCIETIES ||--o{ TOWERS : "has many"
    TOWERS ||--o{ DEVICES : "has many"
    MASTER_CONTROLLERS ||--o{ SLAVE_CONTROLLERS : "manages"
    SLAVE_CONTROLLERS ||--o{ DEVICES : "linked to"
    USERS ||--o{ USER_ROLE_ASSIGNMENTS : "has roles"
    ROLES ||--o{ USER_ROLE_ASSIGNMENTS : "assigned in"
    USERS ||--o{ AUDIT_LOGS : "performs"

    DISTRIBUTORS {
        uuid id PK
        string name
        string owner_name
        string address
        string city
        string state
        string pincode
        boolean is_enabled
        int organisations_limit
        string logo_url
        string theme
        string primary_color
        string secondary_color
        string website
        string contact_admin
        string contact_support
        string contact_email
    }
    ORGANISATIONS {
        uuid id PK
        uuid distributor_id FK
        string name
        string address
        string pincode
        string contact
        int device_limit
        boolean is_enabled
        boolean is_paid
        string logo_url
        string theme_url
        string primary_color
        string secondary_color
    }
    SOCIETIES {
        uuid id PK
        uuid distributor_id FK
        uuid organisation_id FK
        string name
        string address
        string city
        string postal_code
        string contact_number
        string email
        string head_name
        boolean is_enabled
    }
    TOWERS {
        uuid id PK
        uuid society_id FK
        string name
        string code
        int floors
        int flats
        string description
        boolean is_enabled
    }
    DEVICES {
        uuid id PK
        uuid tower_id FK
        string name
        string device_type
        string master_address
        string slave_address
        int fetching_interval
        string fetching_interval_unit
        string data_address
        int register_count
        string config_status
        string connection_status
        boolean is_enabled
    }
```

---

## 4. Role & Permission Matrix

| Capability | Super Admin | Distributor Admin | Organisation Admin | Society Admin | Viewer |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Manage Distributors | All | Read Own | - | - | Read Scoped |
| Manage Organisations | All | Own Distributor | Read/Edit Own | - | Read Scoped |
| Manage Societies | All | Own Distributor | Own Organisation | Read/Edit Own | Read Scoped |
| Manage Towers | All | Own Distributor | Own Organisation | Own Society | Read Scoped |
| Manage Devices | All | Own Distributor | Own Organisation | Own Society | Read Scoped |
| Manage Users | All | ≤ Own Scope | ≤ Own Scope | ≤ Own Society | - |
| View Audit Logs | All | Own Scope | Own Scope | Own Scope | - |
| Export JSON | All | Own Scope | Own Scope | - | - |

---

## 5. Screen & Navigation Structure

- **Login Screen**: Email/Username + Password, demo quick-fill hints
- **Dashboard**: Dynamic summary cards, recent activity, quick navigation
- **Hierarchy Explorer**: Expandable/collapsible tree with search, breadcrumbs, inline add-child
- **Distributors**: Searchable list, Add/Edit Distributor form, org limit usage bar
- **Organisations**: Filtered by distributor, Add/Edit Organisation form, device limit usage bar, `is_paid` toggle
- **Societies**: Filtered by organisation, Add/Edit Society form, Society Dashboard
- **Towers**: Filtered by society, Add/Edit Tower form, device counts
- **Devices**: Filtered by tower, Add/Edit Device form (6 mandatory fields + helper text), Device Details page (Config Status vs Connection Status: `Not Connected`)
- **Users & Roles**: Central user list, dynamic scope-based Add User form
- **Audit Logs**: Filterable activity table + JSON export
- **Settings**: Branding preview, simulation mode toggle, system info
