import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/features/users/presentation/widgets/contextual_users_sheet.dart';
import 'tower_details_screen.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/widgets/modbus_controller_dialog.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class HierarchyExplorerScreen extends StatefulWidget {
  final VoidCallback? onOpenSettings;
  final String? organisationId;
  final String? builderId;
  const HierarchyExplorerScreen({super.key, this.onOpenSettings, this.organisationId, this.builderId});

  @override
  State<HierarchyExplorerScreen> createState() =>
      _HierarchyExplorerScreenState();
}

class _HierarchyExplorerScreenState extends State<HierarchyExplorerScreen> {
  final ScrollController _hScroll = ScrollController();
  bool _loading = true;
  final String _search = '';

  List<dynamic> _distributors = [];
  List<dynamic> _organisations = [];
  List<dynamic> _builders = [];
  List<dynamic> _societies = [];
  List<dynamic> _towers = [];
  List<dynamic> _devices = [];

  Map<String, dynamic>? _selDist;
  Map<String, dynamic>? _selOrg;
  Map<String, dynamic>? _selBuilder;
  Map<String, dynamic>? _selSoc;
  Map<String, dynamic>? _selTower;
  Map<String, dynamic>? _selDevice;

  // For mobile single-column drill-down
  int _mobileLevel = 0; // 0=Dist, 1=Org, 2=Builder, 3=Soc, 4=Tower, 5=Device

  @override
  void initState() {
    super.initState();
    _loadDistributors();
  }

