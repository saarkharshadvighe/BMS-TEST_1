import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builders_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/distributor_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/equipment_history_screen.dart';
import 'package:saark_bms_frontend/features/search/presentation/global_search_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/hierarchy_explorer_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/invitations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisations_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/projects_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/project_handover_screen.dart';
import 'package:saark_bms_frontend/features/reports/presentation/reports_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/settings/presentation/settings_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/staff_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/users_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/organisation_shell.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/join_requests_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_role_config.dart';

class DistributorShell extends StatefulWidget {
  const DistributorShell({super.key});

  @override
  State<DistributorShell> createState() => _DistributorShellState();
}

class _DistributorShellState extends State<DistributorShell> {
  String _tab = 'overview';
  Map<String, dynamic>? _searchTarget;
  String _searchQuery = '';
  String? get _searchType => _searchTarget == null ? null : _searchTarget!['type']?.toString();
  String? get _searchId => _searchTarget == null ? null : _searchTarget!['id']?.toString();

  // Sidebar comes from the shared role config (identical to the previous static list).
  static final _navItems = businessNavFor(BusinessRole.distributor);

  /// Distributor-wide menu items open their full-page directories directly.
  /// Individual Society workspaces (the redesigned Society screens) are opened
  /// from a directory row's "Open Workspace" action, never via a selection pop-up.
  /// Pending join requests for the sidebar badge; null until loaded or if unavailable.
  int? _pendingJoinRequests;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadPendingJoinRequests());
  }

  Future<void> _loadPendingJoinRequests() async {
    try {
      final res = await context.read<AuthProvider>().api.get('/distributor/join-requests');
      final count = (res is List ? res : const [])
          .where((r) => r is Map && r['status']?.toString().toUpperCase() == 'PENDING')
          .length;
      if (mounted) setState(() => _pendingJoinRequests = count);
    } catch (_) {
      // The badge is optional; never invent a count.
    }
  }

  Future<void> _selectTab(String tab) async {
    setState(() { _tab = tab; _searchTarget = null; _overviewVersion++; });
    _loadPendingJoinRequests();
  }

  /// Opens one Society's redesigned workspace as a full-screen route.
  Future<void> _openSocietyWorkspace(String societyId, {String tab = 'overview', String? towerId}) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) =>
      SocietyWorkspaceShell(societyId: societyId, initialTab: tab, initialTowerId: towerId)));
    if (mounted) setState(() => _overviewVersion++); // refresh counts after workspace mutations
  }

  /// Opens an Organisation/Builder workspace found by search as a full-screen route.
  Future<void> _openBusinessWorkspace(Map<String, dynamic> result) async {
    final type = result['type']?.toString();
    final id = result['id'].toString();
    final name = result['name']?.toString();
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) =>
      type == 'organisation' || type == 'sub-organisation'
          ? OrganisationShell(organisationId: id, organisationName: name, isSubOrganisation: type == 'sub-organisation')
          : BuilderShell(builderId: id, builderName: name, isSubBuilder: type == 'sub-builder')));
    if (mounted) setState(() => _overviewVersion++);
  }

  int _overviewVersion = 0;

  Widget _buildBody() {
    switch (_tab) {
      case 'overview':
      case 'business_network':
        return DistributorDashboardScreen(
          key: ValueKey(_overviewVersion), onNavigateTab: _selectTab,
        );
      case 'organisations':
        return const OrganisationsScreen();
      case 'builders':
        return const BuildersScreen();
      case 'hierarchy':
        // Original column explorer, fed by the scoped network tree
        // (GET /hierarchy/network): the whole Distributor network.
        return HierarchyExplorerScreen(
          networkScoped: true,
          onOpenSettings: () => setState(() => _tab = 'settings'),
        );
      case 'projects':
        return const ProjectsScreen();
      case 'project_handover':
        return const ProjectHandoverScreen();
      case 'properties':
      case 'societies':
        return SocietiesScreen(organisationId: _searchType == 'organisation' ? _searchId : null, builderId: (_searchType == 'builder' || _searchType == 'sub-builder') ? _searchId : null);
      case 'towers_flats':
        return const TowersScreen();
      case 'residential':
        return const ResidentsScreen();
      case 'infrastructure':
      case 'devices':
        return const DevicesScreen();
      case 'equipment_history':
        return const EquipmentHistoryScreen();
      case 'people_access':
      case 'users':
        return const UsersScreen();
      case 'invitations':
        return const InvitationsScreen();
      case 'join_requests':
        return JoinRequestsScreen(onPendingCount: (n) { if (mounted && n != _pendingJoinRequests) setState(() => _pendingJoinRequests = n); });
      case 'staff':
        return const StaffScreen();
      case 'reports':
        return ReportsScreen(onNavigate: _selectTab);
      case 'activity_reports':
      case 'activity':
        return const AuditLogsScreen();
      case 'search':
        return GlobalSearchScreen(initialQuery: _searchQuery, onSelect: (result) {
          final type = result['type']?.toString();
          if (type == 'society' && result['id'] != null) {
            // Full-screen Society workspace (own sidebar), avoiding a nested shell.
            _openSocietyWorkspace(result['id'].toString());
            return;
          }
          if (result['id'] != null && const ['organisation', 'sub-organisation', 'builder', 'sub-builder'].contains(type)) {
            // Full-screen child workspace (its own sidebar + "Viewing … as …" banner), not nested.
            _openBusinessWorkspace(result);
            return;
          }
          setState(() {
            _searchTarget = result;
            _tab = type == 'organisation' || type == 'sub-organisation' ? 'organisations' : type == 'builder' || type == 'sub-builder' ? 'builders' : type == 'society' ? 'societies' : 'hierarchy';
          });
        });
      case 'settings':
        return const SettingsScreen();
      default:
        return DistributorDashboardScreen(
          key: ValueKey(_overviewVersion), onNavigateTab: _selectTab,
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final companyName = brand.companyName.isNotEmpty
        ? brand.companyName
        : 'Distributor Workspace';
    return BusinessWorkspaceShell(
      workspaceName: companyName,
      workspaceType: 'Distributor',
      breadcrumbPrefix: 'Network Control Centre / Business Network',
      sidebarWidth: 240,
      refined: true,
      footerKeys: const ['settings'],
      navItems: _navItems,
      navBadges: {if (_pendingJoinRequests != null) 'join_requests': _pendingJoinRequests!},
      selectedKey: _tab,
      onSelectTab: _selectTab,
      onSearchTap: (query) => setState(() { _searchQuery = query; _tab = 'search'; }),
      body: _buildBody(),
    );
  }
}
