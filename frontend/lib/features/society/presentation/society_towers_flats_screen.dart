import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_kit.dart';
import 'package:saark_bms_frontend/features/society/presentation/widgets/society_workspace_shell.dart';

/// Per-flat occupancy using the existing approved definition:
/// Occupied = at least one approved, email-verified membership.
/// Pending memberships and legacy occupancy flags without an approved
/// membership are Unknown — never shown as confirmed Vacant or Occupied.
enum FlatOccupancy { occupied, vacant, unknown }

class FlatState {
  final FlatOccupancy occupancy;
  final String detail;
  const FlatState(this.occupancy, this.detail);

  String get label => switch (occupancy) { FlatOccupancy.occupied => 'Occupied', FlatOccupancy.vacant => 'Vacant', FlatOccupancy.unknown => 'Unknown' };
  SwTone get tone => switch (occupancy) { FlatOccupancy.occupied => SwTone.success, FlatOccupancy.vacant => SwTone.neutral, FlatOccupancy.unknown => SwTone.warning };

  static FlatState of(Map flat, {required bool hasPending}) {
    final count = ((flat['residentsCount'] ?? 0) as num).toInt();
    if (count > 0) {
      final types = (flat['residentTypes'] as List?)?.map((e) => e.toString()).where((e) => e.isNotEmpty).toList() ?? const [];
      final who = '$count resident${count == 1 ? '' : 's'}';
      return FlatState(FlatOccupancy.occupied, types.isEmpty ? who : '${types.join(' / ')} • $who');
    }
    if (hasPending) return const FlatState(FlatOccupancy.unknown, 'Pending approval');
    final stored = (flat['occupancyStatus'] ?? 'Vacant').toString();
    if (stored.toLowerCase() != 'vacant') return FlatState(FlatOccupancy.unknown, 'Recorded as $stored • no approved membership');
    return const FlatState(FlatOccupancy.vacant, 'No active membership');
  }
}

/// Screen 2 — Towers & Flats Management.
class SocietyTowersFlatsScreen extends StatefulWidget {
  final String societyId;
  final Map<String, dynamic> society;
  final SocietyPermissions perms;
  final String? selectedTowerId;
  final String? highlightedFlatId;
  final ValueChanged<String> onSelectTower;
  final ValueChanged<Map<String, dynamic>> onOpenFlat;
  final VoidCallback onAddTower;
  final ValueChanged<Map<String, dynamic>> onEditTower;
  const SocietyTowersFlatsScreen({super.key, required this.societyId, required this.society, required this.perms, this.selectedTowerId, this.highlightedFlatId, required this.onSelectTower, required this.onOpenFlat, required this.onAddTower, required this.onEditTower});

  @override
  State<SocietyTowersFlatsScreen> createState() => _SocietyTowersFlatsScreenState();
}

