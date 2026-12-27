import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../providers/auth_provider.dart';

class AdminHistoryScreen extends StatefulWidget {
  const AdminHistoryScreen({super.key});

  @override
  State<AdminHistoryScreen> createState() => _AdminHistoryScreenState();
}

class _AdminHistoryScreenState extends State<AdminHistoryScreen> {
  static const _navy = Color(0xFF0D2432);
  static const _teal = Color(0xFF0D9488);

  bool _loading = false;
  bool _deleting = false;
  String? _error;

  List<Map<String, dynamic>> _devices = [];
  List<Map<String, dynamic>> _items = [];
  int _total = 0;
  int _page = 1;
  int _totalPages = 1;
  final int _limit = 50;

  // Filters & Sorting
  String? _deviceId;
  int? _sensorSlot;
  String _validity = 'all';
  String _sortBy = 'observedAtUtc';
  String _sortOrder = 'DESC';
  DateTime? _fromIst;
  DateTime? _toIst;
  final _searchCtrl = TextEditingController();

  // Selection
  final Set<String> _selectedIds = <String>{};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadDevices();
      _loadHistory();
    });
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  String _formatIstDateTime(DateTime dt) {
    final hour12 = dt.hour % 12 == 0 ? 12 : dt.hour % 12;
    final ampm = dt.hour >= 12 ? 'PM' : 'AM';
    final d = dt.day.toString().padLeft(2, '0');
    final m = dt.month.toString().padLeft(2, '0');
    final h = hour12.toString().padLeft(2, '0');
    final min = dt.minute.toString().padLeft(2, '0');
    return '$d-$m-${dt.year} $h:$min $ampm IST';
  }

  /// Converts an IST wall-clock DateTime picker value into UTC ISO string.
  String _istLocalToUtcIso(DateTime istWall) {
    final utcMs = DateTime.utc(
          istWall.year,
          istWall.month,
          istWall.day,
          istWall.hour,
          istWall.minute,
          istWall.second,
        ).millisecondsSinceEpoch -
        const Duration(hours: 5, minutes: 30).inMilliseconds;
    return DateTime.fromMillisecondsSinceEpoch(utcMs, isUtc: true)
        .toIso8601String();
  }

  Future<void> _loadDevices() async {
    try {
      final api = context.read<AuthProvider>().api;
      final res = await api.get('/devices');
      if (!mounted) return;
      final list = (res as List<dynamic>)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList()
        ..sort((a, b) => (a['name'] ?? '')
            .toString()
            .compareTo((b['name'] ?? '').toString()));
      setState(() => _devices = list);
    } catch (_) {}
  }

  Future<void> _loadHistory({int? page}) async {
    if (!mounted) return;
    final targetPage = page ?? _page;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final params = <String, String>{
        'page': '$targetPage',
        'limit': '$_limit',
        'validity': _validity,
        'sortBy': _sortBy,
        'sortOrder': _sortOrder,
      };
      if (_deviceId != null && _deviceId!.isNotEmpty) {
        params['deviceId'] = _deviceId!;
      }
      if (_sensorSlot != null) {
        params['sensorSlot'] = '$_sensorSlot';
      }
      if (_fromIst != null) {
        params['from'] = _istLocalToUtcIso(_fromIst!);
      }
      if (_toIst != null) {
        params['to'] = _istLocalToUtcIso(_toIst!);
      }
      final q = _searchCtrl.text.trim();
      if (q.isNotEmpty) {
        params['search'] = q;
      }

      final uri = Uri(path: '/admin/history', queryParameters: params);
      final api = context.read<AuthProvider>().api;
      final res = Map<String, dynamic>.from(await api.get(uri.toString()) as Map);
      if (!mounted) return;
      final rows = (res['items'] as List<dynamic>? ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      setState(() {
        _items = rows;
        _total = (res['total'] as num?)?.toInt() ?? rows.length;
        _page = (res['page'] as num?)?.toInt() ?? targetPage;
        _totalPages = (res['totalPages'] as num?)?.toInt() ?? 1;
        _selectedIds.removeWhere((id) => !rows.any((r) => r['id'] == id));
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<DateTime?> _pickIstDateTime(DateTime? initial) async {
    final nowIst =
        DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30));
    final base = initial ?? nowIst;
    final date = await showDatePicker(
      context: context,
      initialDate: DateTime(base.year, base.month, base.day),
      firstDate: DateTime(2025, 1, 1),
      lastDate: DateTime(2030, 12, 31),
    );
    if (date == null || !mounted) return null;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: base.hour, minute: base.minute),
    );
    if (time == null) {
      return DateTime(date.year, date.month, date.day, 0, 0);
    }
    return DateTime(date.year, date.month, date.day, time.hour, time.minute);
  }

  Future<void> _deleteSelected() async {
    if (_selectedIds.isEmpty || _deleting) return;
    final count = _selectedIds.length;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Selected History'),
        content: Text(
          'Permanently delete $count selected register history record(s)? This action is audited and cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red.shade700),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _deleting = true);
    try {
      final api = context.read<AuthProvider>().api;
      final res = await api.post('/admin/history/delete-selected', {
        'ids': _selectedIds.toList(),
      });
      if (!mounted) return;
      final deleted = (res as Map?)?['deleted'] ?? count;
      _selectedIds.clear();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Deleted $deleted record(s).')),
      );
      await _loadHistory(page: 1);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Delete failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _deleting = false);
    }
  }

  Future<void> _openDeleteByRangeDialog() async {
    final nowIst =
        DateTime.now().toUtc().add(const Duration(hours: 5, minutes: 30));
    DateTime fromIst = _fromIst ?? nowIst.subtract(const Duration(hours: 1));
    DateTime toIst = _toIst ?? nowIst;
    String? dlgDeviceId = _deviceId;
    int? dlgSlot = _sensorSlot;
    String dlgValidity = _validity;
    int? previewCount;
    bool busy = false;
    String? dlgError;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) {
          Future<void> runPreview() async {
            setDlgState(() {
              busy = true;
              dlgError = null;
            });
            try {
              final params = <String, String>{
                'from': _istLocalToUtcIso(fromIst),
                'to': _istLocalToUtcIso(toIst),
                'validity': dlgValidity,
              };
              if (dlgDeviceId != null && dlgDeviceId!.isNotEmpty) {
                params['deviceId'] = dlgDeviceId!;
              }
              if (dlgSlot != null) {
                params['sensorSlot'] = '$dlgSlot';
              }
              final uri = Uri(
                  path: '/admin/history/delete-preview',
                  queryParameters: params);
              final res = await context.read<AuthProvider>().api.get(uri.toString());
              setDlgState(() {
                previewCount = ((res as Map)['count'] as num?)?.toInt() ?? 0;
                busy = false;
              });
            } catch (e) {
              setDlgState(() {
                dlgError = e.toString();
                busy = false;
              });
            }
          }

          Future<void> runDelete() async {
            setDlgState(() {
              busy = true;
              dlgError = null;
            });
            try {
              final body = <String, dynamic>{
                'from': _istLocalToUtcIso(fromIst),
                'to': _istLocalToUtcIso(toIst),
                'validity': dlgValidity,
                if (dlgDeviceId != null && dlgDeviceId!.isNotEmpty)
                  'deviceId': dlgDeviceId,
                if (dlgSlot != null) 'sensorSlot': dlgSlot,
              };
              final res = await context
                  .read<AuthProvider>()
                  .api
                  .post('/admin/history/delete-by-range', body);
              final deleted = ((res as Map)['deleted'] as num?)?.toInt() ?? 0;
              if (ctx.mounted) Navigator.pop(ctx);
              if (mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('Deleted $deleted record(s) in range.')),
                );
                _loadHistory(page: 1);
              }
            } catch (e) {
              setDlgState(() {
                dlgError = e.toString();
                busy = false;
              });
            }
          }

          return AlertDialog(
            title: const Text('Delete History by Time Range (IST)'),
            content: SizedBox(
              width: 460,
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('From (IST)', style: TextStyle(fontSize: 12)),
                      subtitle: Text(_formatIstDateTime(fromIst)),
                      trailing: OutlinedButton(
                        onPressed: busy
                            ? null
                            : () async {
                                final picked = await _pickIstDateTime(fromIst);
                                if (picked != null) {
                                  setDlgState(() {
                                    fromIst = picked;
                                    previewCount = null;
                                  });
                                }
                              },
                        child: const Text('Change'),
                      ),
                    ),
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('To (IST)', style: TextStyle(fontSize: 12)),
                      subtitle: Text(_formatIstDateTime(toIst)),
                      trailing: OutlinedButton(
                        onPressed: busy
                            ? null
                            : () async {
                                final picked = await _pickIstDateTime(toIst);
                                if (picked != null) {
                                  setDlgState(() {
                                    toIst = picked;
                                    previewCount = null;
                                  });
                                }
                              },
                        child: const Text('Change'),
                      ),
                    ),
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String?>(
                      initialValue: dlgDeviceId,
                      decoration: const InputDecoration(
                        labelText: 'Device',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: [
                        const DropdownMenuItem<String?>(
                            value: null, child: Text('All Devices')),
                        ..._devices.map((d) => DropdownMenuItem<String?>(
                              value: d['id']?.toString(),
                              child: Text(
                                  '${d['name']} (Slave ${d['slaveAddress'] ?? '-'})'),
                            )),
                      ],
                      onChanged: busy
                          ? null
                          : (v) => setDlgState(() {
                                dlgDeviceId = v;
                                previewCount = null;
                              }),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<int?>(
                            initialValue: dlgSlot,
                            decoration: const InputDecoration(
                              labelText: 'Register Slot',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            items: [
                              const DropdownMenuItem<int?>(
                                  value: null, child: Text('All Slots')),
                              for (int s = 1; s <= 8; s++)
                                DropdownMenuItem<int?>(
                                  value: s,
                                  child: Text('Slot $s (${151 + (s - 1) * 10})'),
                                ),
                            ],
                            onChanged: busy
                                ? null
                                : (v) => setDlgState(() {
                                      dlgSlot = v;
                                      previewCount = null;
                                    }),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            initialValue: dlgValidity,
                            decoration: const InputDecoration(
                              labelText: 'Validity',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                            items: const [
                              DropdownMenuItem(value: 'all', child: Text('All')),
                              DropdownMenuItem(value: 'invalid', child: Text('Invalid Only')),
                              DropdownMenuItem(value: 'valid', child: Text('Valid Only')),
                            ],
                            onChanged: busy
                                ? null
                                : (v) => setDlgState(() {
                                      dlgValidity = v ?? 'all';
                                      previewCount = null;
                                    }),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (previewCount != null)
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: Colors.amber.shade50,
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: Colors.amber.shade300),
                        ),
                        child: Text(
                          '$previewCount record(s) match this time range and will be permanently deleted.',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: Colors.amber.shade900,
                          ),
                        ),
                      ),
                    if (dlgError != null) ...[
                      const SizedBox(height: 8),
                      Text(dlgError!,
                          style: const TextStyle(color: Colors.red, fontSize: 12)),
                    ],
                  ],
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: busy ? null : () => Navigator.pop(ctx),
                child: const Text('Cancel'),
              ),
              OutlinedButton(
                onPressed: busy ? null : runPreview,
                child: const Text('Preview Count'),
              ),
              FilledButton(
                style: FilledButton.styleFrom(
                    backgroundColor: Colors.red.shade700),
                onPressed: (busy || previewCount == null || previewCount == 0)
                    ? null
                    : runDelete,
                child: Text(previewCount != null
                    ? 'Delete ($previewCount)'
                    : 'Delete'),
              ),
            ],
          );
        },
      ),
    );
  }

  void _toggleSort(String column) {
    setState(() {
      if (_sortBy == column) {
        _sortOrder = _sortOrder == 'DESC' ? 'ASC' : 'DESC';
      } else {
        _sortBy = column;
        _sortOrder = 'DESC';
      }
    });
    _loadHistory(page: 1);
  }

  @override
  Widget build(BuildContext context) {
    final allPageSelected =
        _items.isNotEmpty && _items.every((r) => _selectedIds.contains(r['id']));

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 12,
            runSpacing: 12,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Admin Register History',
                    style: TextStyle(
                      fontSize: 22,
                      fontWeight: FontWeight.bold,
                      color: _navy,
                    ),
                  ),
                  SizedBox(height: 2),
                  Text(
                    'Complete register-wise log (Valid & Invalid observations)',
                    style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                  ),
                ],
              ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (_selectedIds.isNotEmpty)
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                          backgroundColor: Colors.red.shade700),
                      onPressed: _deleting ? null : _deleteSelected,
                      icon: const Icon(Icons.delete_outline, size: 18),
                      label: Text('Delete Selected (${_selectedIds.length})'),
                    ),
                  OutlinedButton.icon(
                    onPressed: _openDeleteByRangeDialog,
                    icon: const Icon(Icons.date_range, size: 18),
                    label: const Text('Delete by Time Range'),
                  ),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: _teal),
                    onPressed: _loading ? null : () => _loadHistory(),
                    icon: const Icon(Icons.refresh, size: 18),
                    label: const Text('Refresh'),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Wrap(
                spacing: 10,
                runSpacing: 10,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  SizedBox(
                    width: 220,
                    child: DropdownButtonFormField<String?>(
                      initialValue: _deviceId,
                      decoration: const InputDecoration(
                        labelText: 'Device',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: [
                        const DropdownMenuItem<String?>(
                            value: null, child: Text('All Devices')),
                        ..._devices.map((d) => DropdownMenuItem<String?>(
                              value: d['id']?.toString(),
                              child: Text(
                                '${d['name']} (S${d['slaveAddress'] ?? '-'})',
                                overflow: TextOverflow.ellipsis,
                              ),
                            )),
                      ],
                      onChanged: (v) {
                        setState(() => _deviceId = v);
                        _loadHistory(page: 1);
                      },
                    ),
                  ),
                  SizedBox(
                    width: 170,
                    child: DropdownButtonFormField<int?>(
                      initialValue: _sensorSlot,
                      decoration: const InputDecoration(
                        labelText: 'Register Slot',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: [
                        const DropdownMenuItem<int?>(
                            value: null, child: Text('All Slots')),
                        for (int s = 1; s <= 8; s++)
                          DropdownMenuItem<int?>(
                            value: s,
                            child: Text('Slot $s (${151 + (s - 1) * 10}–${156 + (s - 1) * 10})'),
                          ),
                      ],
                      onChanged: (v) {
                        setState(() => _sensorSlot = v);
                        _loadHistory(page: 1);
                      },
                    ),
                  ),
                  SizedBox(
                    width: 150,
                    child: DropdownButtonFormField<String>(
                      initialValue: _validity,
                      decoration: const InputDecoration(
                        labelText: 'Status',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: const [
                        DropdownMenuItem(value: 'all', child: Text('All (Valid+Invalid)')),
                        DropdownMenuItem(value: 'valid', child: Text('Valid Only')),
                        DropdownMenuItem(value: 'invalid', child: Text('Invalid Only')),
                      ],
                      onChanged: (v) {
                        setState(() => _validity = v ?? 'all');
                        _loadHistory(page: 1);
                      },
                    ),
                  ),
                  SizedBox(
                    width: 170,
                    child: DropdownButtonFormField<String>(
                      initialValue: _sortBy,
                      decoration: const InputDecoration(
                        labelText: 'Sort By',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: const [
                        DropdownMenuItem(value: 'observedAtUtc', child: Text('Timestamp')),
                        DropdownMenuItem(value: 'deviceId', child: Text('Device')),
                        DropdownMenuItem(value: 'sensorSlot', child: Text('Slot')),
                        DropdownMenuItem(value: 'value1', child: Text('VALUE1')),
                        DropdownMenuItem(value: 'waterLevelPct', child: Text('Water Level %')),
                        DropdownMenuItem(value: 'isValid', child: Text('Validity')),
                      ],
                      onChanged: (v) {
                        setState(() => _sortBy = v ?? 'observedAtUtc');
                        _loadHistory(page: 1);
                      },
                    ),
                  ),
                  IconButton(
                    tooltip: _sortOrder == 'DESC' ? 'Newest / Highest First' : 'Oldest / Lowest First',
                    onPressed: () {
                      setState(() =>
                          _sortOrder = _sortOrder == 'DESC' ? 'ASC' : 'DESC');
                      _loadHistory(page: 1);
                    },
                    icon: Icon(_sortOrder == 'DESC'
                        ? Icons.arrow_downward
                        : Icons.arrow_upward),
                  ),
                  OutlinedButton.icon(
                    onPressed: () async {
                      final picked = await _pickIstDateTime(_fromIst);
                      if (picked != null) {
                        setState(() => _fromIst = picked);
                        _loadHistory(page: 1);
                      }
                    },
                    icon: const Icon(Icons.schedule, size: 16),
                    label: Text(_fromIst == null
                        ? 'From IST'
                        : _formatIstDateTime(_fromIst!)),
                  ),
                  OutlinedButton.icon(
                    onPressed: () async {
                      final picked = await _pickIstDateTime(_toIst);
                      if (picked != null) {
                        setState(() => _toIst = picked);
                        _loadHistory(page: 1);
                      }
                    },
                    icon: const Icon(Icons.schedule, size: 16),
                    label: Text(_toIst == null
                        ? 'To IST'
                        : _formatIstDateTime(_toIst!)),
                  ),
                  if (_fromIst != null || _toIst != null)
                    TextButton(
                      onPressed: () {
                        setState(() {
                          _fromIst = null;
                          _toIst = null;
                        });
                        _loadHistory(page: 1);
                      },
                      child: const Text('Clear Dates'),
                    ),
                  SizedBox(
                    width: 200,
                    child: TextField(
                      controller: _searchCtrl,
                      onSubmitted: (_) => _loadHistory(page: 1),
                      decoration: InputDecoration(
                        labelText: 'Search reason / quality',
                        border: const OutlineInputBorder(),
                        isDense: true,
                        suffixIcon: IconButton(
                          icon: const Icon(Icons.search, size: 18),
                          onPressed: () => _loadHistory(page: 1),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_loading) const LinearProgressIndicator(minHeight: 2),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(_error!,
                        style: const TextStyle(color: Colors.red)),
                  )
                else if (_items.isEmpty && !_loading)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(
                      child: Text(
                        'No register history records match the selected filters.',
                        style: TextStyle(color: Color(0xFF64748B)),
                      ),
                    ),
                  )
                else
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: DataTable(
                      headingRowColor: WidgetStateProperty.all(
                        const Color(0xFFF1F5F9),
                      ),
                      columns: [
                        DataColumn(
                          label: Checkbox(
                            value: allPageSelected,
                            onChanged: (checked) {
                              setState(() {
                                if (checked == true) {
                                  for (final r in _items) {
                                    _selectedIds.add(r['id'].toString());
                                  }
                                } else {
                                  for (final r in _items) {
                                    _selectedIds.remove(r['id'].toString());
                                  }
                                }
                              });
                            },
                          ),
                        ),
                        DataColumn(
                          label: const Text('Time (IST)'),
                          onSort: (_, __) => _toggleSort('observedAtUtc'),
                        ),
                        DataColumn(
                          label: const Text('Device / Slave'),
                          onSort: (_, __) => _toggleSort('deviceId'),
                        ),
                        DataColumn(
                          label: const Text('Slot / Tank'),
                          onSort: (_, __) => _toggleSort('sensorSlot'),
                        ),
                        DataColumn(
                          label: const Text('VALUE1 (Reg)'),
                          onSort: (_, __) => _toggleSort('value1'),
                        ),
                        DataColumn(
                          label: const Text('Level % (Reg)'),
                          onSort: (_, __) => _toggleSort('waterLevelPct'),
                        ),
                        DataColumn(
                          label: const Text('Level CM (Reg)'),
                          onSort: (_, __) => _toggleSort('waterLevelCm'),
                        ),
                        DataColumn(
                          label: const Text('Dist CM (Reg)'),
                          onSort: (_, __) => _toggleSort('distanceCm'),
                        ),
                        const DataColumn(label: Text('Fault / Conn')),
                        DataColumn(
                          label: const Text('Status'),
                          onSort: (_, __) => _toggleSort('isValid'),
                        ),
                        const DataColumn(label: Text('Reason')),
                      ],
                      rows: _items.map((r) {
                        final id = r['id'].toString();
                        final isValid = r['isValid'] == true;
                        final regs = (r['registers'] as Map?) ?? {};
                        final selected = _selectedIds.contains(id);
                        return DataRow(
                          selected: selected,
                          cells: [
                            DataCell(
                              Checkbox(
                                value: selected,
                                onChanged: (v) {
                                  setState(() {
                                    if (v == true) {
                                      _selectedIds.add(id);
                                    } else {
                                      _selectedIds.remove(id);
                                    }
                                  });
                                },
                              ),
                            ),
                            DataCell(Text(
                              (r['observedAtIst'] ?? r['observedAtUtc'] ?? '-')
                                  .toString(),
                              style: const TextStyle(fontSize: 12),
                            )),
                            DataCell(Text(
                              '${r['deviceName'] ?? '-'} (S${r['slaveId'] ?? '-'})',
                              style: const TextStyle(
                                  fontSize: 12, fontWeight: FontWeight.w600),
                            )),
                            DataCell(Text(
                              'S${r['sensorSlot']} · ${r['tankName'] ?? ''}',
                              style: const TextStyle(fontSize: 12),
                            )),
                            DataCell(Text(
                              '${r['value1'] ?? '-'} (R${regs['value1Addr'] ?? '-'})',
                              style: const TextStyle(fontSize: 12),
                            )),
                            DataCell(Text(
                              '${r['waterLevelPct'] != null ? '${r['waterLevelPct']}%' : '-'} (R${regs['waterLevelPctAddr'] ?? '-'})',
                              style: const TextStyle(
                                  fontSize: 12, fontWeight: FontWeight.w600),
                            )),
                            DataCell(Text(
                              '${r['waterLevelCm'] ?? '-'} (R${regs['waterLevelCmAddr'] ?? '-'})',
                              style: const TextStyle(fontSize: 12),
                            )),
                            DataCell(Text(
                              '${r['distanceCm'] ?? '-'} (R${regs['distanceAddr'] ?? '-'})',
                              style: const TextStyle(fontSize: 12),
                            )),
                            DataCell(Text(
                              'F:${r['fault'] ?? '-'} / C:${r['connect'] ?? '-'}',
                              style: const TextStyle(fontSize: 12),
                            )),
                            DataCell(
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 8, vertical: 3),
                                decoration: BoxDecoration(
                                  color: isValid
                                      ? const Color(0xFFDCFCE7)
                                      : const Color(0xFFFEE2E2),
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Text(
                                  isValid
                                      ? 'VALID'
                                      : (r['quality'] ?? 'INVALID').toString(),
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w700,
                                    color: isValid
                                        ? const Color(0xFF166534)
                                        : const Color(0xFF991B1B),
                                  ),
                                ),
                              ),
                            ),
                            DataCell(
                              SizedBox(
                                width: 220,
                                child: Text(
                                  (r['rejectionReason'] ?? '-').toString(),
                                  overflow: TextOverflow.ellipsis,
                                  maxLines: 2,
                                  style: const TextStyle(fontSize: 11),
                                ),
                              ),
                            ),
                          ],
                        );
                      }).toList(),
                    ),
                  ),
                Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Page $_page of $_totalPages • Total $_total record(s)',
                        style: const TextStyle(
                            fontSize: 12, color: Color(0xFF64748B)),
                      ),
                      Row(
                        children: [
                          OutlinedButton(
                            onPressed: (_page > 1 && !_loading)
                                ? () => _loadHistory(page: _page - 1)
                                : null,
                            child: const Text('Previous'),
                          ),
                          const SizedBox(width: 8),
                          OutlinedButton(
                            onPressed: (_page < _totalPages && !_loading)
                                ? () => _loadHistory(page: _page + 1)
                                : null,
                            child: const Text('Next'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
