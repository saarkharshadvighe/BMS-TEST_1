import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/app/branding/branding_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/shared/ui/business_portfolio_kit.dart';
import 'dart:async';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_onboarding_dialog.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_role_config.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/add_business_page.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/network_tree.dart';
import 'package:saark_bms_frontend/shared/ui/refetch_on_resume.dart';

/// Overview dashboard shared by every business workspace (Distributor,
/// Organisation, Sub-organisation, Builder, Sub-builder). The role decides the
/// stat cards, quick actions (from business_role_config.dart) and attention
/// rows; data comes from the backend, filtered to [scopeId]'s subtree.
class DistributorDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  final BusinessRole role;
  /// Organisation or Builder id whose subtree is shown (null for Distributor).
  final String? scopeId;
  final String? scopeName;
  /// True when a parent (e.g. the Distributor) opened this child workspace.
  /// Onboarding actions then open the child's directory instead of a dialog,
  /// because the dialog always acts with the signed-in role's authority.
  final bool viewedByParent;
  const DistributorDashboardScreen({
    super.key,
    required this.onNavigateTab,
    this.role = BusinessRole.distributor,
    this.scopeId,
    this.scopeName,
    this.viewedByParent = false,
  });
  @override
  State<DistributorDashboardScreen> createState() =>
      _DistributorDashboardScreenState();
}

