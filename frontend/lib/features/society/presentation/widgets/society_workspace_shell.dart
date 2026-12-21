import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/maintenance_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/notices_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/residents_issues_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/society_flat_details_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/society_head_approvals_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/society_operations_centre_screen.dart';
import 'package:saark_bms_frontend/features/society/presentation/society_towers_flats_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/staff_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/tower_form_screen.dart';
import 'society_workspace_kit.dart';
import 'society_code_copy.dart';

/// UI permission hints mirroring the backend @Roles contracts. The backend
/// remains authoritative: these only decide which controls are shown.
class SocietyPermissions {
  final String role;
  const SocietyPermissions(this.role);

  static const _admins = {'super_admin', 'distributor_admin', 'organisation_admin', 'builder_admin', 'subbuilder_admin'};
  /// Administrators who build: the Distributor only onboards and oversees.
  static const _builders = {'super_admin', 'organisation_admin', 'builder_admin', 'subbuilder_admin'};

  /// The Distributor sees everything in its network but changes nothing below
  /// its own Organisations and Builders (the backend returns 403).
  bool get viewOnly => role == 'distributor_admin';
  /// towers/flats POST/PATCH/DELETE roles.
  bool get manageProperty => _builders.contains(role) || role == 'society_admin';
  /// residential pending-approvals (read) roles.
  bool get viewPendingApprovals => const {'super_admin', 'distributor_admin', 'organisation_admin', 'society_admin'}.contains(role);
  /// residential approve/reject/revoke roles.
  bool get reviewMembership => const {'super_admin', 'organisation_admin', 'society_admin'}.contains(role);
  /// societies/:id/appoint-head (and head/reset-password) roles. The
  /// Distributor only views Society Heads; its Organisations and Builders
  /// appoint them with credentials.
  bool get appointHead => const {'super_admin', 'organisation_admin', 'builder_admin'}.contains(role);
  /// societies/:id/replace-head and revoke-head roles.
  bool get replaceOrRevokeHead => _builders.contains(role);
  /// admin/invitations resend/revoke roles.
  bool get manageInvitations => _admins.contains(role);
  /// staff list roles.
  bool get viewStaff => _admins.contains(role) || role == 'society_admin';
  /// notices publish / maintenance create (service rejects viewer/staff/technician).
  bool get manageOperations => _admins.contains(role) || role == 'society_admin';
}

String swRoleLabel(String? role) => switch (role) {
      'super_admin' => 'SAARK Super Admin',
      'distributor_admin' => 'Distributor Administrator',
      'organisation_admin' => 'Organisation Administrator',
      'builder_admin' => 'Builder Administrator',
      'subbuilder_admin' => 'Sub-builder Administrator',
      'society_admin' => 'Society Head',
      _ => role ?? 'User',
    };

String _contextLabel(String? portal) => switch (portal) {
      'society_head' => 'Society Head',
      'distributor' => 'Distributor View · View only',
      'organisation' => 'Organisation View',
      'builder' => 'Builder View',
      'platform_admin' => 'Platform View',
      _ => 'Administrator View',
    };

/// Shared by assigned Society Heads and authorised parent administrators. The
/// signed-in user's own role and session are used throughout.
class SocietyWorkspaceShell extends StatefulWidget {
  final String societyId;
  final String initialTab;
  final bool standalone;
  /// Optional Tower to pre-select on the Towers & Flats page (e.g. from the Distributor-wide Towers directory).
  final String? initialTowerId;
  const SocietyWorkspaceShell({super.key, required this.societyId, this.standalone = false, this.initialTab = 'overview', this.initialTowerId});

  @override
  State<SocietyWorkspaceShell> createState() => _SocietyWorkspaceShellState();
}

class _SocietyWorkspaceShellState extends State<SocietyWorkspaceShell> {
  late String _tab = widget.initialTab;
  late String? _selectedTowerId = widget.initialTowerId;
  String? _lastFlatId;
  Map<String, dynamic>? _openFlat; // {id, towerId, towerName, floorNumber, flatNumber}
  int _refresh = 0;

