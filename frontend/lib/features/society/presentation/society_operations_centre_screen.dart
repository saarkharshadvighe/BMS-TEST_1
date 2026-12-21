import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_kit.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_code_copy.dart';

/// Complaint states that are no longer open in the existing lifecycle.
const kClosedComplaintStates = {'resolved', 'verified', 'closed', 'rejected'};

bool swIsOpenComplaint(Map c) => !kClosedComplaintStates.contains(c['status']?.toString().toLowerCase());

/// Equipment category from the stored deviceType only.
String swEquipmentCategory(Map d) {
  final t = (d['deviceType'] ?? '').toString().toLowerCase();
  if (t.contains('pump')) return 'Pumps';
  if (t.contains('tank') || t.contains('level')) return 'Tanks';
  if (t.contains('controller')) return 'Controllers';
  return 'Other';
}

bool swIsConnected(Map d) => (d['connectionStatus'] ?? '').toString().toLowerCase() == 'connected';

IconData swEquipmentIcon(Map d) => switch (swEquipmentCategory(d)) {
      'Pumps' => Icons.settings_input_component_outlined,
      'Tanks' => Icons.propane_tank_outlined,
      'Controllers' => Icons.developer_board_outlined,
      _ => Icons.sensors_outlined,
    };

/// Screen 1 — Society Operations Centre (Distributor-context Society overview).
class SocietyOperationsCentreScreen extends StatefulWidget {
  final String societyId;
  final Map<String, dynamic> society;
  final SocietyPermissions perms;
  final ValueChanged<String> onNavigate;
  final ValueChanged<String> onOpenTower;
  final VoidCallback onAddTower;
  const SocietyOperationsCentreScreen({super.key, required this.societyId, required this.society, required this.perms, required this.onNavigate, required this.onOpenTower, required this.onAddTower});

  @override
  State<SocietyOperationsCentreScreen> createState() => _SocietyOperationsCentreScreenState();
}