class _DistributorDashboardScreenState
    extends State<DistributorDashboardScreen> with RefetchOnResume {
  /// Counts stay current while the Overview is open (e.g. an invited
  /// administrator activating turns their business Active).
  static const refreshInterval = Duration(seconds: 60);
  Timer? _refreshTimer;
  bool loading = true;
  String? error;
  List<dynamic> joinRequests = [];
  /// Signed-in role's onboarding limits, from /admin/invitations/allowed-business-types.
  Map<String, Map<String, dynamic>> _allowedTypes = {};
  List<dynamic> orgs = [],
      builders = [],
      societies = [],
      projects = [],
      towers = [],
      devices = [],
      logs = [],
      invitations = [],
      complaints = [],
      handovers = [];
  final Set<String> _failedPaths = {};
  /// Network tree with counts (GET /hierarchy/network), rooted at this workspace.
  Map<String, dynamic>? _network;
  String? invitationError;
  @override
  void initState() {
    super.initState();
    load();
    _refreshTimer = Timer.periodic(refreshInterval, (_) {
      if (mounted) load(silent: true);
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  @override
  Future<void> refetch() => load(silent: true);

  /// [silent] refreshes in place (timer, app focus) without the spinner.
  Future<void> load({bool silent = false}) async {
    if (mounted && !silent) {
      setState(() {
        loading = true;
        error = null;
      });
    }
    final api = context.read<AuthProvider>().api;
    int failures = 0;
    var invitationFailed = false;
    final failedPaths = <String>{};
    Future<List<dynamic>> safeGet(String path) async {
      try {
        return _asList(await api.get(path));
      } catch (e) {
        failures++;
        failedPaths.add(path);
        if (path == '/admin/invitations') invitationFailed = true;
        debugPrint('Distributor dashboard endpoint failed ($path): $e');
        return <dynamic>[];
      }
    }

    if (!widget.viewedByParent && role != BusinessRole.subBuilder) {
      api.get('/admin/invitations/allowed-business-types').then((res) {
        final types = (res is Map ? res['types'] : null) as List? ?? const [];
        if (!mounted) return;
        setState(() => _allowedTypes = {
              for (final t in types.whereType<Map>()) '${t['type']}': Map<String, dynamic>.from(t),
            });
      }).catchError((_) {});
    }
    loadNetworkTree(context, rootId: widget.scopeId).then((tree) {
      if (mounted) setState(() => _network = tree);
    }).catchError((_) {});
    final paths = _paths();
    final r = await Future.wait(paths.map((p) => p == null ? Future.value(<dynamic>[]) : safeGet(p)));
    if (!mounted) return;
    setState(() {
      _failedPaths
        ..clear()
        ..addAll(failedPaths);
      orgs = r[0];
      builders = r[1];
      societies = r[2];
      projects = r[3];
      towers = r[4];
      devices = r[5];
      logs = _scopedLogs(r[6]);
      invitations = r[7];
      complaints = r[8];
      handovers = r[9];
      joinRequests = r.length > 10 ? r[10] : <dynamic>[];
      invitationError = invitationFailed
          ? 'Administrator invitation data is unavailable.'
          : null;
      loading = false;
      if (failures > 0 && failures == paths.whereType<String>().length) {
        error = 'Unable to load network metrics from the backend.';
      }
    });
  }

  List<dynamic> _asList(dynamic response) {
    if (response is List) return response;
    if (response is Map) {
      final data = response['data'] ?? response['items'] ?? response['results'];
      if (data is List) return data;
    }
    return <dynamic>[];
  }

  BusinessRole get role => widget.role;
  bool get _isDistributor => role == BusinessRole.distributor;

  /// Endpoints in a fixed order: organisations, builders, societies, projects,
  /// towers, devices, activity, invitations, equipment issues, handovers.
  /// Child workspaces use the backend's own subtree filters, so the same
  /// screen is correct for the child's admin and for a parent viewing it.
  List<String?> _paths() {
    final id = Uri.encodeQueryComponent(widget.scopeId ?? '');
    if (_isDistributor || (widget.scopeId ?? '').isEmpty) {
      return [
        '/organisations', '/builders', '/societies', '/projects', '/towers', '/devices',
        '/audit-logs?limit=5', '/admin/invitations',
        _isDistributor ? null : '/complaints', _isDistributor ? null : '/project-handovers',
        // Distributor only: businesses asking to join the network.
        if (_isDistributor) '/distributor/join-requests',
      ];
    }
    if (role.isOrganisationBranch) {
      return [
        role == BusinessRole.organisation ? '/organisations?parentOrganisationId=$id' : null,
        '/builders?organisationId=$id',
        '/societies?organisationId=$id',
        null, // no Projects in Organisation workspaces
        '/towers?organisationId=$id',
        '/devices?organisationId=$id',
        '/audit-logs?limit=5&organisationId=$id',
        null, // no Invitations list (status pills live on the business lists)
        '/complaints',
        null, // no Project Handover
      ];
    }
    return [
      null,
      role == BusinessRole.builder ? '/builders?parentBuilderId=$id' : null,
      '/societies?builderId=$id',
      null, // no Projects in Builder workspaces
      '/towers?builderId=$id',
      '/devices?builderId=$id',
      '/audit-logs?limit=50',
      null, // no Invitations list
      '/complaints',
      null, // no Project Handover
    ];
  }

  /// Ids of the businesses in this workspace's subtree (self + direct children).
  Set<String> get _subtreeIds => {
        if (widget.scopeId != null) widget.scopeId!,
        ...orgs.whereType<Map>().map((o) => '${o['id']}'),
        ...builders.whereType<Map>().map((b) => '${b['id']}'),
      };

  Set<String> get _societyIds => societies.whereType<Map>().map((s) => '${s['id']}').toSet();

  /// Builder activity has no server-side builder filter: keep only events about
  /// records inside this builder's subtree, newest five.
  List<dynamic> _scopedLogs(List<dynamic> raw) {
    if (_isDistributor || role.isOrganisationBranch) return raw;
    final ids = {..._subtreeIds, ..._societyIds, ...projects.whereType<Map>().map((p) => '${p['id']}')};
    return raw.where((l) => l is Map && ids.contains('${l['entityId']}')).take(5).toList();
  }

  static const _closedIssue = {'resolved', 'rejected', 'closed'};
  int get _openEquipmentIssues => complaints.where((c) {
        if (c is! Map) return false;
        final open = !_closedIssue.contains('${c['status']}'.toLowerCase());
        return open &&
            '${c['category']}'.toLowerCase() == 'equipment' &&
            _societyIds.contains('${c['societyId']}');
      }).length;

  int assigned() => devices
      .where((d) =>
          d is Map &&
          (d['assigned'] == true ||
              d['flatId'] != null ||
              d['locationLabel'] != null ||
              d['assignedTo'] != null))
      .length;

  String _countText(String path, int value) => _failedPaths.contains(path) ? '—' : '$value';

  Map<String, int> equipmentCategories() {
    final result = <String, int>{};
    for (final raw in devices) {
      final type = '${raw is Map ? raw['deviceType'] ?? raw['type'] ?? '' : ''}'
          .toLowerCase();
      final category = type.contains('booster')
          ? 'Booster Pumps'
          : type.contains('pump')
              ? 'Water Pumps'
              : type.contains('tank')
                  ? 'Water Tanks'
                  : type.contains('controller')
                      ? 'Controllers'
                      : type.contains('sensor')
                          ? 'Sensors'
                          : 'Unclassified';
      result[category] = (result[category] ?? 0) + 1;
    }
    return result;
  }

  int sumField(List<dynamic> values, String field) =>
      values.fold(0, (total, raw) {
        final value = raw is Map ? raw[field] : null;
        return total + (value is num ? value.toInt() : 0);
      });

  String activityText(Map raw) {
    final action = '${raw['actionType'] ?? ''}'.toUpperCase();
    final entity = '${raw['entityType'] ?? 'record'}'.replaceAll('_', ' ');
    final values = raw['updatedValues'];
    final name = values is Map
        ? values['name']?.toString() ?? values['email']?.toString()
        : null;
    final verb = switch (action) {
      'CREATE' => 'created',
      'UPDATE' => 'updated',
      'APPROVE' => 'approved',
      'REJECT' => 'rejected',
      'INVITE' || 'CREATE_INVITATION' => 'invited',
      'LOGIN' => 'signed in',
      'DEMO_ACTIVITY' => 'activity recorded',
      _ when action.isEmpty => 'activity recorded',
      _ => action.toLowerCase().replaceAll('_', ' '),
    };
    final label = entity.isEmpty ? 'Record' : '${entity[0].toUpperCase()}${entity.substring(1)}';
    return '$label${name == null ? '' : ' "$name"'} $verb';
  }

  String time(dynamic v) {
    final d = DateTime.tryParse('$v')?.toLocal();
    if (d == null) return '';
    final h = d.hour % 12 == 0 ? 12 : d.hour % 12;
    return "$h:${d.minute.toString().padLeft(2, '0')} ${d.hour >= 12 ? 'pm' : 'am'}";
  }

  void go(String key) => widget.onNavigateTab(key);

  void unavailable(String feature) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
          content: Text(
              '$feature is not available in the current distributor scope.')),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (loading) return const Center(child: CircularProgressIndicator());
    final brand = context.watch<BrandingProvider>();
    final name = !_isDistributor && (widget.scopeName ?? '').isNotEmpty
        ? widget.scopeName!
        : brand.companyName.isEmpty
            ? '${role.label} Workspace'
            : brand.companyName;
    final a = assigned(), u = math.max(0, devices.length - a);
    return RefreshIndicator(
        onRefresh: load,
        child: LayoutBuilder(builder: (c, box) {
          final wide = box.maxWidth >= 1050;
          return SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(28),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (error != null) _notice(error!),
                    row1(name, wide),
                    const SizedBox(height: 24),
                    metrics(a, u),
                    const SizedBox(height: 24),
                    row3(name, wide),
                    const SizedBox(height: 24),
                    row4(a, u, wide),
                    if (_network != null) ...[
                      const SizedBox(height: 24),
                      breakdown(),
                    ],
                    if (_isDistributor) ...[
                      const SizedBox(height: 24),
                      portfolio(wide)
                    ]
                  ]));
        }));
  }

  Widget row1(String n, bool w) => w
      ? SizedBox(
          height: 320,
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(flex: 8, child: SizedBox(height: 320, child: welcome(n))),
            const SizedBox(width: 20),
            Expanded(flex: 4, child: SizedBox(height: 248, child: quick()))
          ]))
      : Column(children: [welcome(n), const SizedBox(height: 18), quick()]);
  Widget welcome(String n) => _card(
      padding: const EdgeInsets.all(20),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                eyebrow(_isDistributor ? 'WHITE-LABELLED BMS NETWORK' : '${role.label.toUpperCase()} WORKSPACE'),
                const SizedBox(height: 6),
                Row(children: [
                  Expanded(child: Text(n, style: h(22))),
                  IconButton(
                    tooltip: 'Refresh dashboard',
                    onPressed: loading ? null : load,
                    icon: const Icon(Icons.refresh),
                  ),
                ]),
                Text(
                  '${role.label} Control Centre',
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: BmsColors.activeTeal,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  switch (role) {
                    BusinessRole.distributor => 'Monitor your business network, manage partners and oversee equipment distribution from one connected workspace.',
                    BusinessRole.organisation => 'Manage your sub-organisations, builders, properties and people, and follow the equipment installed across your organisation.',
                    BusinessRole.subOrganisation => 'Manage your builders, properties and people, and follow the equipment installed across your sub-organisation.',
                    BusinessRole.builder => 'Manage your sub-builders, properties and people, and follow the equipment installed in your developments.',
                    BusinessRole.subBuilder => 'Manage your properties and people, and follow the equipment installed in your developments.',
                  },
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    height: 1.4,
                    color: BmsColors.secondaryText,
                  ),
                ),
                const SizedBox(height: 12),
                Wrap(spacing: 10, runSpacing: 8, children: [
                  button('Explore Business Network', Icons.account_tree_outlined,
                      () => go('hierarchy')),
                  button('View Installed Equipment', Icons.sensors_outlined,
                      () => go('devices'),
                      outline: true)
                ]),
              ],
            ),
          ),
          const SizedBox(width: 16),
          const BuildingIllustration(
            variant: 0,
            width: 148,
            height: 136,
          ),
        ],
      ));
  Widget quick() => _card(
          padding: const EdgeInsets.all(16),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text('Quick Actions', style: h(17))),
          IconButton(
            key: const ValueKey('overview-refresh'),
            tooltip: 'Refresh',
            visualDensity: VisualDensity.compact,
            icon: const Icon(Icons.refresh, size: 18),
            onPressed: loading ? null : load,
          ),
        ]),
        const SizedBox(height: 10),
        GridView.count(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            crossAxisCount: 2,
            mainAxisSpacing: 8,
            crossAxisSpacing: 8,
            mainAxisExtent: 48,
            children: [
              for (final a in _visibleQuickActions) _quickAction(a),
            ])
      ]));

  /// One button per role-config action. "Add …" pushes the full-page Add flow
  /// for that business type (openAddBusinessPage, the same page as the list
  /// pages); "Invite Administrator" opens BusinessOnboardingDialog on
  /// existing businesses only. When a parent is viewing this child workspace
  /// the action opens the child's own list instead (the dialog acts with the
  /// signed-in role's authority, not the child's).
  /// The Distributor viewing a child workspace (Open workspace) is view only:
  /// no Add Sub-organisation / Builder / Sub-builder / Society actions.
  List<BusinessQuickAction> get _visibleQuickActions {
    final all = businessQuickActionsFor(role);
    if (!(widget.viewedByParent && context.read<AuthProvider>().isDistributorOversight)) return all;
    return all.where((a) => a.kind != QuickActionKind.onboardBusiness && a.key != 'add_society').toList();
  }

  Widget _quickAction(BusinessQuickAction a) {
    final opensDialog = a.kind != QuickActionKind.navigate && !widget.viewedByParent;
    if (!opensDialog) return action(a.label, a.icon, a.tab);
    final blocked = a.kind == QuickActionKind.onboardBusiness ? _limitReason(a.businessType) : null;
    final button = OutlinedButton.icon(
      key: ValueKey('quick-${a.key}'),
      onPressed: blocked != null
          ? null
          : () async {
              if (a.kind == QuickActionKind.inviteAdministrator) {
                // Opens on "New business" for the Distributor.
                await showInviteAdministratorDialog(context);
                if (mounted) load(); // reload on any close: the dialog may have created records
                return;
              }
              final created = await openAddBusinessPage(context, a.businessType!);
              if (created && mounted) load();
            },
      icon: Icon(a.icon, size: 17),
      label: Text(a.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12)),
      style: OutlinedButton.styleFrom(
        foregroundColor: BmsColors.primaryText,
        side: const BorderSide(color: BmsColors.border),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        padding: const EdgeInsets.symmetric(horizontal: 8),
      ),
    );
    return blocked == null ? button : Tooltip(message: blocked, child: button);
  }

  /// Why an "Add …" action is unavailable (limit reached), or null.
  String? _limitReason(String? type) {
    if (type == null) return null;
    final t = _allowedTypes[type];
    if (t != null && t['allowed'] == false) {
      return t['reason']?.toString() ?? 'Limit reached';
    }
    // Fallback from the loaded lists when the limits are not available.
    if (t == null && type == 'SUB_ORGANISATION' && role == BusinessRole.organisation && orgs.length >= 5) {
      return 'Maximum of 5 direct sub-organisations reached';
    }
    if (t == null && type == 'SUB_BUILDER' && role == BusinessRole.builder && builders.length >= 5) {
      return 'Maximum of 5 direct sub-builders reached';
    }
    return null;
  }

  Widget action(String s, IconData i, String k) => OutlinedButton.icon(
      onPressed: () => go(k),
      icon: Icon(i, size: 17),
      label: Text(s,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 12)),
      style: OutlinedButton.styleFrom(
          foregroundColor: BmsColors.primaryText,
          side: const BorderSide(color: BmsColors.border),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          padding: const EdgeInsets.symmetric(horizontal: 8)));
  Widget metrics(int a, int u) {
    final x = _isDistributor ? _distributorMetrics(a, u) : _childMetrics(a, u);
    return _metricGrid(x);
  }

  String _sub(List<String> paths, String text) =>
      paths.any(_failedPaths.contains) ? 'Data unavailable' : text;

  List<(String, String, String, IconData, String)> _childMetrics(int a, int u) {
    final orgPath = _paths()[0] ?? '', builderPath = _paths()[1] ?? '';
    final societyPath = _paths()[2]!, towerPath = _paths()[4]!, devicePath = _paths()[5]!;
    final subBuilders = builders.where((b) => b is Map && b['parentBuilderId'] != null).length;
    final equipment = (
      'Registered Equipment',
      _countText(devicePath, devices.length),
      _sub([devicePath], '$a assigned · $u unassigned'),
      Icons.sensors_outlined,
      'devices'
    );
    final societyCard = (
      'Societies',
      _countText(societyPath, societies.length),
      _sub([towerPath], '${towers.length} towers'),
      Icons.apartment_outlined,
      'societies'
    );
    final towerCard = (
      'Towers',
      _countText(towerPath, towers.length),
      _sub([societyPath], 'Across ${societies.length} societies'),
      Icons.domain_outlined,
      'towers_flats'
    );
    return switch (role) {
      BusinessRole.organisation => [
          ('Sub-organisations', _failedPaths.contains(orgPath) ? '—' : '${orgs.length} of 5', _sub([orgPath], '${math.max(0, 5 - orgs.length)} remaining'), Icons.corporate_fare_outlined, 'sub_organisations'),
          ('Builders', _countText(builderPath, builders.length), _sub([builderPath], '$subBuilders sub-builders'), Icons.engineering_outlined, 'builders'),
          societyCard,
          equipment,
        ],
      BusinessRole.subOrganisation => [
          ('Builders', _countText(builderPath, builders.length), _sub([builderPath], '$subBuilders sub-builders'), Icons.engineering_outlined, 'builders'),
          societyCard,
          towerCard,
          equipment,
        ],
      BusinessRole.builder => [
          ('Sub-builders', _failedPaths.contains(builderPath) ? '—' : '${builders.length} of 5', _sub([builderPath], '${math.max(0, 5 - builders.length)} remaining'), Icons.layers_outlined, 'sub_builders'),
          societyCard,
          towerCard,
          equipment,
        ],
      _ => [
          societyCard,
          towerCard,
          ('Open Equipment Issues', _countText('/complaints', _openEquipmentIssues), _sub(['/complaints'], 'Reported and not yet resolved'), Icons.report_problem_outlined, 'devices'),
          equipment,
        ],
    };
  }

  List<(String, String, String, IconData, String)> _distributorMetrics(int a, int u) {
    return [
      (
        'Organisations',
        _countText('/organisations', orgs.length),
        _failedPaths.contains('/organisations') ? 'Data unavailable' : '${orgs.where((o) => o is Map && o['parentOrganisationId'] != null).length} sub-organisations',
        Icons.corporate_fare_outlined,
        'organisations'
      ),
      (
        'Builders',
        _countText('/builders', builders.length),
        _failedPaths.contains('/builders') ? 'Data unavailable' : '${builders.where((b) => b is Map && b['parentBuilderId'] != null).length} sub-builders',
        Icons.engineering_outlined,
        'builders'
      ),
      (
        'Societies',
        _countText('/societies', societies.length),
        _failedPaths.contains('/societies') || _failedPaths.contains('/projects') || _failedPaths.contains('/towers') ? 'Data unavailable' : '${projects.length} projects · ${towers.length} towers',
        Icons.apartment_outlined,
        'societies'
      ),
      (
        'Registered Equipment',
        _countText('/devices', devices.length),
        _failedPaths.contains('/devices') ? 'Data unavailable' : '$a assigned · $u unassigned',
        Icons.sensors_outlined,
        'devices'
      )
    ];
  }

  Widget _metricGrid(List<(String, String, String, IconData, String)> x) {
    return LayoutBuilder(
        builder: (context, box) => GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: x.length,
            gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: box.maxWidth >= 800
                    ? 4
                    : box.maxWidth >= 520
                        ? 2
                        : 1,
                crossAxisSpacing: 16,
                mainAxisSpacing: 16,
                mainAxisExtent: 160),
            itemBuilder: (c, i) {
              final z = x[i];
              return InkWell(
                  onTap: () => go(z.$5),
                  borderRadius: BorderRadius.circular(12),
                  child: _card(
                      padding: const EdgeInsets.all(10),
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              iconBox(z.$4),
                              const Spacer(),
                              const Text('View',
                                  style: TextStyle(
                                      fontSize: 12,
                                      color: BmsColors.activeTeal))
                            ]),
                            Text(z.$1,
                                style: const TextStyle(
                                    fontFamily: 'Libre Franklin',
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600)),
                            Text(z.$2, style: h(24)),
                            Text(z.$3,
                                style: const TextStyle(
                                    fontSize: 11,
                                    color: BmsColors.secondaryText))
                          ])));
            }));
  }

  Widget row3(String n, bool w) {
    final l = network(n), r = attention();
    return w
        ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(flex: 7, child: l),
            const SizedBox(width: 24),
            Expanded(flex: 5, child: r)
          ])
        : Column(children: [l, const SizedBox(height: 24), r]);
  }

  Widget network(String n) => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Business Network Overview', 'Explore', () => go('hierarchy')),
        const SizedBox(height: 18),
        SizedBox(
            height: 210,
            child: CustomPaint(
                painter: _Lines(),
                child: Center(
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                  node(n, Colors.white, BmsColors.sidebarNavy),
                  const SizedBox(height: 26),
                  Row(children: [
                    Expanded(
                        child: node(
                            _networkLeft(),
                            const Color(0xFFCCFBF1),
                            BmsColors.activeTeal)),
                    const SizedBox(width: 8),
                    Expanded(
                        child: node(
                            _networkRight(),
                            const Color(0xFFDBEAFE),
                            const Color(0xFF2563EB)))
                  ])
                ]))))
      ]));
  String _networkLeft() => switch (role) {
        BusinessRole.distributor =>
          '${orgs.where((o) => o is Map && o['parentOrganisationId'] == null).length} Direct Organisations\n${orgs.where((o) => o is Map && o['parentOrganisationId'] != null).length} Sub-organisations',
        BusinessRole.organisation => '${orgs.length} Sub-organisations\n${societies.length} Societies',
        BusinessRole.builder => '${builders.length} Sub-builders\n${societies.length} Societies',
        _ => '${societies.length} Societies\n${towers.length} Towers',
      };

  String _networkRight() => switch (role) {
        BusinessRole.distributor =>
          '${builders.where((b) => b is Map && b['parentBuilderId'] == null).length} Direct Builders\n${builders.where((b) => b is Map && b['parentBuilderId'] != null).length} Sub-builders',
        BusinessRole.organisation || BusinessRole.subOrganisation =>
          '${builders.where((b) => b is Map && b['parentBuilderId'] == null).length} Builders\n${builders.where((b) => b is Map && b['parentBuilderId'] != null).length} Sub-builders',
        _ => '${towers.length} Towers\n${devices.length} Equipment',
      };

  Widget node(String s, Color bg, Color fg) => Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
      decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(color: fg.withValues(alpha: .35))),
      child: Text(s,
          style:
              TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg),
          textAlign: TextAlign.center));
  Widget attention() => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Attention Required', 'View all', () => go('activity')),
        const SizedBox(height: 12),
        if (!_isDistributor) ..._childAttention() else ...[
        _joinRequestsAttention(),
        attentionRow(Icons.mail_outline, 'Pending Administrator Invitations',
            'Awaiting response',
            invitationError == null
                ? invitations.where((x) {
                    if (x is! Map) return false;
                    final role = '${x['role']}'.toLowerCase();
                    final status = '${x['status']}'.toLowerCase();
                    return role.contains('admin') && status == 'pending';
                  }).length
                : null,
            const Color(0xFFDBEAFE)),
        attentionRow(
            Icons.sensors_outlined,
            'Unassigned Equipment',
            'Needs assignment',
            _failedPaths.contains('/devices') ? null : devices.length - assigned(),
            const Color(0xFFFEF3C7)),
        attentionRow(
            Icons.warning_amber_outlined,
            'Reported Infrastructure Issues',
            'Awaiting telemetry',
            null,
            BmsColors.errorBg)
        ]
      ]));

  /// Always shown for the Distributor (also when 0), linking to Join requests.
  Widget _joinRequestsAttention() {
    final failed = _failedPaths.contains('/distributor/join-requests');
    final pending = joinRequests
        .where((r) => r is Map && r['status']?.toString().toUpperCase() == 'PENDING')
        .length;
    return InkWell(
      key: const ValueKey('attention-join-requests'),
      borderRadius: BorderRadius.circular(8),
      onTap: () => go('join_requests'),
      child: attentionRow(Icons.person_add_alt_1_outlined,
          failed ? 'Join requests' : 'Join requests ($pending)',
          'Businesses asking to join your network',
          failed ? null : pending, const Color(0xFFFEF3C7)),
    );
  }

  /// Organisation / Builder workspaces: no project, handover or invitation
  /// rows. They do not invite administrators (only the Distributor does), so
  /// there is no "awaiting an administrator" row either.
  List<Widget> _childAttention() {
    final issuesFailed = _failedPaths.contains('/complaints');
    return [
      attentionRow(Icons.warning_amber_outlined, 'Open Equipment Issues', 'Reported and not yet resolved',
          issuesFailed ? null : _openEquipmentIssues, BmsColors.errorBg),
    ];
  }

  Widget attentionRow(IconData i, String t, String sub, int? n, Color bg) =>
      Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(children: [
            iconBox(i, bg: bg),
            const SizedBox(width: 12),
            Expanded(
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                  Text(t,
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.w600)),
                  Text(sub,
                      style: const TextStyle(
                          fontSize: 12, color: BmsColors.secondaryText))
                ])),
            Text(n == null ? '—' : '$n', style: h(20))
          ]));
  Widget row4(int a, int u, bool w) {
    final l = equipment(a, u), r = activity();
    return w
        ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(flex: 7, child: l),
            const SizedBox(width: 24),
            Expanded(flex: 5, child: r)
          ])
        : Column(children: [l, const SizedBox(height: 24), r]);
  }

  Widget equipment(int a, int u) => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Equipment Distribution', 'Inventory', () => go('devices')),
        const SizedBox(height: 16),
        Row(children: [
          SizedBox(
              width: 170,
              height: 170,
              child: CustomPaint(
                  painter: _Donut(a, u),
                  child: Center(
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text('${devices.length}', style: h(28)),
                    const Text('Total equipment',
                        style: TextStyle(
                            fontSize: 11, color: BmsColors.secondaryText))
                  ])))),
          const SizedBox(width: 24),
          Expanded(
              child: Column(children: [
            legend(BmsColors.activeTeal, 'Assigned (${_percent(a)}%)', a),
            legend(const Color(0xFFCBD5E1), 'Unassigned (${_percent(u)}%)', u),
            const Divider(height: 18),
            ...equipmentCategories().entries.map((entry) =>
                legend(const Color(0xFF94A3B8), entry.key, entry.value)),
            if (devices.isEmpty)
              const Text('No equipment categories are available.',
                  style:
                      TextStyle(fontSize: 12, color: BmsColors.secondaryText)),
            const SizedBox(height: 8),
            const Text('Awaiting hardware telemetry connection.',
                style: TextStyle(fontSize: 12, color: BmsColors.secondaryText))
          ]))
        ])
      ]));
  int _percent(int value) =>
      devices.isEmpty ? 0 : (value * 100 / devices.length).round();
  Widget legend(Color c, String s, int n) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: [
        Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
        const SizedBox(width: 8),
        Expanded(child: Text(s, style: const TextStyle(fontSize: 13))),
        Text('$n', style: const TextStyle(fontWeight: FontWeight.w600))
      ]));
  Widget activity() => _card(
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title('Recent Activity', 'View all', () => go('activity')),
        const SizedBox(height: 12),
        if (logs.isEmpty)
          const Text('No recent network activity.',
              style: TextStyle(fontSize: 12, color: BmsColors.secondaryText)),
        ...logs.take(5).map((l) {
          final m = l as Map;
          return Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child:
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Icon(Icons.circle, size: 9, color: BmsColors.activeTeal),
                const SizedBox(width: 10),
                Expanded(
                    child: Text(activityText(m),
                        style: const TextStyle(fontSize: 13))),
                Text(time(m['createdAt']),
                    style: const TextStyle(
                        fontSize: 11, color: BmsColors.secondaryText))
              ]));
        })
      ]));
  /// Per-business breakdown under this workspace (societies, flats, residents,
  /// open issues, administrator status), from the aggregate network tree.
  Widget breakdown() => _card(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        title(_isDistributor ? 'Network breakdown' : 'Branch breakdown', 'Network Hierarchy', () => go('hierarchy')),
        const SizedBox(height: 8),
        Text(
          'Totals: ${networkCount(_network!, 'subBusinesses')} businesses · ${networkCount(_network!, 'societies')} societies · '
          '${networkCount(_network!, 'towers')} towers · ${networkCount(_network!, 'flats')} flats · '
          '${networkCount(_network!, 'residents')} residents · ${networkCount(_network!, 'openIssues')} open issues',
          key: const ValueKey('network-totals'),
          style: const TextStyle(fontSize: 12.5, color: BmsColors.secondaryText),
        ),
        const SizedBox(height: 8),
        NetworkBreakdownTable(root: _network!),
      ]));

  Widget portfolio(bool w) {
    final a = portfolioCard(
            'Organisations Portfolio',
            Icons.corporate_fare_outlined,
            _countText('/organisations', orgs.length),
            'organisations',
            const Color(0xFFCCFBF1)),
        b = portfolioCard('Builders Portfolio', Icons.engineering_outlined,
            _countText('/builders', builders.length), 'builders', const Color(0xFFDBEAFE));
    return w
        ? Row(children: [
            Expanded(child: a),
            const SizedBox(width: 24),
            Expanded(child: b)
          ])
        : Column(children: [a, const SizedBox(height: 24), b]);
  }

  Widget portfolioCard(String t, IconData i, String n, String k, Color bg) =>
      _card(
          child: Row(children: [
        Container(
            width: 110,
            height: 100,
            decoration: BoxDecoration(
                color: bg, borderRadius: BorderRadius.circular(10)),
            child: Icon(i, size: 54, color: BmsColors.activeTeal)),
        const SizedBox(width: 20),
        Expanded(
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t, style: h(18)),
          Text(n, style: h(28)),
          Text(
              '${k == 'organisations' ? orgs.where((o) => o is Map && o['parentOrganisationId'] != null).length : builders.where((b) => b is Map && b['parentBuilderId'] != null).length} sub-entities · ${k == 'organisations' ? societies.where((s) => s is Map && s['organisationId'] != null && s['builderId'] == null).length : societies.where((s) => s is Map && s['builderId'] != null).length} properties',
              style: const TextStyle(
                  fontSize: 12, color: BmsColors.secondaryText)),
          Text(
              '${k == 'organisations' ? devices.where((d) => d is Map && d['organisationId'] != null && d['builderId'] == null && (d['assigned'] == true || d['flatId'] != null || d['locationLabel'] != null)).length : devices.where((d) => d is Map && d['builderId'] != null && (d['assigned'] == true || d['flatId'] != null || d['locationLabel'] != null)).length} assigned equipment',
              style: const TextStyle(
                  fontSize: 12, color: BmsColors.secondaryText)),
          TextButton(
              onPressed: () => go(k), child: const Text('View Directory'))
        ]))
      ]));
  Widget title(String s, String a, VoidCallback f) => Row(children: [
        Expanded(child: Text(s, style: h(18))),
        TextButton(
            onPressed: f,
            child: Text(a,
                style:
                    const TextStyle(fontSize: 12, color: BmsColors.activeTeal)))
      ]);
  Widget button(String s, IconData i, VoidCallback f, {bool outline = false}) =>
      FilledButton.icon(
          onPressed: f,
          icon: Icon(i, size: 16),
          label: Text(s, style: const TextStyle(fontSize: 12)),
          style: FilledButton.styleFrom(
              backgroundColor: outline ? Colors.white : BmsColors.activeTeal,
              foregroundColor: outline ? BmsColors.primaryText : Colors.white,
              side: outline ? const BorderSide(color: BmsColors.border) : null,
              shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(8)),
              padding:
                  const EdgeInsets.symmetric(horizontal: 14, vertical: 12)));
  Widget eyebrow(String s) => Text(s,
      style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          letterSpacing: 1.1,
          color: BmsColors.activeTeal));
  TextStyle h(double s) => TextStyle(
      fontFamily: 'Libre Franklin',
      fontSize: s,
      fontWeight: FontWeight.w700,
      color: BmsColors.primaryText);
  Widget iconBox(IconData i, {Color? bg}) => Container(
      width: 34,
      height: 34,
      decoration: BoxDecoration(
          color: bg ?? const Color(0xFFCCFBF1),
          borderRadius: BorderRadius.circular(8)),
      child: Icon(i, size: 19, color: BmsColors.activeTeal));
  Widget _card(
          {required Widget child,
          EdgeInsets padding = const EdgeInsets.all(24)}) =>
      Container(
          padding: padding,
          decoration: BoxDecoration(
              color: BmsColors.cardBg,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: BmsColors.border),
              boxShadow: [
                BoxShadow(
                    color: BmsColors.sidebarNavy.withValues(alpha: .05),
                    offset: const Offset(0, 1),
                    blurRadius: 3),
                BoxShadow(
                    color: BmsColors.sidebarNavy.withValues(alpha: .03),
                    offset: const Offset(0, 6),
                    blurRadius: 16)
              ]),
          child: child);
  Widget _notice(String s) => Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Text(s,
          style: const TextStyle(color: BmsColors.errorText, fontSize: 13)));
}