  Map<String, dynamic>? _society;
  String? _parentName;
  String? _parentType;
  bool _loading = true;
  String? _error;

  static const _nav = <(String, String, IconData)>[
    ('overview', 'Overview', Icons.space_dashboard_outlined),
    ('towers', 'Towers & Flats', Icons.domain_outlined),
    ('residents', 'Residents / Approvals', Icons.people_alt_outlined),
    ('equipment', 'Equipment', Icons.settings_input_component_outlined),
    ('staff', 'Staff', Icons.badge_outlined),
    ('maintenance', 'Maintenance', Icons.build_outlined),
    ('complaints', 'Residents Issues', Icons.report_problem_outlined),
    ('notices', 'Notices', Icons.campaign_outlined),
    ('activity', 'Activity', Icons.receipt_long_outlined),
  ];

  @override
  void initState() {
    super.initState();
    _loadContext();
  }

  Future<void> _loadContext() async {
    setState(() { _loading = true; _error = null; });
    final api = context.read<AuthProvider>().api;
    try {
      final soc = Map<String, dynamic>.from(await api.get('/societies/${widget.societyId}') as Map);
      String? parentName;
      String? parentType;
      try {
        if (soc['builderId'] != null) {
          final b = await api.get('/builders/${soc['builderId']}');
          parentName = (b as Map)['name']?.toString();
          parentType = b['parentBuilderId'] != null ? 'Sub-builder' : 'Builder';
        } else if (soc['organisationId'] != null) {
          final o = await api.get('/organisations/${soc['organisationId']}');
          parentName = (o as Map)['name']?.toString();
          parentType = o['parentOrganisationId'] != null ? 'Sub-organisation' : 'Organisation';
        }
      } catch (_) {
        // Parent name is contextual only; the Society itself loaded with authorisation.
      }
      if (!mounted) return;
      setState(() { _society = soc; _parentName = parentName; _parentType = parentType; _loading = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

  bool _createOnOpen = false;
  void _go(String tab) => setState(() {
    _createOnOpen = tab == 'new_task' || tab == 'new_notice';
    _tab = switch (tab) {
      'new_task' => 'maintenance',
      'new_notice' => 'notices',
      _ => tab,
    };
    _openFlat = null;
    _refresh++;
  });

  void _openTower(String towerId) => setState(() { _selectedTowerId = towerId; _tab = 'towers'; _openFlat = null; });

  void _openFlatDetails(Map<String, dynamic> flat) => setState(() { _openFlat = flat; _lastFlatId = flat['id']?.toString(); _selectedTowerId = flat['towerId']?.toString() ?? _selectedTowerId; });

  Future<void> _towerForm([Map<String, dynamic>? existing]) async {
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => TowerFormScreen(
        existing: existing,
        societies: [if (_society != null) _society!],
        lockedSocietyId: widget.societyId,
        lockedSocietyName: _society?['name']?.toString(),
      ),
    ));
    if (saved == true && mounted) setState(() => _refresh++);
  }

  Future<void> _search() async {
    final api = context.read<AuthProvider>().api;
    final id = Uri.encodeQueryComponent(widget.societyId);
    final results = <(String, VoidCallback)>[];
    var incomplete = false;
    Future<List<Map>> rows(String path) async {
      try {
        return (await api.get(path) as List).whereType<Map>().toList();
      } catch (_) {
        incomplete = true;
        return [];
      }
    }

    Future<void> index() async {
      final groups = await Future.wait([
        rows('/towers?societyId=$id'),
        rows('/users?societyId=$id'),
        rows('/maintenance?societyId=$id'),
      ]);
      for (final t in groups[0]) {
        final towerId = t['id'].toString();
        results.add(('Tower - ${t['name']}', () => _openTower(towerId)));
        for (final f in await rows('/flats?towerId=${Uri.encodeQueryComponent(towerId)}')) {
          results.add(('Flat ${f['flatNumber']} - ${t['name']}', () {
            _tab = 'towers';
            _openFlatDetails({...Map<String,dynamic>.from(f), 'towerId': towerId});
          }));
        }
      }
      for (final user in groups[1]) {
        for (final a in (user['assignments'] as List? ?? []).whereType<Map>()) {
          if (a['societyId'] != widget.societyId || a['role'] != 'viewer' ||
              a['flatId'] == null || a['isEnabled'] == false) {
            continue;
          }
          results.add(('${user['fullName']} - Flat ${a['flatNumber'] ?? ''}', () {
            _tab = 'towers';
            _openFlatDetails({'id': a['flatId'], 'towerId': a['towerId']});
          }));
        }
      }
      for (final task in groups[2]) {
        if (task['societyId'] == widget.societyId) {
          results.add(('Maintenance - ${task['title']}', () => _go('maintenance')));
        }
      }
    }

    final ready = index();
    var query = '';
    final action = await showDialog<VoidCallback>(context: context, builder: (ctx) =>
      StatefulBuilder(builder: (_, update) => AlertDialog(
        title: TextField(autofocus: true,
          decoration: const InputDecoration(hintText: 'Search flats, residents, tasks...'),
          onChanged: (v) => update(() => query = v.trim().toLowerCase())),
        content: SizedBox(width: 460, height: 340, child: FutureBuilder<void>(
          future: ready, builder: (_, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) return const SwLoading();
            final matches = results.where((r) => r.$1.toLowerCase().contains(query)).toList();
            return ListView(children: [
              if (incomplete || snapshot.hasError) const Text('Some results are unavailable.'),
              if (matches.isEmpty) const Text('No matches in this society.'),
              for (final result in matches) ListTile(title: Text(result.$1),
                onTap: () => Navigator.pop(ctx, result.$2)),
            ]);
          })),
        actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close'))],
      )));
    if (mounted) action?.call();
  }

  void _exit() {
    if (widget.standalone) {
      context.read<AuthProvider>().logout();
      return;
    }
    if (Navigator.of(context).canPop()) Navigator.of(context).pop();
  }

  Widget _body(SocietyPermissions perms) {
    if (_openFlat != null) {
      return SocietyFlatDetailsScreen(
        key: ValueKey('flat-${_openFlat!['id']}-$_refresh'),
        flatId: _openFlat!['id'].toString(),
        society: _society!,
        perms: perms,
        onBack: () => setState(() => _openFlat = null),
        onNavigate: _go,
      );
    }
    final key = ValueKey('$_tab-$_refresh');
    final id = widget.societyId;
    switch (_tab) {
      case 'towers':
        return SocietyTowersFlatsScreen(
          key: key, societyId: id, society: _society!, perms: perms,
          selectedTowerId: _selectedTowerId, highlightedFlatId: _lastFlatId,
          onSelectTower: (t) => _selectedTowerId = t,
          onOpenFlat: _openFlatDetails,
          onAddTower: () => _towerForm(),
          onEditTower: (t) => _towerForm(t),
        );
      case 'residents':
        return SocietyHeadApprovalsScreen(key: key, societyId: id, society: _society!, perms: perms);
      case 'equipment':
        return DevicesScreen(key: key, societyId: id);
      case 'staff':
        return StaffScreen(key: key, societyId: id);
      case 'maintenance':
        return MaintenanceScreen(key: key, societyId: id, createOnOpen: _createOnOpen);
      case 'complaints':
        return ResidentsIssuesScreen(key: key, societyId: id);
      case 'notices':
        return NoticesScreen(key: key, societyId: id, createOnOpen: _createOnOpen);
      case 'activity':
        return AuditLogsScreen(key: key, societyId: id);
      default:
        return SocietyOperationsCentreScreen(
          key: key, societyId: id, society: _society!, perms: perms,
          onNavigate: _go, onOpenTower: _openTower, onAddTower: () => _towerForm(),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final brand = context.watch<BrandingProvider>();
    final role = auth.workspace?['role']?.toString() ?? '';
    final perms = SocietyPermissions(role);
    final nav = _nav.where((n) => n.$1 != 'staff' || perms.viewStaff).toList();
    final brandName = brand.displayName.isNotEmpty ? brand.displayName : brand.companyName.isNotEmpty ? '${brand.companyName} BMS' : 'BMS Workspace';
    final backLabel = widget.standalone ? 'Sign out' : auth.activePortal == 'distributor' ? 'Back to Distributor' : 'Back';

    final compact = MediaQuery.sizeOf(context).width < 1000;
    final sidebar = _Sidebar(
          societyName: _society?['name']?.toString() ?? 'Society',
          brandName: brandName,
          nav: nav,
          selected: _openFlat != null ? 'towers' : _tab,
          onSelect: (tab) {
            if (compact) Navigator.of(context).pop();
            _go(tab);
          },
          backLabel: backLabel,
          onBack: () {
            if (compact) Navigator.of(context).pop();
            _exit();
          },
        );
    return Scaffold(
      drawer: compact ? Drawer(width: 232, child: sidebar) : null,
      backgroundColor: SwColors.canvas,
      body: Row(children: [
        if (!compact) sidebar,
        Expanded(
          child: Column(children: [
            if (_openFlat == null)
              _Header(
                onSearch: _search,
                compact: compact,
                parentName: _parentName,
                parentType: _parentType,
                societyName: _society?['name']?.toString(),
                societyCode: _society?['societyCode']?.toString(),
                pageLabel: _tab == 'overview' ? null : nav.firstWhere((n) => n.$1 == _tab, orElse: () => _nav.first).$2,
                contextLabel: _contextLabel(auth.activePortal),
                userName: auth.user?['fullName']?.toString() ?? auth.user?['username']?.toString() ?? 'Signed-in user',
                roleLabel: swRoleLabel(role),
              ),
            Expanded(
              child: _loading
                  ? const SwLoading()
                  : _error != null
                      ? Padding(padding: const EdgeInsets.all(28), child: Column(children: [SwMessage('This Society could not be opened: $_error', error: true, onRetry: _loadContext)]))
                      : _body(perms),
            ),
          ]),
        ),
      ]),
    );
  }
}

class _Sidebar extends StatelessWidget {
  final String societyName;
  final String brandName;
  final List<(String, String, IconData)> nav;
  final String selected;
  final ValueChanged<String> onSelect;
  final String backLabel;
  final VoidCallback onBack;
  const _Sidebar({required this.societyName, required this.brandName, required this.nav, required this.selected, required this.onSelect, required this.backLabel, required this.onBack});

  @override
  Widget build(BuildContext context) => Container(
        width: 232,
        color: SwColors.sidebar,
        child: Material(
          type: MaterialType.transparency,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Container(
              height: 64,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Color(0xFF1E2D45)))),
              child: Row(children: [
                Container(
                  width: 30, height: 30, alignment: Alignment.center,
                  decoration: BoxDecoration(color: SwColors.primary, borderRadius: BorderRadius.circular(6)),
                  child: Text(swInitials(societyName), style: const TextStyle(fontFamily: SwText.heading, color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
                ),
                const SizedBox(width: 10),
                Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(societyName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: SwText.heading, color: Colors.white, fontWeight: FontWeight.w700, fontSize: 14)),
                  Text(brandName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: SwText.body, color: Color(0xFFDCE6F5), fontWeight: FontWeight.w600, fontSize: 11)),
                ])),
              ]),
            ),
            Expanded(
              child: ListView(padding: const EdgeInsets.fromLTRB(10, 12, 10, 12), children: [
                for (final n in nav)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(6),
                      onTap: () => onSelect(n.$1),
                      child: Container(
                        height: 32,
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        decoration: BoxDecoration(
                          color: selected == n.$1 ? SwColors.sidebarSelected : Colors.transparent,
                          borderRadius: BorderRadius.circular(6),
                          border: Border(left: BorderSide(color: selected == n.$1 ? SwColors.accent : Colors.transparent, width: 2)),
                        ),
                        child: Row(children: [
                          Icon(n.$3, size: 16, color: selected == n.$1 ? Colors.white : SwColors.sidebarText),
                          const SizedBox(width: 12),
                          Expanded(child: Text(n.$2, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontFamily: SwText.body, fontSize: 13, color: selected == n.$1 ? Colors.white : SwColors.sidebarText, fontWeight: selected == n.$1 ? FontWeight.w700 : FontWeight.w500))),
                        ]),
                      ),
                    ),
                  ),
              ]),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 0, 10, 14),
              child: OutlinedButton.icon(
                onPressed: onBack,
                icon: Icon(backLabel == 'Sign out' ? Icons.logout : Icons.arrow_back, size: 16),
                label: Text(backLabel, style: const TextStyle(fontFamily: SwText.body, fontWeight: FontWeight.w700, fontSize: 13)),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.white,
                  side: const BorderSide(color: Color(0xFF2C3E5A)),
                  minimumSize: const Size.fromHeight(38),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                ),
              ),
            ),
          ]),
        ),
      );
}