  @override
  void dispose() {
    _hScroll.dispose();
    super.dispose();
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_hScroll.hasClients) {
        _hScroll.animateTo(
          _hScroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _loadDistributors() async {
    setState(() => _loading = true);
    try {
      final data = await context.read<AuthProvider>().api.get('/distributors');
      if (!mounted) return;
      setState(() => _distributors = List<dynamic>.from(data));
      if (widget.organisationId != null || widget.builderId != null) {
        final api = context.read<AuthProvider>().api;
        final target = widget.organisationId != null
            ? await api.get('/organisations/${widget.organisationId}')
            : await api.get('/builders/${widget.builderId}');
        final distributorId = target['distributorId']?.toString();
        final dist = _distributors.cast<Map<String, dynamic>?>().firstWhere(
              (d) => d?['id']?.toString() == distributorId,
              orElse: () => null,
            );
        if (dist != null) await _selectDistributor(dist);
        if (widget.organisationId != null) {
          await _selectOrganisation(Map<String, dynamic>.from(target));
        } else if (target['organisationId'] != null) {
          final org = await api.get('/organisations/${target['organisationId']}');
          await _selectOrganisation(Map<String, dynamic>.from(org));
          await _selectBuilder(Map<String, dynamic>.from(target));
        } else {
          await _selectBuilder(Map<String, dynamic>.from(target));
        }
      }
      if (_distributors.isNotEmpty && _selDist == null) {
        await _selectDistributor(
            Map<String, dynamic>.from(_distributors.first));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _selectDistributor(Map<String, dynamic> d) async {
    setState(() {
      _selDist = d;
      _selOrg = null;
      _selSoc = null;
      _selBuilder = null;
      _selTower = null;
      _selDevice = null;
      _organisations = [];
      _builders = [];
      _societies = [];
      _towers = [];
      _devices = [];
      _mobileLevel = 1;
    });
    final data = await context
        .read<AuthProvider>()
        .api
        .get('/organisations?distributorId=${d['id']}');
    if (!mounted) return;
    final builders = await context
        .read<AuthProvider>()
        .api
        .get('/builders?distributorId=${d['id']}');
    if (!mounted) return;
    setState(() {
      _organisations = List<dynamic>.from(data);
      _builders = List<dynamic>.from(builders);
    });
  }

  Future<void> _selectOrganisation(Map<String, dynamic> o) async {
    setState(() {
      _selOrg = o;
      _selSoc = null;
      _selBuilder = null;
      _selTower = null;
      _selDevice = null;
      _societies = [];
      _towers = [];
      _devices = [];
      _mobileLevel = 2;
    });
    final builders = await context
        .read<AuthProvider>()
        .api
        .get('/builders?organisationId=${o['id']}');
    if (!mounted) return;
    final data = await context
        .read<AuthProvider>()
        .api
        .get('/societies?organisationId=${o['id']}');
    if (!mounted) return;
    setState(() {
      _builders = List<dynamic>.from(builders);
      _societies = List<dynamic>.from(data);
    });
  }

  Future<void> _selectBuilder(Map<String, dynamic> b) async {
    setState(() {
      _selBuilder = b;
      _selSoc = null;
      _selTower = null;
      _selDevice = null;
      _towers = [];
      _devices = [];
      _mobileLevel = 3;
    });
    final data = await context.read<AuthProvider>().api.get(
        '/societies?builderId=${Uri.encodeQueryComponent('${b['id']}')}');
    if (!mounted) return;
    setState(() => _societies = List<dynamic>.from(data));
  }

  Future<void> _selectSociety(Map<String, dynamic> s) async {
    setState(() {
      _selSoc = s;
      _selTower = null;
      _selDevice = null;
      _towers = [];
      _devices = [];
      _mobileLevel = 4;
    });
    final data = await context
        .read<AuthProvider>()
        .api
        .get('/towers?societyId=${s['id']}');
    if (!mounted) return;
    setState(() => _towers = List<dynamic>.from(data));
  }

  Future<void> _selectTower(Map<String, dynamic> t) async {
    setState(() {
      _selTower = t;
      _selDevice = null;
      _devices = [];
      _mobileLevel = 5;
    });
    final data = await context
        .read<AuthProvider>()
        .api
        .get('/devices?towerId=${t['id']}');
    if (!mounted) return;
    setState(() => _devices = List<dynamic>.from(data));
    _scrollToEnd();
  }

  void _openTowerWorkspace(Map<String, dynamic> tower) {
    Navigator.of(context)
        .push(
          MaterialPageRoute(
            builder: (_) => TowerDetailsScreen(
              tower: tower,
              society: _selSoc,
              organisation: _selOrg,
              distributor: _selDist,
            ),
          ),
        )
        .then((_) {
      if (_selSoc != null) _selectSociety(_selSoc!);
    });
  }

  void _openUsersDrawer(String title, String scopeType) {
    showGeneralDialog(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Users',
      pageBuilder: (ctx, _, __) => Align(
        alignment: Alignment.centerRight,
        child: Material(
          elevation: 8,
          child: ContextualUsersSheet(
            entityTitle: title,
            scopeType: scopeType,
            distributorId: _selDist?['id'],
            organisationId: scopeType == 'distributor' ? null : _selOrg?['id'],
            societyId: (scopeType == 'society' || scopeType == 'tower')
                ? (_selSoc?['id'])
                : null,
            towerId: scopeType == 'tower' ? (_selTower?['id']) : null,
          ),
        ),
      ),
    );
  }

  void _openDeviceDetailsPanel(Map<String, dynamic> d) {
    showGeneralDialog(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Device Details',
      pageBuilder: (ctx, _, __) => Align(
        alignment: Alignment.centerRight,
        child: Material(
          elevation: 8,
          child: Container(
            width: 440,
            padding: const EdgeInsets.all(24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(d['name'] ?? 'Device Details',
                          style: Theme.of(context)
                              .textTheme
                              .titleLarge
                              ?.copyWith(fontWeight: FontWeight.bold)),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close),
                      onPressed: () => Navigator.pop(ctx),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  children: [
                    StatusBadge(
                      label: d['configStatus'] ?? 'Configured',
                      color: const Color(0xFF10B981),
                    ),
                    StatusBadge.connection(
                        d['connectionStatus'] ?? 'Not Connected'),
                  ],
                ),
                const Divider(height: 24),
                Expanded(
                  child: ListView(
                    children: [
                      _kv('Device ID', d['id']),
                      _kv('Location',
                          '${_selDist?['name'] ?? ''} > ${_selOrg?['name'] ?? ''} > ${_selSoc?['name'] ?? ''} > ${_selTower?['name'] ?? ''}'),
                      _kv('Device Type', d['deviceType'] ?? '-'),
                      _kv('MAC ID', d['macAddress'] ?? d['masterAddress']),
                      _kv('Slave Address', d['slaveAddress']),
                      _kv('Data Address', d['dataAddress']),
                      _kv('Register Count', '${d['registerCount']}'),
                      _kv('Fetching Interval',
                          '${d['fetchingInterval']} ${d['fetchingIntervalUnit']}'),
                      _kv('Created By', d['createdBy'] ?? '-'),
                      const SizedBox(height: 16),
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: Colors.orange.withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                              color: Colors.orange.withValues(alpha: 0.3)),
                        ),
                        child: const Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Live Telemetry (Future Hardware)',
                                style: TextStyle(fontWeight: FontWeight.bold)),
                            SizedBox(height: 4),
                            Text(
                              'Awaiting Hardware Connection (Not Connected). Live readings will appear here once MQTT/LoRaWAN/Modbus is enabled.',
                              style: TextStyle(fontSize: 12),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _kv(String k, dynamic v) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 130,
            child: Text(k,
                style: TextStyle(
                    fontWeight: FontWeight.w600, color: Colors.grey.shade600)),
          ),
          Expanded(child: Text('${v ?? '-'}')),
        ],
      ),
    );
  }

  Future<void> _confirmDeleteDevice(Map<String, dynamic> d) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Controller / Device'),
        content: Text(
          'Are you sure you want to delete "${d['name']}"? This will remove the controller and its sensor tank configuration.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    try {
      await context.read<AuthProvider>().api.delete('/devices/${d['id']}');
      if (!mounted) return;
      if (_selDevice?['id'] == d['id']) {
        setState(() => _selDevice = null);
      }
      if (_selTower != null) {
        await _selectTower(_selTower!);
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Deleted "${d['name']}"')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _openAddDeviceDialog() async {
    if (_selTower == null) return;
    final ok = await showModbusControllerDialog(
      context,
      towerId: _selTower!['id'],
      locationBreadcrumb:
          '${_selDist?['name']} > ${_selOrg?['name']} > ${_selSoc?['name']} > ${_selTower?['name']}',
    );
    if (ok && mounted) {
      await _selectTower(_selTower!);
    }
  }

  Widget _buildBreadcrumbBar() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        border: Border(
            bottom: BorderSide(color: Colors.grey.withValues(alpha: 0.2))),
      ),
      child: Row(
        children: [
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _crumb('All', () {
                    setState(() {
                      _selOrg = null;
                      _selSoc = null;
                      _selTower = null;
                      _mobileLevel = 0;
                    });
                  }, isLast: _selDist == null),
                  if (_selDist != null) ...[
                    const Icon(Icons.chevron_right, size: 16),
                    _crumb(
                        _selDist!['name'], () => _selectDistributor(_selDist!),
                        isLast: _selOrg == null),
                  ],
                  if (_selOrg != null) ...[
                    const Icon(Icons.chevron_right, size: 16),
                    _crumb(
                        _selOrg!['name'], () => _selectOrganisation(_selOrg!),
                        isLast: _selSoc == null),
                  ],
                  if (_selSoc != null) ...[
                    const Icon(Icons.chevron_right, size: 16),
                    _crumb(_selSoc!['name'], () => _selectSociety(_selSoc!),
                        isLast: _selTower == null),
                  ],
                  if (_selTower != null) ...[
                    const Icon(Icons.chevron_right, size: 16),
                    _crumb(_selTower!['name'], () {}, isLast: true),
                  ],
                ],
              ),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.refresh, size: 20),
            onPressed: _loadDistributors,
            tooltip: 'Refresh',
          ),
        ],
      ),
    );
  }

  Widget _crumb(String label, VoidCallback onTap, {bool isLast = false}) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(6),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
        child: Text(
          label,
          style: TextStyle(
            fontWeight: isLast ? FontWeight.bold : FontWeight.w500,
            fontSize: 13,
          ),
        ),
      ),
    );
  }

  Widget _buildColumn({
    required String title,
    required IconData icon,
    required Color accent,
    required List<dynamic> items,
    required String? selectedId,
    required String emptyText,
    required void Function(Map<String, dynamic>) onSelect,
    VoidCallback? onUsers,
    VoidCallback? onAddUser,
    VoidCallback? onAddEntity,
    String? addEntityLabel,
    void Function(Map<String, dynamic>)? onEditItem,
    void Function(Map<String, dynamic>)? onDeleteItem,
    required double width,
  }) {
    final filtered = _search.isEmpty
        ? items
        : items
            .where((e) =>
                (e['name']?.toString().toLowerCase() ?? '').contains(_search))
            .toList();

    return Container(
      width: width,
      decoration: BoxDecoration(
        border: Border(
            right: BorderSide(color: Colors.grey.withValues(alpha: 0.2))),
      ),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              border: Border(
                  bottom:
                      BorderSide(color: Colors.grey.withValues(alpha: 0.2))),
            ),
            child: Row(
              children: [
                Icon(icon, size: 18, color: accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '$title (${filtered.length})',
                    style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        letterSpacing: 0.5),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (onUsers != null)
                  OutlinedButton.icon(
                    onPressed: onUsers,
                    icon: const Icon(Icons.group_outlined, size: 14),
                    label: const Text('Users', style: TextStyle(fontSize: 11)),
                    style: OutlinedButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 4),
                      minimumSize: Size.zero,
                    ),
                  ),
                if (onAddUser != null)
                  IconButton(
                    icon: const Icon(Icons.person_add_outlined, size: 18),
                    onPressed: onAddUser,
                    tooltip: 'Add User',
                    padding: const EdgeInsets.all(4),
                    constraints: const BoxConstraints(),
                  ),
                if (onAddEntity != null)
                  addEntityLabel != null
                      ? FilledButton.icon(
                          onPressed: onAddEntity,
                          icon: const Icon(Icons.add, size: 14),
                          label: Text(addEntityLabel,
                              style: const TextStyle(fontSize: 11)),
                          style: FilledButton.styleFrom(
                            backgroundColor: accent,
                            padding: const EdgeInsets.symmetric(
                                horizontal: 10, vertical: 6),
                            minimumSize: Size.zero,
                          ),
                        )
                      : IconButton(
                          icon: const Icon(Icons.add, size: 20),
                          onPressed: onAddEntity,
                          tooltip: 'Add',
                          padding: const EdgeInsets.all(4),
                          constraints: const BoxConstraints(),
                        ),
              ],
            ),
          ),
          Expanded(
            child: filtered.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(icon,
                              size: 36, color: accent.withValues(alpha: 0.4)),
                          const SizedBox(height: 8),
                          Text(emptyText,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                  fontSize: 12, color: Colors.grey.shade600)),
                        ],
                      ),
                    ),
                  )
                : ListView.builder(
                    itemCount: filtered.length,
                    itemBuilder: (ctx, i) {
                      final item = Map<String, dynamic>.from(filtered[i]);
                      final isSelected = item['id'] == selectedId;
                      if (title == 'TOWERS') {
                        return Container(
                          margin: const EdgeInsets.symmetric(
                              horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(10),
                            color: isSelected
                                ? accent.withValues(alpha: 0.12)
                                : (Theme.of(ctx).brightness == Brightness.dark
                                    ? const Color(0xFF1E293B)
                                    : Colors.grey.shade50),
                            border: Border.all(
                              color: isSelected
                                  ? accent
                                  : (Theme.of(ctx).brightness == Brightness.dark
                                      ? Colors.white12
                                      : Colors.grey.shade200),
                              width: isSelected ? 1.5 : 1,
                            ),
                          ),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(10),
                            onTap: () => onSelect(item),
                            child: Padding(
                              padding: const EdgeInsets.all(10),
                              child: Row(
                                children: [
                                  Container(
                                    width: 40,
                                    height: 40,
                                    decoration: BoxDecoration(
                                      color: accent.withValues(alpha: 0.15),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Icon(Icons.apartment_rounded,
                                        color: accent, size: 22),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          item['name'] ?? '',
                                          style: TextStyle(
                                            fontWeight: FontWeight.w600,
                                            fontSize: 13,
                                            color: isSelected ? accent : null,
                                          ),
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                        const SizedBox(height: 3),
                                        Text(
                                          '${item['floors'] ?? 0}F • ${item['flats'] ?? 0} Flats • ${item['residentsCount'] ?? 0} Res • ${item['devicesCount'] ?? 0} Dev',
                                          style: TextStyle(
                                              fontSize: 11,
                                              color: Colors.grey.shade600),
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ],
                                    ),
                                  ),
                                  if (onEditItem != null)
                                    IconButton(
                                      icon: const Icon(Icons.edit_outlined,
                                          size: 16, color: Colors.blueGrey),
                                      tooltip: 'Edit Name',
                                      padding: EdgeInsets.zero,
                                      constraints: const BoxConstraints(),
                                      onPressed: () => onEditItem(item),
                                    ),
                                  const SizedBox(width: 4),
                                  IconButton(
                                    icon: Icon(Icons.open_in_new,
                                        size: 16, color: accent),
                                    tooltip: 'Open Tower Workspace',
                                    onPressed: () => _openTowerWorkspace(item),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        );
                      }
                      final subtitle = item['city'] ??
                          item['contact'] ??
                          (item['floors'] != null
                              ? '${item['floors']}F • ${item['flats'] ?? 0} flats'
                              : (item['macAddress'] ?? item['masterAddress']) != null
                                  ? '${item['macAddress'] ?? item['masterAddress']} • ${item['slaveAddress']}'
                                  : '');
                      return InkWell(
                        onTap: () => onSelect(item),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: isSelected
                                ? accent.withValues(alpha: 0.14)
                                : Colors.transparent,
                            border: Border(
                              left: BorderSide(
                                color: isSelected ? accent : Colors.transparent,
                                width: 3,
                              ),
                              bottom: BorderSide(
                                  color: Colors.grey.withValues(alpha: 0.1)),
                            ),
                          ),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(7),
                                decoration: BoxDecoration(
                                  color: accent.withValues(alpha: 0.15),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Icon(icon, size: 16, color: accent),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item['name'] ?? '',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w600,
                                        fontSize: 13,
                                        color: isSelected ? accent : null,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    if (subtitle.toString().isNotEmpty)
                                      Text(
                                        subtitle.toString(),
                                        style: TextStyle(
                                            fontSize: 11,
                                            color: Colors.grey.shade600),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                  ],
                                ),
                              ),
                              Container(
                                width: 7,
                                height: 7,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: item['connectionStatus'] ==
                                          'Not Connected'
                                      ? Colors.redAccent
                                      : (item['isEnabled'] == true
                                          ? Colors.green
                                          : Colors.grey),
                                ),
                              ),
                              const SizedBox(width: 6),
                              if (onEditItem != null) ...[
                                IconButton(
                                  tooltip: 'Edit Name',
                                  icon: const Icon(Icons.edit_outlined,
                                      size: 16, color: Colors.blueGrey),
                                  padding: EdgeInsets.zero,
                                  constraints: const BoxConstraints(),
                                  onPressed: () => onEditItem(item),
                                ),
                                const SizedBox(width: 4),
                              ],
                              if (onDeleteItem != null)
                                IconButton(
                                  tooltip: 'Delete',
                                  icon: const Icon(Icons.delete_outline,
                                      size: 18, color: Colors.redAccent),
                                  padding: EdgeInsets.zero,
                                  constraints: const BoxConstraints(),
                                  onPressed: () => onDeleteItem(item),
                                ),
                              const Icon(Icons.chevron_right,
                                  size: 16, color: Colors.grey),
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Future<void> _editEntityName(
    String entityLabel,
    String endpoint,
    Map<String, dynamic> item,
    void Function(String newName) onLocalUpdate,
  ) async {
    final nameCtrl = TextEditingController(text: item['name']?.toString() ?? '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: Text('Edit $entityLabel Name'),
        content: TextField(
          controller: nameCtrl,
          autofocus: true,
          decoration: InputDecoration(
            labelText: '$entityLabel Name *',
            border: const OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(dCtx, false),
              child: const Text('Cancel')),
          FilledButton(
            onPressed: () => Navigator.pop(dCtx, true),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    if (!mounted) return;
    final newName = nameCtrl.text.trim();
    if (newName.isEmpty) return;
    try {
      await context
          .read<AuthProvider>()
          .api
          .patch('$endpoint/${item['id']}', {'name': newName});
      if (!mounted) return;
      setState(() => onLocalUpdate(newName));
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$entityLabel renamed to "$newName"')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    final width = MediaQuery.of(context).size.width;
    final isMobile = width < 700;
    final colWidth = isMobile
        ? width
        : (width >= 1200
            ? (width - 220) / 4
            : (width >= 900 ? (width - 220) / 3 : width / 2));

    final columns = <Widget>[
      _buildColumn(
        title: 'DISTRIBUTORS',
        icon: Icons.business,
        accent: const Color(0xFF3B82F6),
        items: _distributors,
        selectedId: _selDist?['id'],
        emptyText: 'No distributors registered.',
        onSelect: _selectDistributor,
        onEditItem: (item) => _editEntityName(
          'Distributor',
          '/distributors',
          item,
          (newName) {
            for (final d in _distributors) {
              if (d['id'] == item['id']) d['name'] = newName;
            }
            if (_selDist?['id'] == item['id']) _selDist!['name'] = newName;
          },
        ),
        width: colWidth.clamp(250.0, 420.0),
      ),
      _buildColumn(
        title: 'ORGANISATIONS',
        icon: Icons.corporate_fare,
        accent: const Color(0xFF0D9488),
        items: _organisations,
        selectedId: _selOrg?['id'],
        emptyText: _selDist == null
            ? 'Select a distributor.'
            : 'No organisations registered yet.',
        onSelect: _selectOrganisation,
        onEditItem: (item) => _editEntityName(
          'Organisation',
          '/organisations',
          item,
          (newName) {
            for (final o in _organisations) {
              if (o['id'] == item['id']) o['name'] = newName;
            }
            if (_selOrg?['id'] == item['id']) _selOrg!['name'] = newName;
          },
        ),
        width: colWidth.clamp(250.0, 420.0),
      ),
      _buildColumn(
        title: 'BUILDERS',
        icon: Icons.engineering_outlined,
        accent: const Color(0xFF7C3AED),
        items: _builders,
        selectedId: _selBuilder?['id'],
        emptyText: _selOrg == null ? 'Select an organisation.' : 'No builders registered yet.',
        onSelect: _selectBuilder,
        width: colWidth.clamp(250.0, 420.0),
      ),
      _buildColumn(
        title: 'SOCIETIES',
        icon: Icons.location_city,
        accent: const Color(0xFFD97706),
        items: _societies,
        selectedId: _selSoc?['id'],
        emptyText: _selOrg == null
            ? 'Select an organisation.'
            : 'No societies registered yet.',
        onSelect: _selectSociety,
        onEditItem: (item) => _editEntityName(
          'Society',
          '/societies',
          item,
          (newName) {
            for (final s in _societies) {
              if (s['id'] == item['id']) s['name'] = newName;
            }
            if (_selSoc?['id'] == item['id']) _selSoc!['name'] = newName;
          },
        ),
        onUsers: _selSoc == null
            ? null
            : () => _openUsersDrawer(_selSoc!['name'], 'society'),
        onAddUser: _selSoc == null
            ? null
            : () => showAddUserWithScopeDialog(
                  context,
                  scopeLabel:
                      '${_selDist?['name']} > ${_selOrg?['name']} > ${_selSoc!['name']}',
                  distributorId: _selDist?['id'],
                  organisationId: _selOrg?['id'],
                  societyId: _selSoc!['id'],
                ),
        width: colWidth.clamp(250.0, 420.0),
      ),
      _buildColumn(
        title: 'TOWERS',
        icon: Icons.apartment,
        accent: const Color(0xFF7C3AED),
        items: _towers,
        selectedId: _selTower?['id'],
        emptyText:
            _selSoc == null ? 'Select a society.' : 'No towers registered yet.',
        onSelect: _selectTower,
        onEditItem: (item) => _editEntityName(
          'Tower',
          '/towers',
          item,
          (newName) {
            for (final t in _towers) {
              if (t['id'] == item['id']) t['name'] = newName;
            }
            if (_selTower?['id'] == item['id']) _selTower!['name'] = newName;
          },
        ),
        onUsers: _selTower == null
            ? null
            : () => _openUsersDrawer(_selTower!['name'], 'tower'),
        onAddUser: _selTower == null
            ? null
            : () => showAddUserWithScopeDialog(
                  context,
                  scopeLabel:
                      '${_selDist?['name']} > ${_selOrg?['name']} > ${_selSoc?['name']} > ${_selTower!['name']}',
                  distributorId: _selDist?['id'],
                  organisationId: _selOrg?['id'],
                  societyId: _selSoc?['id'],
                  towerId: _selTower!['id'],
                ),
        onAddEntity: _selTower == null
            ? null
            : () => _openTowerWorkspace(_selTower!),
        addEntityLabel: _selTower == null ? null : 'Workspace',
        width: colWidth.clamp(250.0, 420.0),
      ),
      if (_selTower != null)
        _buildColumn(
          title: 'DEVICES',
          icon: Icons.sensors,
          accent: const Color(0xFF10B981),
          items: _devices,
          selectedId: _selDevice?['id'],
          emptyText: 'No devices registered in ${_selTower!['name']}.',
          onSelect: (d) {
            setState(() => _selDevice = d);
            _openDeviceDetailsPanel(d);
          },
          onAddEntity: _openAddDeviceDialog,
          addEntityLabel: 'Device',
          onEditItem: (item) => _editEntityName(
            'Device',
            '/devices',
            item,
            (newName) {
              for (final d in _devices) {
                if (d['id'] == item['id']) d['name'] = newName;
              }
              if (_selDevice?['id'] == item['id']) _selDevice!['name'] = newName;
            },
          ),
          onUsers: () => _openUsersDrawer(_selTower!['name'], 'tower'),
          onAddUser: () => showAddUserWithScopeDialog(
            context,
            scopeLabel:
                '${_selDist?['name']} > ${_selOrg?['name']} > ${_selSoc?['name']} > ${_selTower!['name']}',
            distributorId: _selDist?['id'],
            organisationId: _selOrg?['id'],
            societyId: _selSoc?['id'],
            towerId: _selTower?['id'],
          ),
          onDeleteItem: _confirmDeleteDevice,
          width: colWidth.clamp(250.0, 420.0),
        ),
    ];

    return Column(
      children: [
        _buildBreadcrumbBar(),
        Expanded(
          child: isMobile
              ? Column(
                  children: [
                    if (_mobileLevel > 0)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: TextButton.icon(
                          onPressed: () =>
                              setState(() => _mobileLevel = (_mobileLevel - 1).clamp(0, 5)),
                          icon: const Icon(Icons.arrow_back),
                          label: const Text('Back'),
                        ),
                      ),
                    Expanded(
                      child: columns[_mobileLevel.clamp(0, columns.length - 1)],
                    ),
                  ],
                )
              : SingleChildScrollView(
                  controller: _hScroll,
                  scrollDirection: Axis.horizontal,
                  child: Row(children: columns),
                ),
        ),
      ],
    );
  }
}
