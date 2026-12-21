import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'business_lifecycle_actions.dart';
import 'package:saark_bms_frontend/features/platform/presentation/audit_logs_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builders_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/devices_screen.dart';
import 'package:saark_bms_frontend/features/distribution/presentation/distributor_dashboard_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/equipment_history_screen.dart';
import 'package:saark_bms_frontend/features/search/presentation/global_search_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisations_screen.dart';
import 'package:saark_bms_frontend/features/reports/presentation/reports_screen.dart';
import 'package:saark_bms_frontend/features/residential/presentation/residents_screen.dart';
import 'package:saark_bms_frontend/features/settings/presentation/settings_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/societies_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/staff_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/towers_screen.dart';
import 'package:saark_bms_frontend/features/users/presentation/users_screen.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'business_role_config.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/hierarchy_explorer_screen.dart';

/// Workspace shell for Organisation, Sub-organisation, Builder and Sub-builder
/// administrators. It uses the same refined shell and Overview dashboard as
/// the Distributor, and builds its sidebar and quick actions from
/// business_role_config.dart (limited authority; the backend still enforces it).
///
/// It serves both the business's own administrator and a parent (for example
/// the Distributor) who opened it with Open Workspace, which shows the
/// "Viewing … as …" banner.
class BusinessRoleShell extends StatefulWidget {
  /// True for Builder/Sub-builder, false for Organisation/Sub-organisation.
  final bool builderBranch;
  /// Organisation or Builder id; null means the signed-in admin's own business.
  final String? businessId;
  final String? businessName;
  /// Name of the workspace that opened this one (shown in the banner).
  final String? parentName;
  /// Known sub-entity flag from the caller; otherwise read from the record.
  final bool isSubEntity;
  /// Builder context: the Organisation the builder belongs to, if any.
  final String? organisationId;
  final String? organisationName;
  /// Opened directly after sign-in (no route to go back to).
  final bool standalone;

  const BusinessRoleShell({
    super.key,
    required this.builderBranch,
    this.businessId,
    this.businessName,
    this.parentName,
    this.isSubEntity = false,
    this.organisationId,
    this.organisationName,
    this.standalone = false,
  });

  @override
  State<BusinessRoleShell> createState() => _BusinessRoleShellState();
}

class _BusinessRoleShellState extends State<BusinessRoleShell> {
  String _tab = 'overview';
  String _searchQuery = '';
  int _overviewVersion = 0;
  Map<String, dynamic>? _record;
  String? _parentOrganisationName;

  String? get _ownRoleKey => context.read<AuthProvider>().workspace?['role']?.toString();
  String? get _ownScopeId => context
      .read<AuthProvider>()
      .workspace?[widget.builderBranch ? 'builderId' : 'organisationId']
      ?.toString();

  String? get _id {
    final explicit = widget.businessId;
    if (explicit != null && explicit.isNotEmpty) return explicit;
    return _ownScopeId;
  }

  /// The signed-in administrator is this business's own administrator.
  bool get _isOwnWorkspace {
    final role = _ownRoleKey;
    final matchesBranch = widget.builderBranch
        ? (role == 'builder_admin' || role == 'subbuilder_admin')
        : role == 'organisation_admin';
    return matchesBranch && _ownScopeId != null && _ownScopeId == _id;
  }

  bool get _isSub {
    if (widget.isSubEntity) return true;
    if (!widget.builderBranch) return _record?['parentOrganisationId'] != null;
    return _record?['parentBuilderId'] != null || _ownRoleKey == 'subbuilder_admin' && _isOwnWorkspace;
  }