class _SocietyTowersFlatsScreenState extends State<SocietyTowersFlatsScreen> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _towers = [];
  final Map<String, Map<String, dynamic>?> _overviews = {};
  Set<String> _pendingFlatIds = {};
  String? _selected;
  bool _flatsLoading = false;
  String? _flatsError;
  List<Map<String, dynamic>> _flats = [];

  @override
  void initState() {
    super.initState();
    _selected = widget.selectedTowerId;
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    final api = context.read<AuthProvider>().api;
    try {
      final towers = (await api.get('/towers?societyId=${Uri.encodeQueryComponent(widget.societyId)}') as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      final overviews = <String, Map<String, dynamic>?>{};
      await Future.wait(towers.map((t) async {
        try { overviews[t['id'].toString()] = Map<String, dynamic>.from(await api.get('/towers/${t['id']}/overview') as Map); } catch (_) { overviews[t['id'].toString()] = null; }
      }));
      Set<String> pending = {};
      if (widget.perms.viewPendingApprovals) {
        try {
          pending = (await api.get('/residential/pending-approvals') as List).where((m) => m['societyId']?.toString() == widget.societyId).map((m) => m['flatId'].toString()).toSet();
        } catch (_) {}
      }
      if (!mounted) return;
      final keep = towers.any((t) => t['id'].toString() == _selected);
      setState(() {
        _towers = towers;
        _overviews..clear()..addAll(overviews);
        _pendingFlatIds = pending;
        _selected = keep ? _selected : (towers.isEmpty ? null : towers.first['id'].toString());
        _loading = false;
      });
      if (_selected != null) {
        widget.onSelectTower(_selected!);
        await _loadFlats();
      }
    } catch (e) {
      if (mounted) setState(() { _error = e.toString(); _loading = false; });
    }
  }

  Future<void> _loadFlats() async {
    final towerId = _selected;
    if (towerId == null) return;
    setState(() { _flatsLoading = true; _flatsError = null; });
    try {
      final flats = (await context.read<AuthProvider>().api.get('/flats?towerId=${Uri.encodeQueryComponent(towerId)}') as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      if (!mounted || towerId != _selected) return; // ignore stale responses
      setState(() { _flats = flats; _flatsLoading = false; });
    } catch (e) {
      if (mounted && towerId == _selected) setState(() { _flatsError = e.toString(); _flatsLoading = false; });
    }
  }

  void _select(String id) {
    if (id == _selected) return;
    setState(() { _selected = id; _flats = []; });
    widget.onSelectTower(id);
    _loadFlats();
  }

  Map<String, dynamic>? get _selectedTower => _towers.where((t) => t['id'].toString() == _selected).firstOrNull;

  @override
  Widget build(BuildContext context) {
    final totalFlats = _towers.fold<int>(0, (s, t) => s + ((t['flatsCount'] ?? 0) as num).toInt());
    final known = _overviews.values.whereType<Map<String, dynamic>>();
    final occupied = known.fold<int>(0, (s, o) => s + ((o['occupiedFlats'] ?? 0) as num).toInt());
    final vacant = known.fold<int>(0, (s, o) => s + ((o['vacantFlats'] ?? 0) as num).toInt());
    final missing = _overviews.values.where((o) => o == null).length;
    final pendingUnknown = _pendingFlatIds.length;
    final summary = [
      '${_towers.length} Tower${_towers.length == 1 ? '' : 's'}',
      '$totalFlats Flats',
      '$occupied Occupied',
      '$vacant Vacant',
      if (pendingUnknown > 0) '$pendingUnknown with pending approval',
      if (missing > 0) 'occupancy unavailable for $missing tower${missing == 1 ? '' : 's'}',
    ].join(' • ');

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(24, 22, 24, 28),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Wrap(alignment: WrapAlignment.spaceBetween, runSpacing: 12, children: [
          SizedBox(width: MediaQuery.sizeOf(context).width < 670 ? double.infinity : 380, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Towers & Flats Management', style: SwText.pageTitle),
            const SizedBox(height: 6),
            Text(_loading ? 'Loading property summary…' : summary, style: SwText.secondary),
          ])),
          if (widget.perms.manageProperty) Wrap(spacing: 10, children: [
            SwOutlineButton(label: 'Edit Tower', onPressed: _selectedTower == null ? null : () => widget.onEditTower(_selectedTower!)),
            SwPrimaryButton(label: 'Add Tower', icon: Icons.add, onPressed: widget.onAddTower),
          ]),
        ]),
        const SizedBox(height: 20),
        if (_loading)
          const SwLoading()
        else if (_error != null)
          SwMessage('Towers could not be loaded: $_error', error: true, onRetry: _load)
        else if (_towers.isEmpty)
          SwMessage(widget.perms.manageProperty ? 'No towers yet. Use Add Tower to create the first tower and generate its flats.' : 'No towers have been created for this Society.', icon: Icons.domain_disabled_outlined)
        else ...[
          _towerSelector(),
          const SizedBox(height: 20),
          _floorStack(),
        ],
      ]),
    );
  }

  Widget _towerSelector() => LayoutBuilder(builder: (context, c) {
        const gap = 16.0;
        final cols = (c.maxWidth / 202).floor().clamp(1, 4);
        final w = (c.maxWidth - gap * (cols - 1)) / cols;
        return Wrap(spacing: gap, runSpacing: gap, children: [
          for (final t in _towers) SizedBox(width: w, child: _towerCard(t)),
        ]);
      });

  Widget _towerCard(Map<String, dynamic> t) {
    final id = t['id'].toString();
    final selected = id == _selected;
    final ov = _overviews[id];
    final occ = ov == null ? null : (ov['occupiedFlats'] as num?)?.toInt();
    final vac = ov == null ? null : (ov['vacantFlats'] as num?)?.toInt();
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        key: ValueKey('tower-card-$id'),
        borderRadius: BorderRadius.circular(12),
        onTap: () => _select(id),
        child: Container(
          constraints: const BoxConstraints(minHeight: 92),
          padding: const EdgeInsets.fromLTRB(16, 14, 14, 12),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: selected ? SwColors.primary : SwColors.border, width: selected ? 1.8 : 1),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(t['name']?.toString() ?? 'Tower', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.cardTitle.copyWith(fontSize: 16))),
              if (selected) const SwBadge('Selected', tone: SwTone.selected),
            ]),
            const SizedBox(height: 5),
            Text('${t['floors'] ?? '—'} Floors • ${t['flatsCount'] ?? 0} Flats', style: SwText.secondary),
            const SizedBox(height: 4),
            Text(ov == null ? 'Occupancy unavailable' : '$occ Occupied • $vac Vacant', style: SwText.secondary.copyWith(color: selected ? SwColors.primary : SwColors.textSecondary, fontWeight: selected ? FontWeight.w600 : FontWeight.w400)),
          ]),
        ),
      ),
    );
  }

  Widget _floorStack() {
    final tower = _selectedTower;
    final byFloor = <int, List<Map<String, dynamic>>>{};
    for (final f in _flats) {
      byFloor.putIfAbsent(((f['floorNumber'] ?? 0) as num).toInt(), () => []).add(f);
    }
    final floors = byFloor.keys.toList()..sort((a, b) => b.compareTo(a));
    return SwPanel(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SwPanelHeader(
          title: '${tower?['name'] ?? 'Tower'} Floor Stack',
          subtitle: 'Click any flat card to view resident memberships and shared water infrastructure.',
          trailing: const Wrap(spacing: 8, children: [SwBadge('Occupied', tone: SwTone.success), SwBadge('Vacant'), SwBadge('Unknown', tone: SwTone.warning)]),
        ),
        const SizedBox(height: 14),
        const Divider(height: 1, color: SwColors.divider),
        const SizedBox(height: 16),
        if (_flatsLoading)
          const SwLoading()
        else if (_flatsError != null)
          SwMessage('Flats could not be loaded: $_flatsError', error: true, onRetry: _loadFlats)
        else if (_flats.isEmpty)
          const SwMessage('No flats are recorded for this tower.', icon: Icons.grid_off_outlined)
        else
          for (final floor in floors) ...[
            Text(floor == 0 ? 'GROUND FLOOR' : 'FLOOR $floor', style: SwText.label),
            const SizedBox(height: 10),
            LayoutBuilder(builder: (context, c) {
              const gap = 14.0;
              final cols = (c.maxWidth / 200).floor().clamp(1, 4);
              final w = (c.maxWidth - gap * (cols - 1)) / cols;
              final flats = byFloor[floor]!..sort((a, b) => a['flatNumber'].toString().compareTo(b['flatNumber'].toString()));
              return Wrap(spacing: gap, runSpacing: gap, children: [for (final f in flats) SizedBox(width: w, child: _flatCard(f, tower))]);
            }),
            const SizedBox(height: 20),
          ],
      ]),
    );
  }

  Widget _flatCard(Map<String, dynamic> f, Map<String, dynamic>? tower) {
    final state = FlatState.of(f, hasPending: _pendingFlatIds.contains(f['id'].toString()));
    final highlighted = f['id'].toString() == widget.highlightedFlatId;
    return Material(
      color: SwColors.subtle,
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        key: ValueKey('flat-card-${f['id']}'),
        borderRadius: BorderRadius.circular(10),
        onTap: () => widget.onOpenFlat({...f, 'towerName': tower?['name'], 'towerId': f['towerId'] ?? tower?['id']}),
        child: Container(
          constraints: const BoxConstraints(minHeight: 72),
          padding: const EdgeInsets.fromLTRB(14, 12, 12, 10),
          decoration: BoxDecoration(
            color: highlighted ? Colors.white : null,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: highlighted ? SwColors.primary : SwColors.divider, width: highlighted ? 1.6 : 1),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(f['flatNumber']?.toString() ?? '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.monoText.copyWith(fontWeight: FontWeight.w600))),
              SwBadge(state.label, tone: state.tone),
            ]),
            const SizedBox(height: 8),
            Text(state.detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: SwText.secondary),
          ]),
        ),
      ),
    );
  }
}
