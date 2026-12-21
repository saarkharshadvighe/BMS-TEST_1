import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/builder_shell.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_code_copy.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/add_business_page.dart';

class BuilderDashboardScreen extends StatefulWidget {
  final void Function(String tabKey) onNavigateTab;
  final String? builderId;

  const BuilderDashboardScreen({
    super.key,
    required this.onNavigateTab,
    this.builderId,
  });

  @override
  State<BuilderDashboardScreen> createState() => _BuilderDashboardScreenState();
}

class _BuilderDashboardScreenState extends State<BuilderDashboardScreen> {
  bool _loading = true;
  String? _error;
  List<dynamic> _builders = [];
  List<dynamic> _projects = [];
  List<dynamic> _societies = [];
  List<dynamic> _towers = [];
  List<dynamic> _devices = [];
  List<dynamic> _invitations = [];
  bool _isSubBuilder = false;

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
      final bId = widget.builderId ??
          context.read<AuthProvider>().workspace?['builderId']?.toString();
      final results = await Future.wait([
        api.get('/builders'),
        api.get(bId != null ? '/projects?builderId=$bId' : '/projects'),
        api.get(bId != null ? '/societies?builderId=$bId' : '/societies'),
        api.get(bId != null ? '/towers?builderId=$bId' : '/towers'),
        api.get(bId != null ? '/devices?builderId=$bId' : '/devices'),
      ]);
      List<dynamic> invites = [];
      try {
        final invRes = await api.get('/invitations');
        if (invRes is List) invites = invRes;
      } catch (_) {}