  BusinessRole get _role => widget.builderBranch
      ? (_isSub ? BusinessRole.subBuilder : BusinessRole.builder)
      : (_isSub ? BusinessRole.subOrganisation : BusinessRole.organisation);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadRecord());
  }

  Future<void> _loadRecord() async {
    final id = _id;
    if (id == null || id.isEmpty) return;
    try {
      final res = await context
          .read<AuthProvider>()
          .api
          .get(widget.builderBranch ? '/builders/$id' : '/organisations/$id');
      if (mounted && res is Map) setState(() => _record = Map<String, dynamic>.from(res));
    } catch (_) {
      // Name and parent fall back to what the caller passed; scope is unaffected.
    }
    // A builder record carries organisationId but not its name; look it up for
    // the "Partner of" line when the caller did not pass it (may be forbidden).
    final orgId = _record?['organisationId']?.toString();
    if (!mounted || !widget.builderBranch || orgId == null || widget.organisationName != null) return;
    try {
      final org = await context.read<AuthProvider>().api.get('/organisations/$orgId');
      if (mounted && org is Map && org['name'] != null) {
        setState(() => _parentOrganisationName = org['name'].toString());
      }
    } catch (_) {}
  }

  /// Opens [tab] only if this role's config allows it. Links shared with the
  /// Distributor (for example from Reports) are mapped to this role's own
  /// directory; anything else opens Overview rather than a page this role lacks.
  void _select(String tab) {
    final allowed = businessTabsFor(_role);
    var target = tab;
    if (!allowed.contains(target)) {
      if (tab == 'organisations' && allowed.contains('sub_organisations')) {
        target = 'sub_organisations';
      } else if (tab == 'builders' && allowed.contains('sub_builders')) {
        target = 'sub_builders';
      } else {
        // A route this role does not have (e.g. Projects, Project Handover,
        // Invitations) opens Overview instead.
        target = 'overview';
      }
    }
    setState(() {
      _tab = target;
      if (target == 'overview') _overviewVersion++;
    });
  }

  String get _name {
    final fromRecord = _record?['name']?.toString();
    if (fromRecord != null && fromRecord.isNotEmpty) return fromRecord;
    final passed = widget.businessName;
    if (passed != null && passed.isNotEmpty) return passed;
    return '${_role.label} Workspace';
  }

  /// "Partner of" parent for the business's own administrator.
  String? _partnerOf(BrandingProvider brand) {
    final distributorName = _record?['distributorId'] != null || context.read<AuthProvider>().workspace?['distributorId'] != null
        ? (brand.companyName.isNotEmpty ? brand.companyName : null)
        : null;
    if (!widget.builderBranch) {
      final parentOrg = _record?['parentOrganisationName']?.toString();
      return parentOrg != null && parentOrg.isNotEmpty ? parentOrg : distributorName;
    }
    final parentBuilder = _record?['parentBuilderName']?.toString();
    final organisation = _record?['organisationName']?.toString() ?? widget.organisationName ?? _parentOrganisationName;
    if (parentBuilder != null && parentBuilder.isNotEmpty) return parentBuilder;
    if (organisation != null && organisation.isNotEmpty) return organisation;
    return distributorName;
  }

  Widget _body() {
    final id = _id;
    final org = widget.builderBranch ? null : id;
    final builder = widget.builderBranch ? id : null;
    switch (_tab) {
      case 'sub_organisations':
        return OrganisationsScreen(parentOrganisationId: id, parentOrganisationName: _name, showSubOrganisations: true);
      case 'builders':
        return BuildersScreen(organisationId: id, organisationName: _name);
      case 'sub_builders':
        return BuildersScreen(
          organisationId: widget.organisationId ?? _record?['organisationId']?.toString(),
          organisationName: widget.organisationName ?? _record?['organisationName']?.toString(),
          parentBuilderId: id,
          parentBuilderName: _name,
          showSubBuilders: true,
        );
      case 'hierarchy':
        // Rooted at this business (own branch only); re-rooted at the child
        // when a parent opened this workspace.
        return HierarchyExplorerScreen(networkScoped: true, rootId: id);
      case 'properties':
      case 'societies':
        return SocietiesScreen(organisationId: org, builderId: builder);
      case 'towers_flats':
        return TowersScreen(organisationId: org, builderId: builder);
      case 'residential':
        return const ResidentsScreen();
      case 'infrastructure':
      case 'devices':
        return DevicesScreen(organisationId: org, builderId: builder);
      case 'equipment_history':
        return const EquipmentHistoryScreen();
      case 'people_access':
      case 'users':
        return const UsersScreen();
      case 'staff':
        return const StaffScreen();
      case 'reports':
        return ReportsScreen(onNavigate: _select, distributorScope: false);
      case 'activity_reports':
      case 'activity':
        return AuditLogsScreen(organisationId: org);
      case 'search':
        return GlobalSearchScreen(initialQuery: _searchQuery);
      case 'settings':
        return SettingsScreen(role: _role, businessId: id);
      default:
        return DistributorDashboardScreen(
          key: ValueKey('$_overviewVersion-${_role.name}-$id'),
          onNavigateTab: _select,
          role: _role,
          scopeId: id,
          scopeName: _name,
          viewedByParent: !_isOwnWorkspace,
        );
    }
  }

  /// The Distributor's display name when it set one, otherwise its company
  /// name (the backend fills an unset display name with "{company} BMS").
  static String _distributorBrandName(BrandingProvider brand) {
    final company = brand.companyName.trim();
    final display = brand.displayName.trim();
    if (display.isNotEmpty && display != '$company BMS') return display;
    if (company.isNotEmpty) return company;
    return display.isNotEmpty ? display : 'Distributor';
  }

  @override
  Widget build(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final own = _isOwnWorkspace;
    final canGoBack = !widget.standalone && !own && Navigator.of(context).canPop();
    final viewer = widget.parentName ?? (brand.companyName.isNotEmpty ? brand.companyName : null);
    // White-label: inside a Distributor network the sidebar shows the
    // Distributor's brand; independent businesses show SAARK BMS. Until the
    // branding has loaded, show the business itself (never a wrong brand).
    final inNetwork = brand.distributorId != null;
    final String sidebarTitle;
    if (!brand.ready) {
      sidebarTitle = _name;
    } else if (inNetwork) {
      sidebarTitle = _distributorBrandName(brand);
    } else {
      sidebarTitle = 'SAARK BMS';
    }
    // Detail view: a parent with authority over this business can disable,
    // enable or remove it from here as well as from the list card.
    final kind = widget.builderBranch ? BusinessKind.builder : BusinessKind.organisation;
    final record = _record;
    // The Distributor opening a workspace is view only. It keeps disable /
    // enable / remove for its own top-level businesses, not for those below.
    final viewOnly = !own && context.read<AuthProvider>().isDistributorOversight;
    final topLevel = record != null &&
        (widget.builderBranch
            ? record['parentBuilderId'] == null && record['organisationId'] == null
            : record['parentOrganisationId'] == null);
    final canManage = !own && record != null && canManageBusiness(context.read<AuthProvider>(), kind, record) &&
        (!viewOnly || topLevel);
    return BusinessWorkspaceShell(
      headerActions: [
        if (canManage)
          BusinessMoreMenu(
            isEnabled: record['isEnabled'] != false,
            onToggleEnabled: () async {
              if (await toggleBusinessEnabled(context, kind: kind, item: record)) await _loadRecord();
            },
            onRemove: () async {
              final removed = await removeBusiness(context, kind: kind, item: record);
              if (removed && mounted && Navigator.of(context).canPop()) Navigator.of(context).pop(true);
            },
          ),
      ],
      sidebarTitle: sidebarTitle,
      sidebarSubtitle: '$_name · ${_role.label}',
      sidebarLogoUrl: inNetwork ? brand.logoUrl : null,
      sidebarAccent: inNetwork ? brand.primaryColor : null,
      workspaceName: _name,
      workspaceType: _role.label,
      // Banner when a parent opened this workspace; "Partner of" for its own admin.
      parentName: canGoBack ? viewer : _partnerOf(brand),
      showBackButton: canGoBack,
      viewOnly: viewOnly && canGoBack,
      sidebarWidth: 240,
      refined: true,
      footerKeys: const ['settings'],
      navItems: businessNavFor(_role),
      selectedKey: _tab,
      onSelectTab: _select,
      onSearchTap: (query) => setState(() {
        _searchQuery = query;
        _tab = 'search';
      }),
      body: _body(),
    );
  }
}
