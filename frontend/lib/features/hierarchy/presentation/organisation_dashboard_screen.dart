import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/organisation_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_code_copy.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/add_business_page.dart';

class OrganisationDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  final String? organisationId;
  final String? organisationName;
  final void Function(String organisationId, String organisationName)? onAddSubOrganisation;
  const OrganisationDashboardScreen({
    super.key,
    required this.onNavigateTab,
    this.organisationId,
    this.organisationName,
    this.onAddSubOrganisation,
  });

  @override
  State<OrganisationDashboardScreen> createState() =>
      _OrganisationDashboardScreenState();
}

class _OrganisationDashboardScreenState
    extends State<OrganisationDashboardScreen> {
  bool _loading = true;
  String? _error;
  int _subOrgsCount = 0;
  int _buildersCount = 0;
  int _societiesCount = 0;
  int _towersCount = 0;
  int _flatsCount = 0;
  int _equipmentCount = 0;
  bool _isSubOrg = false;
  List<dynamic> _subOrgs = [];
  List<dynamic> _builders = [];
  List<dynamic> _societies = [];
  List<dynamic> _logs = [];
  int _propertyTab = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final api = context.read<AuthProvider>().api;
    try {
      final orgId = widget.organisationId ??
          context.read<AuthProvider>().workspace?['organisationId'];
      if (orgId == null) throw StateError('Organisation workspace is not selected');
      final encodedOrgId = Uri.encodeQueryComponent(orgId.toString());
      final results = await Future.wait([
        api.get('/organisations/$orgId/overview'),
        api.get('/organisations?parentOrganisationId=$encodedOrgId'),
        api.get('/builders?organisationId=$encodedOrgId'),
        api.get('/societies?organisationId=$encodedOrgId'),
        api.get('/projects?organisationId=$encodedOrgId'),
        api.get('/audit-logs?limit=4&organisationId=$encodedOrgId'),
      ]);
      if (!mounted) return;
      final overview = results[0] as Map<String, dynamic>;
      final allOrgs = results[1] as List<dynamic>;
      final allBuilders = results[2] as List<dynamic>;
      final allSocieties = results[3] as List<dynamic>;

      setState(() {
        _subOrgsCount = (overview['subOrganisations'] as num?)?.toInt() ?? 0;
        _buildersCount = (overview['builders'] as num?)?.toInt() ?? 0;
        _societiesCount = (overview['societies'] as num?)?.toInt() ?? 0;
        _towersCount = (overview['towers'] as num?)?.toInt() ?? 0;
        _flatsCount = (overview['flats'] as num?)?.toInt() ?? 0;
        _equipmentCount = (overview['equipment'] as num?)?.toInt() ??
            (overview['devices'] as num?)?.toInt() ??
            0;
        _isSubOrg = overview['parentOrganisationId'] != null;
        _subOrgs = allOrgs
            .where((o) => o is Map && o['parentOrganisationId'] == orgId)
            .toList();
        _builders = allBuilders
            .where((b) => b is Map && b['organisationId'] == orgId)
            .toList();
        _societies = allSocieties;
        _logs = results[5] as List<dynamic>;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load organisation overview from the backend.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    final remaining = (5 - _subOrgsCount).clamp(0, 5);

    return RefreshIndicator(
      onRefresh: _load,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (_error != null) ...[
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: BmsColors.errorBg,
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xFFFECACA)),
                ),
                child: Text(_error!,
                    style: const TextStyle(color: BmsColors.errorText, fontSize: 12.5)),
              ),
            ],
            // Single horizontal statistics strip
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: BmsColors.cardBg,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: BmsColors.border),
              ),
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final wide = constraints.maxWidth >= 860;
                  final items = [
                    if (!_isSubOrg)
                      Expanded(
                        flex: 2,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                const Text('Direct Sub-organisations',
                                    style: TextStyle(
                                        fontSize: 11.5,
                                        color: BmsColors.secondaryText)),
                                const Spacer(),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                      horizontal: 6, vertical: 1),
                                  decoration: BoxDecoration(
                                    color: BmsColors.tableHeaderBg,
                                    borderRadius: BorderRadius.circular(4),
                                  ),
                                  child: Text('$remaining remaining',
                                      style: const TextStyle(
                                          fontSize: 10.5,
                                          color: BmsColors.secondaryText)),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text('$_subOrgsCount / 5',
                                style: const TextStyle(
                                    fontSize: 20,
                                    fontWeight: FontWeight.w700,
                                    color: BmsColors.primaryText)),
                            const SizedBox(height: 6),
                            BmsCapacityBar(used: _subOrgsCount, max: 5),
                          ],
                        ),
                      ),
                    _StripMetric(label: 'Associated Builders', value: '$_buildersCount'),
                    _StripMetric(label: 'Societies', value: '$_societiesCount'),
                    _StripMetric(label: 'Towers', value: '$_towersCount'),
                    _StripMetric(label: 'Flats', value: '$_flatsCount'),
                    _StripMetric(label: 'Registered Equipment', value: '$_equipmentCount'),
                  ];
                  if (!wide) {
                    return Wrap(
                      spacing: 16,
                      runSpacing: 12,
                      children: [
                        Text('Direct Sub-orgs: $_subOrgsCount/5',
                            style: const TextStyle(fontWeight: FontWeight.w600)),
                        Text('Builders: $_buildersCount'),
                        Text('Societies: $_societiesCount'),
                        Text('Towers: $_towersCount'),
                        Text('Flats: $_flatsCount'),
                        Text('Equipment: $_equipmentCount'),
                      ],
                    );
                  }
                  return IntrinsicHeight(
                    child: Row(
                      children: [
                        for (int i = 0; i < items.length; i++) ...[
                          items[i],
                          if (i < items.length - 1)
                            const VerticalDivider(
                                width: 24, thickness: 1, color: BmsColors.border),
                        ],
                      ],
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 14),
            // Upper row: Business Portfolio (68%) + Associated Builders (32%)
            LayoutBuilder(
              builder: (context, constraints) {
                final twoCol = constraints.maxWidth >= 960;
                final portfolio = _buildBusinessPortfolio();
                final buildersPanel = _buildAssociatedBuilders();
                if (!twoCol) {
                  return Column(
                    children: [
                      portfolio,
                      const SizedBox(height: 14),
                      buildersPanel,
                    ],
                  );
                }
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(flex: 68, child: portfolio),
                    const SizedBox(width: 14),
                    Expanded(flex: 32, child: buildersPanel),
                  ],
                );
              },
            ),
            const SizedBox(height: 14),
            // Lower row: 4 panels
            LayoutBuilder(
              builder: (context, constraints) {
                final fourCol = constraints.maxWidth >= 1024;
                final panels = [
                  _buildPropertyPortfolio(),
                  _buildWaterEquipmentHealth(),
                  _buildInvitationsFeed(),
                  _buildQuickActions(),
                ];
                if (!fourCol) {
                  return Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    children: panels
                        .map((p) => SizedBox(
                              width: constraints.maxWidth >= 680
                                  ? (constraints.maxWidth - 12) / 2
                                  : constraints.maxWidth,
                              child: p,
                            ))
                        .toList(),
                  );
                }
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (int i = 0; i < panels.length; i++) ...[
                      Expanded(child: panels[i]),
                      if (i < panels.length - 1) const SizedBox(width: 12),
                    ],
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBusinessPortfolio() {
    return BmsSectionCard(
      title: 'Business Portfolio',
      trailing: _isSubOrg
          ? null
          : TextButton(
              onPressed: () => widget.onNavigateTab('organisations'),
              child: const Text('View All', style: TextStyle(fontSize: 12)),
            ),
      child: _isSubOrg
          ? const Text(
              'Sub-organisations cannot create further child Sub-organisations.',
              style: TextStyle(fontSize: 12.5, color: BmsColors.secondaryText),
            )
          : _subOrgs.isEmpty
              ? const Text(
                  'No direct Sub-organisations created yet.',
                  style: TextStyle(fontSize: 12.5, color: BmsColors.secondaryText),
                )
              : GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    crossAxisSpacing: 12,
                    mainAxisSpacing: 12,
                    mainAxisExtent: 152,
                  ),
                  itemCount: _subOrgs.length > 4 ? 4 : _subOrgs.length,
                  itemBuilder: (ctx, i) {
                    final sub = _subOrgs[i] as Map<String, dynamic>;
                    return Container(
                      decoration: BoxDecoration(
                        color: BmsColors.cardBg,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: BmsColors.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            height: 4,
                            decoration: const BoxDecoration(
                              color: BmsColors.purpleAccent,
                              borderRadius: BorderRadius.vertical(
                                  top: Radius.circular(7)),
                            ),
                          ),
                          Expanded(
                            child: Padding(
                              padding: const EdgeInsets.all(12),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    sub['name']?.toString() ?? 'Sub-organisation',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontSize: 14,
                                      fontWeight: FontWeight.w700,
                                      color: BmsColors.primaryText,
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    'Devices: ${sub['devicesCount'] ?? 0} • Limit: ${sub['deviceLimit'] ?? 100}',
                                    style: const TextStyle(
                                        fontSize: 11.5,
                                        color: BmsColors.secondaryText),
                                  ),
                                  const Spacer(),
                                  SizedBox(
                                    width: double.infinity,
                                    height: 32,
                                    child: FilledButton(
                                      onPressed: () => Navigator.of(context).push(
                                        MaterialPageRoute(
                                          builder: (_) => OrganisationShell(
                                            organisationId: sub['id']?.toString(),
                                            organisationName: sub['name']?.toString(),
                                            isSubOrganisation: true,
                                          ),
                                        ),
                                      ),
                                      style: FilledButton.styleFrom(
                                        backgroundColor: BmsColors.primaryBlue,
                                        shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(6),
                                        ),
                                      ),
                                      child: const Text('Open Workspace',
                                          style: TextStyle(fontSize: 12)),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
    );
  }

  Widget _buildAssociatedBuilders() {
    return BmsSectionCard(
      title: 'Associated Builders (${_builders.length})',
      trailing: TextButton(
        onPressed: () => widget.onNavigateTab('builders'),
        child: const Text('All', style: TextStyle(fontSize: 12)),
      ),
      child: _builders.isEmpty
          ? const Text(
              'No builders associated with this Organisation.',
              style: TextStyle(fontSize: 12.5, color: BmsColors.secondaryText),
            )
          : Column(
              children: _builders.take(4).map((raw) {
                final b = raw as Map<String, dynamic>;
                return Container(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  decoration: const BoxDecoration(
                    border: Border(
                      bottom: BorderSide(color: Color(0xFFEAEFF4), width: 1),
                    ),
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              b['name']?.toString() ?? 'Builder',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                  fontSize: 13, fontWeight: FontWeight.w600),
                            ),
                            const Text('Active',
                                style: TextStyle(
                                    fontSize: 11, color: BmsColors.successText)),
                          ],
                        ),
                      ),
                      OutlinedButton(
                        onPressed: () => Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => BuilderShell(
                              builderId: b['id']?.toString(),
                              builderName: b['name']?.toString(),
                              organisationId: widget.organisationId,
                              organisationName: b['organisationName']?.toString(),
                            ),
                          ),
                        ),
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          side: const BorderSide(color: BmsColors.border),
                          minimumSize: const Size(0, 28),
                        ),
                        child: const Text('View Workspace',
                            style: TextStyle(
                                fontSize: 11, color: BmsColors.primaryText)),
                      ),
                    ],
                  ),
                );
              }).toList(),
            ),
    );
  }

  Widget _buildPropertyPortfolio() {
    final direct = _societies.where((s) => s is Map && s['builderId'] == null).toList();
    final builderManaged = _societies.where((s) => s is Map && s['builderId'] != null).toList();
    final activeList = _propertyTab == 0 ? direct : builderManaged;

    return BmsSectionCard(
      title: 'Property Portfolio',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: ChoiceChip(
                  label: Text('Directly Managed (${direct.length})',
                      style: const TextStyle(fontSize: 11)),
                  selected: _propertyTab == 0,
                  onSelected: (_) => setState(() => _propertyTab = 0),
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: ChoiceChip(
                  label: Text('Builder-Managed (${builderManaged.length})',
                      style: const TextStyle(fontSize: 11)),
                  selected: _propertyTab == 1,
                  onSelected: (_) => setState(() => _propertyTab = 1),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (activeList.isEmpty)
            const Text('No societies in this category.',
                style: TextStyle(fontSize: 12, color: BmsColors.secondaryText))
          else
            for (final s in activeList.take(3))
              Material(
                color: Colors.transparent,
                child: ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.location_city_outlined,
                    color: BmsColors.activeTeal, size: 20),
                title: Text(s['name']?.toString() ?? 'Society',
                    style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
                subtitle: Row(children: [
                  Flexible(
                    child: Text('Code: ${s['societyCode'] ?? '—'}',
                        maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 11)),
                  ),
                  if (hasSocietyCode(s['societyCode']))
                    SocietyCodeCopyButton(code: s['societyCode'].toString(), size: 13),
                ]),
                onTap: () => widget.onNavigateTab('societies'),
                ),
              ),
        ],
      ),
    );
  }

  Widget _buildWaterEquipmentHealth() {
    return BmsSectionCard(
      title: 'Water & Equipment Health',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            crossAxisSpacing: 8,
            mainAxisSpacing: 8,
            mainAxisExtent: 64,
            children: [
              _MiniHealthBox(label: 'Pumps', value: '—'),
              _MiniHealthBox(label: 'Water Tanks', value: '—'),
              _MiniHealthBox(label: 'Controllers', value: '$_equipmentCount'),
              _MiniHealthBox(label: 'Faults', value: '—'),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            'Awaiting live telemetry connection.',
            style: TextStyle(fontSize: 11, color: BmsColors.secondaryText),
          ),
        ],
      ),
    );
  }

  Widget _buildInvitationsFeed() {
    return BmsSectionCard(
      title: 'Invitations & Activity Feed',
      trailing: TextButton(
        onPressed: () => widget.onNavigateTab('activity'),
        child: const Text('All', style: TextStyle(fontSize: 12)),
      ),
      child: _logs.isEmpty
          ? const Text('No recent activity.',
              style: TextStyle(fontSize: 12, color: BmsColors.secondaryText))
          : Column(
              children: _logs.take(4).map((raw) {
                final log = raw as Map<String, dynamic>;
                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      const Icon(Icons.circle, size: 7, color: BmsColors.primaryBlue),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${log['actionType'] ?? ''} • ${log['entityType'] ?? ''}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                );
              }).toList(),
            ),
    );
  }

  Widget _buildQuickActions() {
    return BmsSectionCard(
      title: 'Quick Actions Panel',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!_isSubOrg) ...[
            BmsQuickActionButton(
              label: 'Add Sub-organisation',
              icon: Icons.add,
              onTap: _subOrgsCount < 5
                  ? () async {
                      final created = await openAddBusinessPage(context, 'SUB_ORGANISATION');
                      if (created && mounted) _load();
                    }
                  : null,
              disabledReason: 'Maximum of 5 direct Sub-organisations reached.',
            ),
            const SizedBox(height: 6),
          ],
          BmsQuickActionButton(
            label: 'Add Builder',
            icon: Icons.add,
            onTap: () async {
              final created = await openAddBusinessPage(context, 'BUILDER');
              if (created && mounted) _load();
            },
          ),
          const SizedBox(height: 6),
          BmsQuickActionButton(
            label: 'Add Society',
            icon: Icons.add,
            onTap: () => widget.onNavigateTab('societies'),
          ),
          const SizedBox(height: 6),
          BmsQuickActionButton(
            label: 'Create Project',
            icon: Icons.add,
            onTap: () => widget.onNavigateTab('projects'),
          ),
          const SizedBox(height: 6),
          BmsQuickActionButton(
            label: 'View Equipment',
            icon: Icons.sensors_outlined,
            onTap: () => widget.onNavigateTab('infrastructure'),
          ),
        ],
      ),
    );
  }
}

class _StripMetric extends StatelessWidget {
  final String label;
  final String value;
  const _StripMetric({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 11.5, color: BmsColors.secondaryText),
          ),
          const SizedBox(height: 4),
          Text(
            value,
            style: const TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w700,
              color: BmsColors.primaryText,
            ),
          ),
        ],
      ),
    );
  }
}

class _MiniHealthBox extends StatelessWidget {
  final String label;
  final String value;
  const _MiniHealthBox({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: BmsColors.tableHeaderBg,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Text(label,
              style: const TextStyle(
                  fontSize: 11, color: BmsColors.secondaryText)),
          Text(value,
              style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: BmsColors.primaryText)),
        ],
      ),
    );
  }
}
