import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/auth_provider.dart';
import '../widgets/directory_page_kit.dart';
import '../widgets/modbus_controller_dialog.dart';
import 'controller_tank_dashboard.dart';
import 'register_debug_screen.dart';

class DevicesScreen extends StatefulWidget {
  final String? societyId;
  final String? organisationId;
  final String? builderId;
  const DevicesScreen({super.key, this.societyId, this.organisationId, this.builderId});

  @override
  State<DevicesScreen> createState() => _DevicesScreenState();
}

class _DevicesScreenState extends State<DevicesScreen> {
  List<dynamic> _towers = [];
  List<dynamic> _items = [];
  bool _loading = true;
  String? _selectedTowerId;
  String _search = '';
  String _typeFilter = 'all';
  String? _installFilter; // installed | registered
  bool _failed = false;
  Map<String, dynamic>? _activeController;
  Map<String, dynamic>? _debugController;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    try {
      final api = context.read<AuthProvider>().api;
      final scope = <String>[
        if (widget.societyId != null) 'societyId=${Uri.encodeQueryComponent(widget.societyId!)}',
        if (widget.organisationId != null) 'organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}',
        if (widget.builderId != null) 'builderId=${Uri.encodeQueryComponent(widget.builderId!)}',
      ];
      final scopeQuery = scope.isEmpty ? '' : '?${scope.join('&')}';
      final towers = await api.get('/towers$scopeQuery');
      final params = <String>[
        if (widget.societyId != null) 'societyId=${widget.societyId}',
        if (widget.organisationId != null) 'organisationId=${Uri.encodeQueryComponent(widget.organisationId!)}',
        if (widget.builderId != null) 'builderId=${Uri.encodeQueryComponent(widget.builderId!)}',
        if (_selectedTowerId != null) 'towerId=$_selectedTowerId',
      ];
      final q = params.isEmpty ? '' : '?${params.join('&')}';
      final devs = await api.get('/devices$q');
      if (!mounted) return;
      setState(() {
        _towers = List<dynamic>.from(towers);
        _items = List<dynamic>.from(devs);
        _failed = false;
      });
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _openDetails(String deviceId) async {
    Map<String, dynamic> d;
    try {
      d = Map<String, dynamic>.from(await context.read<AuthProvider>().api.get('/devices/$deviceId') as Map);
    } catch (e) {
      if (mounted) dpSnack(context, 'Could not load equipment details: $e', error: true);
      return;
    }
    if (!mounted) return;
    String? text(Object? v) => v == null || v.toString().trim().isEmpty ? null : v.toString();
    final installed = d['configStatus']?.toString().toLowerCase() == 'commissioned';
    await dpShowDetails(context, title: d['name']?.toString() ?? 'Equipment', subtitle: '${_typeLabel(d)} · ${d['slaveAddress'] ?? '—'}', rows: [
      ('Society', text(d['societyName'])),
      ('Tower', text(d['towerName'])),
      ('Location', text(d['locationLabel']) ?? (d['flatId'] != null ? 'Flat-level equipment' : 'Shared infrastructure')),
      // Each lifecycle stage is reported separately; none is inferred from another.
      ('Registration', 'Registered'),
      ('Allocation', d['flatId'] != null || text(d['locationLabel']) != null ? 'Allocated' : 'Not allocated'),
      ('Installation', installed ? 'Commissioned' : 'Not confirmed'),
      ('Configuration', text(d['configStatus']) ?? 'Not recorded'),
      ('Connection', text(d['connectionStatus']) ?? 'Not connected'),
      ('MAC address', text(d['macAddress'] ?? d['masterAddress']) ?? 'Not configured'),
      ('Slave ID', text(d['slaveAddress'])),
      ('Register', '${d['dataAddress'] ?? '—'} · ${d['registerCount'] ?? '—'} regs'),
      ('Fetching interval', d['fetchingInterval'] == null ? null : '${d['fetchingInterval']} ${d['fetchingIntervalUnit'] ?? ''}'),
      ('Live telemetry', 'Awaiting data (no monitoring feed connected)'),
    ], actions: [
      TextButton.icon(onPressed: () { Navigator.pop(context); setState(() => _activeController = d); }, icon: const Icon(Icons.water_drop_outlined, size: 16), label: const Text('Tank View')),
      TextButton.icon(onPressed: () { Navigator.pop(context); setState(() => _debugController = d); }, icon: const Icon(Icons.bug_report_outlined, size: 16), label: const Text('Registers')),
      TextButton.icon(onPressed: () { Navigator.pop(context); _reportIssue(d); }, icon: const Icon(Icons.report_problem_outlined, size: 16), label: const Text('Report Equipment Issue')),
    ]);
  }

  static String _kind(Map<String, dynamic> d) {
    final t = '${d['deviceType'] ?? ''} ${d['name'] ?? ''}'.toLowerCase();
    if (t.contains('pump')) return 'pump';
    if (t.contains('controller')) return 'controller';
    if (t.contains('tank')) return 'tank';
    return 'other';
  }

  static String _typeLabel(Map<String, dynamic> d) {
    final raw = d['deviceType']?.toString().trim();
    if (raw != null && raw.isNotEmpty) return dpTitleCase(raw);
    return switch (_kind(d)) { 'pump' => 'Pump', 'controller' => 'Controller', 'tank' => 'Tank', _ => 'Equipment' };
  }

  String _towerName(Object? id) {
    for (final t in _towers) {
      if (t['id']?.toString() == id?.toString()) return t['name']?.toString() ?? 'Tower';
    }
    return '';
  }

  Future<void> _reportIssue(Map<String, dynamic> device) async {
    final description = TextEditingController();
    String priority = 'Normal';
    await showDialog<void>(context: context, builder: (ctx) => StatefulBuilder(builder: (ctx, setDialogState) => AlertDialog(
      title: Text('Report issue: ${device['name'] ?? 'Equipment'}'),
      content: Column(mainAxisSize: MainAxisSize.min, children: [
        TextFormField(controller: description, maxLines: 3, decoration: const InputDecoration(labelText: 'Description *', border: OutlineInputBorder())),
        const SizedBox(height: 12),
        DropdownButtonFormField<String>(initialValue: priority, decoration: const InputDecoration(labelText: 'Priority'), items: const [DropdownMenuItem(value: 'Low', child: Text('Low')), DropdownMenuItem(value: 'Normal', child: Text('Normal')), DropdownMenuItem(value: 'High', child: Text('High')), DropdownMenuItem(value: 'Critical', child: Text('Critical'))], onChanged: (v) => setDialogState(() => priority = v ?? 'Normal')),
      ]),
      actions: [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')), FilledButton(onPressed: () async {
        if (description.text.trim().isEmpty) return;
        try { await context.read<AuthProvider>().api.post('/complaints', {'societyId': device['societyId'], 'towerId': device['towerId'], 'category': 'Equipment', 'description': '${device['name']}: ${description.text.trim()}', 'priority': priority}); if (ctx.mounted && mounted) { Navigator.pop(ctx); ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Equipment issue reported'))); } }
        catch (e) { if (ctx.mounted) ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString()))); }
      }, child: const Text('Report'))],
    )));
    description.dispose();
  }

  Future<void> _openForm(
      [Map<String, dynamic>? existing, String? presetTowerId]) async {
    final String? towerId = existing?['towerId']?.toString() ??
        presetTowerId ??
        _selectedTowerId ??
        (_towers.isNotEmpty ? _towers.first['id']?.toString() : null);
    if (towerId == null) return;
    final ok = await showModbusControllerDialog(
      context,
      towerId: towerId,
      existing: existing,
    );
    if (ok && mounted) {
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_debugController != null) {
      return RegisterDebugScreen(
        deviceId: _debugController!['id'],
        deviceName: (_debugController!['name'] ?? 'Controller').toString(),
        onBack: () {
          setState(() => _debugController = null);
          _load();
        },
      );
    }

    if (_activeController != null) {
      return ControllerTankDashboard(
        deviceId: _activeController!['id'],
        societyName: _activeController!['societyName']?.toString(),
        towerName: _towerName(_activeController!['towerId']),
        onBack: () {
          setState(() => _activeController = null);
          _load();
        },
        onEditDevice: (dev) => _openForm(dev),
      );
    }

    final isSuperAdmin = context.watch<AuthProvider>().isSuperAdmin;
    final all = _items.map((raw) => Map<String, dynamic>.from(raw as Map)).toList();
    int kindCount(String k) => all.where((d) => _kind(d) == k).length;
    final notConnected = all.where((d) => (d['connectionStatus']?.toString().toLowerCase() ?? 'not connected') != 'connected').length;
    final q = _search.trim().toLowerCase();
    final visible = all.where((d) {
      if (q.isNotEmpty && !'${d['name']} ${d['slaveAddress']} ${d['deviceType']} ${d['macAddress'] ?? ''}'.toLowerCase().contains(q)) return false;
      if (_typeFilter != 'all' && _kind(d) != _typeFilter) return false;
      if (_installFilter == 'installed' && d['assigned'] != true) return false;
      if (_installFilter == 'registered' && d['assigned'] == true) return false;
      return true;
    }).toList();
    final total = all.length;
    return DpPage(
      eyebrow: 'Water & Equipment',
      title: 'Registered Equipment',
      subtitle: 'Pumps, tanks and controllers registered to your network',
      actions: [
        DpRefreshButton(onPressed: _loading ? null : _load),
        // Registration and configuration remain SAARK (Super Admin) authority.
        if (isSuperAdmin) DpPrimaryButton(label: 'Add Device', icon: Icons.add, onPressed: _towers.isEmpty ? null : () => _openForm()),
      ],
      children: [
        DpSummaryRow(cards: [
          DpSummaryCard(label: 'Registered', value: _failed ? null : total, color: DpColors.teal, progress: total == 0 ? 0 : 1),
          DpSummaryCard(label: 'Pumps', value: _failed ? null : kindCount('pump'), color: DpColors.indigo, progress: total == 0 ? 0 : kindCount('pump') / total),
          DpSummaryCard(label: 'Controllers', value: _failed ? null : kindCount('controller'), color: DpColors.sky, progress: total == 0 ? 0 : kindCount('controller') / total),
          DpSummaryCard(label: 'Not connected', value: _failed ? null : notConnected, color: DpColors.amber, progress: total == 0 ? 0 : notConnected / total),
        ]),
        const SizedBox(height: 18),
        DpFilterBar(
          search: DpSearchField(hint: 'Search equipment or slave ID', onChanged: (v) => setState(() => _search = v)),
          filters: [
            DpDropdown<String>(
              label: 'Installation',
              value: _installFilter,
              maxValueWidth: 130,
              options: const [DpOption(null, 'All installations'), DpOption('installed', 'Allocated'), DpOption('registered', 'Not allocated')],
              onChanged: (v) => setState(() => _installFilter = v),
            ),
            DpDropdown<String>(
              label: 'Tower',
              value: _selectedTowerId,
              maxValueWidth: 130,
              options: [
                const DpOption(null, 'All Towers'),
                ..._towers.map((t) => DpOption(t['id']?.toString(), widget.societyId == null && t['societyName'] != null ? '${t['name']} · ${t['societyName']}' : '${t['name']}')),
              ],
              onChanged: (v) {
                _selectedTowerId = v;
                _load();
              },
            ),
            DpFilterTabs(
              tabs: [
                DpTab('all', 'All', total),
                DpTab('pump', 'Pumps', kindCount('pump')),
                DpTab('controller', 'Controllers', kindCount('controller')),
                DpTab('tank', 'Tanks', kindCount('tank')),
                if (kindCount('other') > 0) DpTab('other', 'Other', kindCount('other')),
              ],
              selected: _typeFilter,
              onChanged: (v) => setState(() => _typeFilter = v),
            ),
          ],
        ),
        const SizedBox(height: 18),
        if (_loading)
          const DpLoading()
        else if (_failed)
          DpError(message: 'Could not load registered equipment.', onRetry: _load)
        else
          DpTableCard(
            title: 'Registered Equipment',
            shown: visible.length,
            total: total,
            minWidth: 860,
            empty: DpEmpty(message: total == 0 ? 'No equipment is registered in this scope yet.' : 'No equipment matches the current filters.', icon: Icons.sensors_off_outlined),
            onRowTap: [for (final d in visible) () => _openDetails(d['id'].toString())],
            columns: [
              const DpColumn('Equipment', flex: 4),
              const DpColumn('Slave ID', flex: 3),
              const DpColumn('MAC', flex: 2),
              const DpColumn('Register', flex: 3),
              const DpColumn('Connection', flex: 3),
              DpColumn('Alerts', width: isSuperAdmin ? 124 : 90, align: TextAlign.right),
            ],
            rows: [
              for (final d in visible)
                [
                  DpEntityCell(
                    icon: Icons.sensors,
                    tileBg: DpColors.amberSoft,
                    tileFg: const Color(0xFFD97706),
                    title: d['name']?.toString() ?? '—',
                    subtitle: [_typeLabel(d), if (_towerName(d['towerId']).isNotEmpty) _towerName(d['towerId'])].join(' · '),
                  ),
                  DpMono(d['slaveAddress']?.toString().isNotEmpty == true ? d['slaveAddress'].toString() : '—'),
                  DpMono((d['macAddress'] ?? d['masterAddress'])?.toString().trim().isNotEmpty == true ? (d['macAddress'] ?? d['masterAddress']).toString() : '—'),
                  DpMono('${d['dataAddress'] ?? '—'} · ${d['registerCount'] ?? '—'} regs'),
                  (d['connectionStatus']?.toString().toLowerCase() == 'connected')
                      ? const DpStatusPill('Connected', tone: DpTone.success)
                      : const DpStatusPill('Not connected', tone: DpTone.warning),
                  Row(mainAxisSize: MainAxisSize.min, children: [
                    // No alert feed exists yet: this is the report-an-issue action, not a fabricated alert.
                    DpIconAction(icon: Icons.warning_amber_rounded, tooltip: 'Report equipment issue', onPressed: () => _reportIssue(d)),
                    DpIconAction(icon: Icons.visibility_outlined, tooltip: 'Equipment details', onPressed: () => _openDetails(d['id'].toString())),
                    if (isSuperAdmin) DpIconAction(icon: Icons.edit_outlined, tooltip: 'Edit configuration', onPressed: () => _openForm(d)),
                  ]),
                ],
            ],
          ),
      ],
    );
  }
}