class _SocietyOperationsCentreScreenState extends State<SocietyOperationsCentreScreen> {
  bool _loading = true;
  List<Map<String, dynamic>>? _towers;
  final Map<String, Map<String, dynamic>> _overviews = {};
  List<Map<String, dynamic>>? _devices;
  List<Map<String, dynamic>>? _pending;
  List<Map<String, dynamic>>? _staff;
  List<Map<String, dynamic>>? _complaints;
  List<Map<String, dynamic>>? _notices;
  List<Map<String, dynamic>>? _tasks;
  Map<String, dynamic>? _residentMetrics;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<List<Map<String, dynamic>>?> _list(String path) async {
    try {
      final r = await context.read<AuthProvider>().api.get(path);
      return (r as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
    } catch (_) {
      return null; // shown as unavailable, never as zero
    }
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final id = Uri.encodeQueryComponent(widget.societyId);
    final api = context.read<AuthProvider>().api;
    final results = await Future.wait([
      _list('/towers?societyId=$id'),
      _list('/devices?societyId=$id'),
      widget.perms.viewPendingApprovals ? _list('/residential/pending-approvals') : Future.value(null),
      widget.perms.viewStaff ? _list('/staff?societyId=$id') : Future.value(null),
      _list('/complaints?societyId=$id'),
      _list('/notices?societyId=$id'),
      _list('/maintenance?societyId=$id'),
    ]);
    Map<String, dynamic>? residentMetrics;
    try {
      // Distinct approved, verified residents for the whole Society (no cross-tower double counting).
      residentMetrics = Map<String, dynamic>.from(await api.get('/users/resident-count?societyId=$id') as Map);
    } catch (_) {}
    final towers = results[0];
    final overviews = <String, Map<String, dynamic>>{};
    if (towers != null) {
      await Future.wait(towers.map((t) async {
        try {
          overviews[t['id'].toString()] = Map<String, dynamic>.from(await api.get('/towers/${t['id']}/overview') as Map);
        } catch (_) {}
      }));
    }
    if (!mounted) return;
    setState(() {
      _towers = towers;
      _overviews..clear()..addAll(overviews);
      _devices = results[1];
      _pending = results[2]?.where((m) => m['societyId']?.toString() == widget.societyId).toList();
      _staff = results[3];
      _complaints = results[4];
      _notices = results[5];
      _tasks = results[6];
      _residentMetrics = residentMetrics;
      _loading = false;
    });
  }

  int? get _totalFlats => _towers?.fold<int>(0, (s, t) => s + ((t['flatsCount'] ?? 0) as num).toInt());
  int? get _approvedResidents => ((_residentMetrics?['residents'] ?? _residentMetrics?['count']) as num?)?.toInt();
  int? get _activeStaff => _staff?.where((s) => s['isEnabled'] != false && s['deletedAt'] == null).length;
  int? get _openComplaints => _complaints?.where(swIsOpenComplaint).length;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _load,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(24, 22, 24, 28),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Society Operations Centre', style: SwText.pageTitle),
          const SizedBox(height: 6),
          const Text('Water infrastructure availability, property occupancy, and day-to-day society operations.', style: SwText.secondary),
          if (hasSocietyCode(widget.society['societyCode'])) ...[
            const SizedBox(height: 12),
            SocietyCodeBadge(code: widget.society['societyCode'], label: 'Society code for residents'),
          ],
          const SizedBox(height: 16),
          Wrap(spacing: 8, runSpacing: 8, children: [
            if (widget.perms.manageProperty) SwPrimaryButton(label: 'Add Tower', icon: Icons.add_business_outlined, onPressed: widget.onAddTower),
            if (widget.perms.manageOperations) SwOutlineButton(label: 'Create Maintenance Task', onPressed: () => widget.onNavigate('new_task')),
            if (widget.perms.manageOperations) SwOutlineButton(label: 'Publish Notice', onPressed: () => widget.onNavigate('new_notice')),
            SwOutlineButton(label: 'Report Equipment Issue', onPressed: () => widget.onNavigate('equipment')),
          ]),
          const SizedBox(height: 18),
          if (_loading) const SwLoading() else ...[
            _statStrip(),
            const SizedBox(height: 18),
            LayoutBuilder(builder: (context, c) {
              final infra = _waterPanel();
              // Inner grid width is computed here (panel padding 40 + border 2) because
              // LayoutBuilder cannot sit inside the equal-height IntrinsicHeight row.
              final panelWidth = c.maxWidth >= 830 ? (c.maxWidth - 18) * 67 / 100 : c.maxWidth;
              final towers = _towersPanel(panelWidth - 42);
              if (c.maxWidth < 830) return Column(children: [infra, const SizedBox(height: 16), towers]);
              return IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Expanded(flex: 33, child: infra),
                  const SizedBox(width: 18),
                  Expanded(flex: 67, child: towers),
                ]),
              );
            }),
            const SizedBox(height: 18),
            LayoutBuilder(builder: (context, c) {
              final panels = [_pendingPanel(), _complaintsPanel(), _noticesPanel()];
              if (c.maxWidth < 830) return Column(children: [for (final p in panels) Padding(padding: const EdgeInsets.only(bottom: 16), child: p)]);
              return IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Expanded(child: panels[0]), const SizedBox(width: 18),
                  Expanded(child: panels[1]), const SizedBox(width: 18),
                  Expanded(child: panels[2]),
                ]),
              );
            }),
          ],
        ]),
      ),
    );
  }

  Widget _statStrip() {
    final cards = [
      SwStatCard(label: 'Towers', value: _towers?.length, onTap: () => widget.onNavigate('towers')),
      SwStatCard(label: 'Total Flats', value: _totalFlats, onTap: () => widget.onNavigate('towers')),
      SwStatCard(label: 'Approved Residents', value: _approvedResidents, onTap: () => widget.onNavigate('towers')),
      SwStatCard(label: 'Pending Approvals', value: _pending?.length, valueColor: (_pending?.isNotEmpty ?? false) ? SwColors.warning : null, onTap: () => widget.onNavigate('residents')),
      SwStatCard(label: 'Active Staff', value: _activeStaff, onTap: widget.perms.viewStaff ? () => widget.onNavigate('staff') : null),
      SwStatCard(label: 'Open Complaints', value: _openComplaints, valueColor: (_openComplaints ?? 0) > 0 ? SwColors.error : null, onTap: () => widget.onNavigate('complaints')),
    ];
    return LayoutBuilder(builder: (context, c) {
      final cols = c.maxWidth >= 810 ? 6 : c.maxWidth >= 560 ? 3 : 2;
      const gap = 12.0;
      if (cols == 6) {
        return IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (var i = 0; i < cards.length; i++) ...[if (i > 0) const SizedBox(width: gap), Expanded(child: cards[i])],
        ]));
      }
      final w = (c.maxWidth - gap * (cols - 1)) / cols;
      return Wrap(spacing: gap, runSpacing: gap, children: [for (final card in cards) SizedBox(width: w, child: card)]);
    });
  }

  Widget _waterPanel() {
    final devices = _devices;
    return SwPanel(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          const Expanded(child: Text('Water Infrastructure', style: SwText.panelTitle)),
          if (devices != null) Text('${devices.length} device${devices.length == 1 ? '' : 's'}', style: SwText.secondary.copyWith(fontWeight: FontWeight.w600)),
        ]),
        const SizedBox(height: 14),
        if (devices == null)
          SwMessage('Equipment is unavailable right now.', error: true, onRetry: _load)
        else if (devices.isEmpty)
          const SwMessage('No equipment is registered to this Society yet.', icon: Icons.sensors_off_outlined)
        else ...[
          Builder(builder: (context) {
            final cats = ['Pumps', 'Tanks', 'Controllers', if (devices.any((d) => swEquipmentCategory(d) == 'Other')) 'Other'];
            return Row(children: [
              for (var i = 0; i < cats.length; i++) ...[
                if (i > 0) const SizedBox(width: 8),
                Expanded(child: _categoryTile(cats[i], devices.where((d) => swEquipmentCategory(d) == cats[i]).toList())),
              ],
            ]);
          }),
          const SizedBox(height: 12),
          for (final d in devices.take(4)) _equipmentRow(d),
          if (devices.length > 4)
            Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => widget.onNavigate('equipment'), child: Text('View all ${devices.length} devices'))),
        ],
      ]),
    );
  }

  Widget _categoryTile(String label, List<Map<String, dynamic>> items) {
    final connected = items.where(swIsConnected).length;
    final unavailable = items.length - connected;
    final (stateText, stateColor) = items.isEmpty
        ? ('None registered', SwColors.textSecondary)
        : connected == items.length
            ? ('Connected', SwColors.success)
            : connected == 0
                ? ('Not connected', SwColors.textSecondary)
                : ('$unavailable unavailable', SwColors.warning);
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 10, 8, 10),
      decoration: BoxDecoration(color: SwColors.subtle, borderRadius: BorderRadius.circular(8), border: Border.all(color: SwColors.divider)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, maxLines: 1, softWrap: false, overflow: TextOverflow.fade, style: SwText.secondary.copyWith(fontWeight: FontWeight.w600, color: SwColors.text)),
        const SizedBox(height: 6),
        Text('$connected / ${items.length}', style: const TextStyle(fontFamily: SwText.heading, fontSize: 18, fontWeight: FontWeight.w700, color: SwColors.text)),
        const SizedBox(height: 2),
        FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(stateText, maxLines: 1, style: SwText.secondary.copyWith(fontSize: 11, color: stateColor, fontWeight: FontWeight.w600))),
      ]),
    );
  }

  Widget _equipmentRow(Map<String, dynamic> d) {
    final tower = _towers?.firstWhere((t) => t['id'] == d['towerId'], orElse: () => const {})['name']?.toString();
    final location = [if (tower != null) tower, if ((d['locationLabel'] ?? '').toString().isNotEmpty) d['locationLabel'].toString()].join(' • ');
    final status = (d['connectionStatus'] ?? '').toString();
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 10),
      decoration: const BoxDecoration(border: Border(top: BorderSide(color: SwColors.divider))),
      child: Row(children: [
        Icon(swEquipmentIcon(d), size: 17, color: SwColors.primary),
        const SizedBox(width: 10),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(d['name']?.toString() ?? 'Equipment', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.bodyText.copyWith(fontWeight: FontWeight.w600)),
          Text('${d['deviceType'] ?? 'Type not recorded'}${location.isEmpty ? '' : ' • $location'} • Telemetry unavailable', maxLines: 2, overflow: TextOverflow.ellipsis, style: SwText.secondary.copyWith(fontSize: 11)),
        ])),
        const SizedBox(width: 8),
        SwBadge(status.isEmpty ? 'Unknown' : status, tone: swIsConnected(d) ? SwTone.success : SwTone.neutral),
      ]),
    );
  }

  Widget _towersPanel(double width) {
    final towers = _towers;
    return SwPanel(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          const Expanded(child: Text('Towers Portfolio', style: SwText.panelTitle)),
          TextButton(onPressed: () => widget.onNavigate('towers'), style: TextButton.styleFrom(foregroundColor: SwColors.primary), child: const Text('View All Towers', style: TextStyle(fontFamily: SwText.body, fontWeight: FontWeight.w700, fontSize: 12.5))),
        ]),
        const SizedBox(height: 10),
        if (towers == null)
          SwMessage('Towers are unavailable right now.', error: true, onRetry: _load)
        else if (towers.isEmpty)
          SwMessage(widget.perms.manageProperty ? 'No towers yet. Use Add Tower to create the first tower.' : 'No towers have been created for this Society.', icon: Icons.domain_disabled_outlined)
        else
          Builder(builder: (context) {
            final cols = width >= 485 ? 2 : 1;
            final w = ((width - 14 * (cols - 1)) / cols).floorToDouble();
            return Wrap(spacing: 14, runSpacing: 14, children: [for (final t in towers) SizedBox(width: w, child: _towerCard(t))]);
          }),
      ]),
    );
  }

  Widget _towerCard(Map<String, dynamic> t) {
    final ov = _overviews[t['id'].toString()];
    final devices = _devices?.where((d) => d['towerId'] == t['id']).toList();
    final shared = devices?.where((d) => d['flatId'] == null).length;
    final occupied = ov == null ? null : (ov['occupiedFlats'] as num?)?.toInt();
    final connected = devices?.where(swIsConnected).length ?? 0;
    final (eqText, eqColor) = devices == null
        ? ('Equipment unavailable', SwColors.textSecondary)
        : devices.isEmpty
            ? ('No equipment', SwColors.textSecondary)
            : connected == devices.length
                ? ('Connected', SwColors.success)
                : connected == 0
                    ? ('Not connected', SwColors.textSecondary)
                    : ('${devices.length - connected} Unavailable', SwColors.warning);
    return Material(
      color: SwColors.subtle,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        borderRadius: BorderRadius.circular(10),
        onTap: () => widget.onOpenTower(t['id'].toString()),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(10), border: Border.all(color: SwColors.divider)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 36, height: 36,
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(8), border: Border.all(color: SwColors.border)),
              child: const Icon(Icons.apartment, size: 19, color: SwColors.primary),
            ),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(t['name']?.toString() ?? 'Tower', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.cardTitle.copyWith(fontSize: 16)),
              const SizedBox(height: 3),
              Text('${t['floors'] ?? '—'} Floors • ${t['flatsCount'] ?? 0} Flats (${occupied ?? '—'} Occupied)', style: SwText.secondary),
              const SizedBox(height: 6),
              Text.rich(TextSpan(children: [
                TextSpan(text: '${shared ?? '—'} Shared Device${shared == 1 ? '' : 's'} • '),
                TextSpan(text: eqText, style: TextStyle(color: eqColor)),
              ]), style: SwText.secondary),
            ])),
            const SizedBox(width: 6),
            const Text('Open', style: TextStyle(fontFamily: SwText.body, fontSize: 12.5, fontWeight: FontWeight.w700, color: SwColors.primary)),
          ]),
        ),
      ),
    );
  }

  Widget _listPanel({required String title, String? action, VoidCallback? onAction, required List<Widget> children}) => SwPanel(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            Expanded(child: Text(title, style: SwText.panelTitle.copyWith(fontSize: 16))),
            if (action != null) TextButton(onPressed: onAction, style: TextButton.styleFrom(foregroundColor: SwColors.primary), child: Text(action, style: const TextStyle(fontFamily: SwText.body, fontWeight: FontWeight.w700, fontSize: 12.5))),
          ]),
          const SizedBox(height: 8),
          ...children,
        ]),
      );

  Widget _row(String title, String subtitle, Widget? trailing) => Container(
        padding: const EdgeInsets.symmetric(vertical: 9),
        decoration: const BoxDecoration(border: Border(top: BorderSide(color: SwColors.divider))),
        child: Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.bodyText.copyWith(fontWeight: FontWeight.w600)),
            Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary.copyWith(fontSize: 11.5)),
          ])),
          if (trailing != null) ...[const SizedBox(width: 8), trailing],
        ]),
      );

  Widget _pendingPanel() {
    final p = _pending;
    return _listPanel(
      title: 'Pending Resident Approvals',
      action: widget.perms.viewPendingApprovals ? (widget.perms.reviewMembership ? 'Review' : 'View') : null,
      onAction: () => widget.onNavigate('residents'),
      children: [
        if (!widget.perms.viewPendingApprovals)
          const SwMessage('Membership review is not available for your role.')
        else if (p == null)
          SwMessage('Pending approvals are unavailable.', error: true, onRetry: _load)
        else if (p.isEmpty)
          const SwMessage('No memberships are awaiting approval.', icon: Icons.how_to_reg_outlined)
        else
          for (final m in p.take(4)) _row(m['fullName']?.toString() ?? '—', '${m['towerName'] ?? 'Tower'} • Flat ${m['flatNumber'] ?? '—'} • ${m['residentType'] ?? 'Resident'}', SwBadge.status('Pending')),
      ],
    );
  }

  Widget _complaintsPanel() {
    final open = _complaints?.where(swIsOpenComplaint).toList();
    final tasks = _tasks?.where((t) => !{'verified', 'closed', 'cancelled'}.contains(t['status']?.toString().toLowerCase())).toList();
    return _listPanel(
      title: 'Complaints & Maintenance',
      action: 'View All',
      onAction: () => widget.onNavigate('complaints'),
      children: [
        if (open == null)
          SwMessage('Complaints are unavailable.', error: true, onRetry: _load)
        else if (open.isEmpty)
          const SwMessage('No open complaints.', icon: Icons.check_circle_outline)
        else
          for (final c in open.take(3)) _row(c['category']?.toString() ?? 'Complaint', '${c['description'] ?? ''}'.trim().isEmpty ? swDate(c['createdAt']) : '${c['description']}', SwBadge.status(c['status']?.toString())),
        if (tasks != null && tasks.isNotEmpty)
          _row('${tasks.length} active maintenance task${tasks.length == 1 ? '' : 's'}', tasks.first['title']?.toString() ?? '', TextButton(onPressed: () => widget.onNavigate('maintenance'), child: const Text('Open'))),
      ],
    );
  }

  Widget _noticesPanel() {
    final n = _notices;
    return _listPanel(
      title: 'Recent Notices',
      action: 'View All',
      onAction: () => widget.onNavigate('notices'),
      children: [
        if (n == null)
          SwMessage('Notices are unavailable.', error: true, onRetry: _load)
        else if (n.isEmpty)
          const SwMessage('No published notices.', icon: Icons.campaign_outlined)
        else
          for (final x in n.take(3)) _row(x['title']?.toString() ?? 'Notice', 'Published ${swDate(x['publishedAt'] ?? x['createdAt'])}', null),
      ],
    );
  }
}
