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

  static const _navItems = [
    BmsNavItem(
        key: 'overview', label: 'Overview', icon: Icons.grid_view_outlined),
    BmsNavItem(
      key: 'business_network',
      label: 'Business Network',
      icon: Icons.hub_outlined,
      children: [
        BmsNavItem(
            key: 'organisations',
            label: 'Organisations',
            icon: Icons.corporate_fare_outlined),
        BmsNavItem(
            key: 'builders',
            label: 'Builders',
            icon: Icons.engineering_outlined),
        BmsNavItem(
            key: 'hierarchy',
            label: 'Network Hierarchy',
            icon: Icons.account_tree_outlined),
      ],
    ),
    BmsNavItem(
      key: 'properties',
      label: 'Properties',
      icon: Icons.domain_outlined,
      sectionBefore: 'Workspace',
      children: [
        BmsNavItem(
            key: 'projects', label: 'Projects', icon: Icons.work_outline),
        BmsNavItem(
            key: 'project_handover', label: 'Project Handover', icon: Icons.swap_horiz_outlined),
        BmsNavItem(
            key: 'societies',
            label: 'Societies',
            icon: Icons.apartment_outlined),
        BmsNavItem(
            key: 'towers_flats',
            label: 'Towers & Flats',
            icon: Icons.domain_outlined),
        BmsNavItem(
            key: 'residential', label: 'Residents', icon: Icons.home_outlined),
      ],
    ),
    BmsNavItem(
      key: 'infrastructure',
      label: 'Water & Equipment',
      icon: Icons.water_drop_outlined,
      children: [
        BmsNavItem(
            key: 'devices',
            label: 'Registered Equipment',
            icon: Icons.sensors_outlined),
        BmsNavItem(
            key: 'equipment_history',
            label: 'Lifecycle History',
            icon: Icons.history_toggle_off_outlined),
      ],
    ),
    BmsNavItem(
      key: 'people_access',
      label: 'People & Access',
      icon: Icons.people_outline,
      children: [
        BmsNavItem(
            key: 'users',
            label: 'Administrators',
            icon: Icons.manage_accounts_outlined),
        BmsNavItem(
            key: 'invitations', label: 'Invitations', icon: Icons.mail_outline),
        BmsNavItem(
            key: 'staff',
            label: 'Staff & Technicians',
            icon: Icons.badge_outlined),
      ],
    ),
    BmsNavItem(
      key: 'activity_reports',
      label: 'Activity & Reports',
      icon: Icons.bar_chart_outlined,
      children: [
        BmsNavItem(
            key: 'reports', label: 'Reports', icon: Icons.bar_chart_outlined),
        BmsNavItem(
            key: 'activity',
            label: 'Activity & Audit',
            icon: Icons.history_outlined),
      ],
    ),
    BmsNavItem(
        key: 'settings', label: 'Settings', icon: Icons.settings_outlined),
  ];

  /// Distributor-wide menu items open their full-page directories directly.
  /// Individual Society workspaces (the redesigned Society screens) are opened
  /// from a directory row's "Open Workspace" action, never via a selection pop-up.
  Future<void> _selectTab(String tab) async {
    setState(() { _tab = tab; _searchTarget = null; _overviewVersion++; });
  }

  /// Opens one Society's redesigned workspace as a full-screen route.
  Future<void> _openSocietyWorkspace(String societyId, {String tab = 'overview', String? towerId}) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) =>
      SocietyWorkspaceShell(societyId: societyId, initialTab: tab, initialTowerId: towerId)));
    if (mounted) setState(() => _overviewVersion++); // refresh counts after workspace mutations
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
        if (_searchType == 'organisation' || _searchType == 'sub-organisation') {
          return OrganisationShell(organisationId: _searchId, isSubOrganisation: _searchType == 'sub-organisation');
        }
        return const OrganisationsScreen();
      case 'builders':
        if (_searchType == 'builder' || _searchType == 'sub-builder') {
          return BuilderShell(builderId: _searchId, isSubBuilder: _searchType == 'sub-builder');
        }
        return const BuildersScreen();
      case 'hierarchy':
        return HierarchyExplorerScreen(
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
      selectedKey: _tab,
      onSelectTab: _selectTab,
      onSearchTap: (query) => setState(() { _searchQuery = query; _tab = 'search'; }),
      body: _buildBody(),
    );
  }
}