      if (!mounted) return;
      final allBuilders = results[0] as List<dynamic>;
      final current = bId == null
          ? null
          : allBuilders.cast<Map<String, dynamic>?>().firstWhere(
                (b) => b?['id']?.toString() == bId,
                orElse: () => null,
              );
      setState(() {
        _builders = bId == null
            ? allBuilders
            : allBuilders
                .where((b) => b is Map && b['parentBuilderId'] == bId)
                .toList();
        _isSubBuilder = current?['parentBuilderId'] != null;
        _projects = results[1] as List<dynamic>;
        _societies = results[2] as List<dynamic>;
        _towers = results[3] as List<dynamic>;
        _devices = results[4] as List<dynamic>;
        _invitations = invites;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load Builder overview from the backend.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    final subCount = _builders.length;
    final remaining = (5 - subCount).clamp(0, 5);

    return RefreshIndicator(
      onRefresh: _load,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Property & Infrastructure Management',
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w700,
                color: BmsColors.primaryText,
              ),
            ),
            const SizedBox(height: 10),
            if (_error != null) ...[
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: BmsColors.warningBg,
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: const Color(0xFFFDE68A)),
                ),
                child: Text(_error!,
                    style: const TextStyle(
                        color: BmsColors.warningText, fontSize: 12.5)),
              ),
            ],
            // 8-section horizontal statistics strip
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: BmsColors.cardBg,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: BmsColors.border),
              ),
              child: LayoutBuilder(
                builder: (context, constraints) {
                  if (constraints.maxWidth < 900) {
                    return Wrap(
                      spacing: 16,
                      runSpacing: 8,
                      children: [
                        if (!_isSubBuilder) Text('Sub-builders: $subCount/5'),
                        Text('Projects: ${_projects.length}'),
                        Text('Societies: ${_societies.length}'),
                        Text('Towers: ${_towers.length}'),
                        Text('Equipment: ${_devices.length}'),
                      ],
                    );
                  }
                  final items = [
                    if (!_isSubBuilder)
                      _BuilderMetric(
                        label: 'Direct Sub-builders',
                        value: '$subCount/5 ($remaining left)',
                      ),
                    _BuilderMetric(label: 'Projects', value: '${_projects.length}'),
                    _BuilderMetric(label: 'Societies', value: '${_societies.length}'),
                    _BuilderMetric(label: 'Towers', value: '${_towers.length}'),
                    const _BuilderMetric(label: 'Flats', value: '—'),
                    const _BuilderMetric(label: 'Residents', value: '—'),
                    _BuilderMetric(
                        label: 'Installed Equipment', value: '${_devices.length}'),
                    const _BuilderMetric(label: 'Pending Handovers', value: '—'),
                  ];
                  return IntrinsicHeight(
                    child: Row(
                      children: [
                        for (int i = 0; i < items.length; i++) ...[
                          Expanded(child: items[i]),
                          if (i < items.length - 1)
                            const VerticalDivider(
                                width: 16, thickness: 1, color: BmsColors.border),
                        ],
                      ],
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 14),
            // 64:36 Main Content
            LayoutBuilder(
              builder: (context, constraints) {
                final twoCol = constraints.maxWidth >= 980;
                final left = Column(
                  children: [
                    _buildPropertyPortfolio(),
                    const SizedBox(height: 14),
                    _buildSubBuilderNetwork(),
                  ],
                );
                final right = Column(
                  children: [
                    _buildInstalledInfrastructure(),
                    const SizedBox(height: 12),
                    _buildProjectHandover(),
                    const SizedBox(height: 12),
                    _buildInvitations(),
                    const SizedBox(height: 12),
                    _buildQuickActions(subCount),
                  ],
                );
                if (!twoCol) {
                  return Column(
                    children: [left, const SizedBox(height: 14), right],
                  );
                }
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(flex: 64, child: left),
                    const SizedBox(width: 14),
                    Expanded(flex: 36, child: right),
                  ],
                );
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPropertyPortfolio() {
    return BmsSectionCard(
      title: 'Property Portfolio',
      trailing: TextButton(
        onPressed: () => widget.onNavigateTab('societies'),
        child: const Text('View All', style: TextStyle(fontSize: 12)),
      ),
      child: _societies.isEmpty
          ? const Text(
              'No societies assigned to this Builder yet.',
              style: TextStyle(fontSize: 12.5, color: BmsColors.secondaryText),
            )
          : LayoutBuilder(
              builder: (context, constraints) {
                final cols = constraints.maxWidth >= 640 ? 3 : 2;
                return GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: cols,
                    crossAxisSpacing: 10,
                    mainAxisSpacing: 10,
                    mainAxisExtent: 146,
                  ),
                  itemCount: _societies.length > 6 ? 6 : _societies.length,
                  itemBuilder: (ctx, i) {
                    final s = _societies[i] as Map<String, dynamic>;
                    return Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FBFE),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: BmsColors.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(Icons.location_city_outlined,
                                  size: 18, color: BmsColors.activeTeal),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  s['name']?.toString() ?? 'Society',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Row(children: [
                            Flexible(
                              child: Text(
                                'Code: ${s['societyCode'] ?? '—'}',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                    fontSize: 11, color: BmsColors.secondaryText),
                              ),
                            ),
                            if (hasSocietyCode(s['societyCode']))
                              SocietyCodeCopyButton(code: s['societyCode'].toString(), size: 13),
                          ]),
                          const Spacer(),
                          SizedBox(
                            width: double.infinity,
                            height: 28,
                            child: OutlinedButton(
                              onPressed: () => widget.onNavigateTab('societies'),
                              style: OutlinedButton.styleFrom(
                                side: const BorderSide(color: BmsColors.activeTeal),
                                shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(5)),
                              ),
                              child: const Text('Open Workspace',
                                  style: TextStyle(
                                      fontSize: 11, color: BmsColors.activeTeal)),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                );
              },
            ),
    );
  }

  Widget _buildSubBuilderNetwork() {
    return BmsSectionCard(
      title: 'Sub-builder Network',
      trailing: _isSubBuilder
          ? null
          : TextButton(
              onPressed: () => widget.onNavigateTab('sub_builders'),
              child: const Text('Manage', style: TextStyle(fontSize: 12)),
            ),
      child: _isSubBuilder
          ? const Text(
              'Sub-builders cannot create further child Sub-builders.',
              style: TextStyle(fontSize: 12.5, color: BmsColors.secondaryText),
            )
          : _builders.isEmpty
              ? const Text(
                  'No direct Sub-builders created yet.',
                  style: TextStyle(
                      fontSize: 12.5, color: BmsColors.secondaryText),
                )
              : GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    crossAxisSpacing: 10,
                    mainAxisSpacing: 10,
                    mainAxisExtent: 112,
                  ),
                  itemCount: _builders.length > 4 ? 4 : _builders.length,
                  itemBuilder: (ctx, i) {
                    final sb = _builders[i] as Map<String, dynamic>;
                    return Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: BmsColors.purpleBg.withValues(alpha: 0.45),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFD8CCF0)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(Icons.layers_outlined,
                                  size: 16, color: BmsColors.purpleAccent),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  sb['name']?.toString() ?? 'Sub-builder',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                      fontSize: 13,
                                      fontWeight: FontWeight.w700),
                                ),
                              ),
                            ],
                          ),
                          const Spacer(),
                          SizedBox(
                            width: double.infinity,
                            height: 28,
                            child: OutlinedButton(
                              onPressed: () => Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => BuilderShell(
                                    builderId: sb['id']?.toString(),
                                    builderName: sb['name']?.toString(),
                                    isSubBuilder: true,
                                  ),
                                ),
                              ),
                              style: OutlinedButton.styleFrom(
                                backgroundColor: Colors.white,
                                side: const BorderSide(color: BmsColors.border),
                              ),
                              child: const Text('Open Workspace',
                                  style: TextStyle(
                                      fontSize: 11,
                                      color: BmsColors.primaryText)),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
    );
  }

  Widget _buildInstalledInfrastructure() {
    return BmsSectionCard(
      title: 'Installed Infrastructure',
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              const _InfraChip(label: 'Pumps', value: '—', icon: Icons.water_outlined),
              const _InfraChip(label: 'UG Tanks', value: '—', icon: Icons.storage_outlined),
              const _InfraChip(label: 'OH Tanks', value: '—', icon: Icons.waves_outlined),
              _InfraChip(
                  label: 'Controllers',
                  value: '${_devices.length}',
                  icon: Icons.memory_outlined),
              const _InfraChip(label: 'Active Faults', value: '—', icon: Icons.warning_amber_outlined),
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

  Widget _buildProjectHandover() {
    return BmsSectionCard(
      title: 'Project Handover',
      padding: const EdgeInsets.all(12),
      trailing: TextButton(
        onPressed: () => widget.onNavigateTab('handover'),
        child: const Text('Manage', style: TextStyle(fontSize: 12)),
      ),
      child: _projects.isEmpty
          ? const Text('No projects available for handover.',
              style: TextStyle(fontSize: 12, color: BmsColors.secondaryText))
          : Column(
              children: _projects.take(4).map((raw) {
                final p = raw as Map<String, dynamic>;
                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          p['name']?.toString() ?? 'Project',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                      BmsStatusBadge.fromStatus(
                          p['status']?.toString() ?? 'Active'),
                    ],
                  ),
                );
              }).toList(),
            ),
    );
  }

  Widget _buildInvitations() {
    return BmsSectionCard(
      title: 'Administrator Invitations',
      padding: const EdgeInsets.all(12),
      trailing: TextButton(
        onPressed: () => widget.onNavigateTab('invitations'),
        child: const Text('All', style: TextStyle(fontSize: 12)),
      ),
      child: _invitations.isEmpty
          ? const Text('No recent administrator invitations.',
              style: TextStyle(fontSize: 12, color: BmsColors.secondaryText))
          : Column(
              children: _invitations.take(3).map((raw) {
                final inv = raw as Map<String, dynamic>;
                return Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          inv['email']?.toString() ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                      BmsStatusBadge.fromStatus(
                          inv['status']?.toString() ?? 'Pending'),
                    ],
                  ),
                );
              }).toList(),
            ),
    );
  }

  Widget _buildQuickActions(int subCount) {
    return BmsSectionCard(
      title: 'Quick Actions',
      padding: const EdgeInsets.all(12),
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          if (!_isSubBuilder)
            FilledButton(
              onPressed: subCount < 5
                  ? () async {
                      final created = await openAddBusinessPage(context, 'SUB_BUILDER');
                      if (created && mounted) _load();
                    }
                  : null,
              style: FilledButton.styleFrom(
                backgroundColor: BmsColors.primaryBlue,
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              ),
              child: const Text('Add Sub-builder', style: TextStyle(fontSize: 12)),
            ),
          FilledButton(
            onPressed: () => widget.onNavigateTab('projects'),
            style: FilledButton.styleFrom(
              backgroundColor: BmsColors.primaryBlue,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            ),
            child: const Text('Create Project', style: TextStyle(fontSize: 12)),
          ),
          FilledButton(
            onPressed: () => widget.onNavigateTab('societies'),
            style: FilledButton.styleFrom(
              backgroundColor: BmsColors.primaryBlue,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            ),
            child: const Text('Add Society', style: TextStyle(fontSize: 12)),
          ),
          FilledButton(
            onPressed: () => widget.onNavigateTab('infrastructure'),
            style: FilledButton.styleFrom(
              backgroundColor: BmsColors.activeTeal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            ),
            child: const Text('View Installed Equipment',
                style: TextStyle(fontSize: 12)),
          ),
          FilledButton(
            onPressed: () => widget.onNavigateTab('handover'),
            style: FilledButton.styleFrom(
              backgroundColor: BmsColors.activeTeal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            ),
            child: const Text('Initiate Handover',
                style: TextStyle(fontSize: 12)),
          ),
        ],
      ),
    );
  }
}

class _BuilderMetric extends StatelessWidget {
  final String label;
  final String value;
  const _BuilderMetric({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 11, color: BmsColors.secondaryText),
        ),
        const SizedBox(height: 3),
        Text(
          value,
          style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w700,
              color: BmsColors.primaryText),
        ),
      ],
    );
  }
}

class _InfraChip extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  const _InfraChip({
    required this.label,
    required this.value,
    required this.icon,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 96,
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: BmsColors.tableHeaderBg,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Column(
        children: [
          Icon(icon, size: 18, color: BmsColors.primaryBlue),
          const SizedBox(height: 4),
          Text(value,
              style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: BmsColors.primaryText)),
          Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                  fontSize: 10.5, color: BmsColors.secondaryText)),
        ],
      ),
    );
  }
}
