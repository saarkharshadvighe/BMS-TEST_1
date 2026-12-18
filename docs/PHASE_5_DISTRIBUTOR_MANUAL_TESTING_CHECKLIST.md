# Phase 5 Distributor manual testing checklist

Prepared 2026-12-15. Run against a preserved development database with authenticated Distributor administrator accounts. Do not reset data. Record the account, network, URL, result and evidence for every row.

| Area | Manual action | Expected result | Negative / scope check |
|---|---|---|---|
| Access | Sign in, sign out, refresh, and use browser back/forward | Distributor branding and shell remain stable; protected routes require login | Wrong password and expired session are rejected |
| Organisation | Create/edit Organisation and invite its administrator | Invitation is pending, scoped to the selected Distributor and visible after reload | Duplicate pending invite and outside-network parent are rejected |
| Sub-organisation | Create/edit one direct Sub-organisation | Parent name and scope are retained; second-level creation is unavailable/rejected | Sixth direct child and nested child are rejected |
| Builder | Create/edit Builder and invite its administrator | Builder appears in the Distributor network with scoped invitation | Builder outside the Distributor is rejected |
| Sub-builder | Create/edit one direct Sub-builder and invite its administrator | Parent Builder is preserved; sub-builder scope is exact | Sixth child and nested sub-builder are rejected |
| Navigation | Select a search result for Organisation, Sub-organisation, Builder, Sub-builder and Society | Destination opens the authorized context, not a blank/default directory | Result from another network is not visible/openable |
| Projects | Create/edit a project under an Organisation or Builder | Owner is shown; ownership cannot be changed by edit | Missing owner, duplicate code rules if applicable, and outside owner are rejected |
| Handover | Request and accept Organisation↔Builder project handover, including Sub-builder target | Pending/completed status, owner and history survive reload | Non-target administrator cannot accept; duplicate/completed request is rejected |
| Society | Create/edit Organisation-owned and Builder-owned Society | Parent, code and address persist; Society Head actions are available to authorized parent | Outside-network parent and duplicate society code are rejected |
| Tower/Flat | Create/edit Tower, generate flats, open Tower/Flat details | Floors/flats persist without deleting existing records | Duplicate tower/flat generation does not overwrite records |
| Society Head | Send, resend, revoke, activate, replace and inspect appointment history | Pending/active/revoked states and history are accurate | Failed activation leaves the current Head and old assignment intact |
| Residents | Join existing flat, approve/reject, open resident and flat detail | Pending approval is scoped to the Society; approved resident and equipment details are real | Resident cannot self-approve or access another Society |
| Equipment | Browse registered/unassigned/allocated equipment, open details and history | MAC, parent hierarchy, allocation and commissioning states reflect stored data | Distributor cannot register/configure hardware; no fake telemetry appears |
| Issues/Maintenance | Report equipment issue and inspect staff/maintenance lists | Complaint and maintenance rows stay within Distributor scope | Outside-network device/society is rejected |
| People | Open Administrators, Invitations and Staff & Technicians | Residents are absent from Administrators; roles, status and workspace are readable | Viewer/resident cannot manage accounts or invitations |
| Reports/Audit | Open Reports and Activity & Audit; search locally | Counts are honest, audit is read-only and timestamps are readable | Failed source is not rendered as zero; another network is absent |
| Settings | Save branding/account settings and reload | Distributor branding remains dynamic and persisted | SAARK branding is not shown inside the Distributor network |
| Cross-network | Repeat key reads using a second Distributor account | Each account sees only its own network and permitted descendants | IDs pasted into query parameters cannot bypass backend scope |

## Evidence and exit criteria

- Capture screenshots or request/response evidence only after removing passwords, tokens and personal secrets.
- Mark a row **Pass** only after a reload confirms persistence and the negative/scope check has been exercised.
- Any failure should include role, network, route, action, expected result, actual result and timestamp.
- Automated verification remains the source of truth for regression coverage; this checklist is the final authenticated browser/Mailpit gate.