class _Lines extends CustomPainter {
  @override
  void paint(Canvas c, Size s) {
    final p = Paint()
      ..color = BmsColors.border
      ..strokeWidth = 2;
    final x = s.width / 2;
    c.drawLine(Offset(x, s.height * .25), Offset(x, s.height * .52), p);
    c.drawLine(
        Offset(x, s.height * .52), Offset(s.width * .25, s.height * .75), p);
    c.drawLine(
        Offset(x, s.height * .52), Offset(s.width * .75, s.height * .75), p);
  }

  @override
  bool shouldRepaint(covariant CustomPainter old) => false;
}

class _Donut extends CustomPainter {
  final int a, u;
  _Donut(this.a, this.u);
  @override
  void paint(Canvas c, Size s) {
    final t = (a + u) == 0 ? 1 : a + u;
    final r = s.shortestSide / 2 - 13;
    final q =
        Rect.fromCircle(center: Offset(s.width / 2, s.height / 2), radius: r);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 18;
    p.color = BmsColors.activeTeal;
    c.drawArc(q, -math.pi / 2, math.pi * 2 * a / t, false, p);
    p.color = const Color(0xFFCBD5E1);
    c.drawArc(
        q, -math.pi / 2 + math.pi * 2 * a / t, math.pi * 2 * u / t, false, p);
  }

  @override
  bool shouldRepaint(covariant _Donut o) => o.a != a || o.u != u;
}