class _Header extends StatelessWidget {
  final String? parentName;
  final String? parentType;
  final String? societyName;
  final String? societyCode;
  final String? pageLabel;
  final String contextLabel;
  final String userName;
  final String roleLabel;
  final VoidCallback onSearch;
  final bool compact;
  const _Header({required this.compact, required this.onSearch, this.parentName, this.parentType, this.societyName, this.societyCode, this.pageLabel, required this.contextLabel, required this.userName, required this.roleLabel});

  @override
  Widget build(BuildContext context) {
    final narrow = MediaQuery.sizeOf(context).width < 680;
    final crumbs = <String>[if (!narrow && parentName != null) parentName!, societyName ?? 'Society', if (pageLabel != null) pageLabel!];
    return Container(
      height: 56,
      padding: const EdgeInsets.symmetric(horizontal: 22),
      decoration: const BoxDecoration(color: Colors.white, border: Border(bottom: BorderSide(color: SwColors.divider))),
      child: Row(children: [
        if (compact) const DrawerButton(),
        Expanded(
          child: Row(children: [
            for (var i = 0; i < crumbs.length; i++) ...[
              if (i > 0) const Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: Text('/', style: TextStyle(color: SwColors.textSecondary, fontSize: 13))),
              Flexible(
                child: Tooltip(
                  message: i == 0 && parentType != null ? parentType! : '',
                  child: Text(crumbs[i], maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontFamily: SwText.body, fontSize: 12.5, color: i == crumbs.length - 1 ? SwColors.text : SwColors.textSecondary, fontWeight: i == crumbs.length - 1 ? FontWeight.w700 : FontWeight.w500)),
                ),
              ),
            ],
            const SizedBox(width: 10),
            // "Distributor View · View only" scales down rather than overflow.
            if (!narrow)
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: SwBadge(contextLabel, key: const ValueKey('society-context-badge'), tone: SwTone.selected),
                ),
              ),
            // Joining code residents use, always one click from copying.
            if (hasSocietyCode(societyCode)) ...[
              const SizedBox(width: 10),
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: SocietyCodeBadge(code: societyCode, compact: true),
                ),
              ),
            ],
          ]),
        ),
        if (narrow || MediaQuery.sizeOf(context).width < 1100)
          IconButton(tooltip: 'Search society', onPressed: onSearch, icon: const Icon(Icons.search))
        else
          SizedBox(width: 212, height: 34, child: OutlinedButton.icon(
            onPressed: onSearch,
            icon: const Icon(Icons.search, size: 16),
            label: const Text('Search flats, residents, tasks...', style: SwText.secondary),
            style: OutlinedButton.styleFrom(backgroundColor: SwColors.subtle, side: const BorderSide(color: SwColors.border), padding: const EdgeInsets.symmetric(horizontal: 6), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(7))),
          )),
        Container(width: 1, height: 32, color: SwColors.divider, margin: const EdgeInsets.symmetric(horizontal: 16)),
        CircleAvatar(radius: 15, backgroundColor: SwColors.primary, child: Text(swInitials(userName), style: const TextStyle(fontFamily: SwText.heading, fontSize: 11, fontWeight: FontWeight.w700, color: Colors.white))),
        const SizedBox(width: 10),
        if (!narrow) ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 170),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(userName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: SwText.body, fontSize: 13, fontWeight: FontWeight.w700, color: SwColors.text)),
            Text(roleLabel, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary),
          ]),
        ),
      ]),
    );
  }
}
