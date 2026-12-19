import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';

/// Equipment Lifecycle History (redesign PDF page 6): equipment list on the
/// left, the selected equipment's recorded events (newest first) on the right.
/// Only genuine rows from GET /equipment-history are shown; nothing is padded.
class EquipmentHistoryScreen extends StatefulWidget {
  final String? societyId;
  const EquipmentHistoryScreen({super.key, this.societyId});
  @override
  State<EquipmentHistoryScreen> createState() => _EquipmentHistoryScreenState();
}

class _EquipmentHistoryScreenState extends State<EquipmentHistoryScreen> {
  List<Map<String, dynamic>> _devices = [];
  List<Map<String, dynamic>> _history = [];
  String? _selected;
  bool _loading = true;
  bool _historyLoading = false;
  String? _error;
  String? _historyError;
  final Set<String> _rawOpen = {};
  final Map<String, String> _names = {}; // society / tower id -> name (scoped lists)

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() { _loading = true; _error = null; });
    try {
      final api = context.read<AuthProvider>().api;
      final q = widget.societyId == null ? '' : '?societyId=${Uri.encodeQueryComponent(widget.societyId!)}';
      final devices = List<dynamic>.from(await api.get('/devices$q')).map((e) => Map<String, dynamic>.from(e as Map)).toList();
      Future<List<dynamic>> optional(String path) async { try { return List<dynamic>.from(await api.get(path)); } catch (_) { return const []; } }
      final lookups = await Future.wait([optional('/societies'), optional('/towers$q')]);
      for (final list in lookups) {
        for (final item in list.whereType<Map>()) {
          final n = item['name']?.toString();
          if (n != null && n.isNotEmpty) _names[item['id'].toString()] = n;
        }
      }
      if (!mounted) return;
      final keep = devices.any((d) => d['id']?.toString() == _selected);
      setState(() {
        _devices = devices;
        _selected = keep ? _selected : (devices.isEmpty ? null : devices.first['id']?.toString());
        _loading = false;
      });
      await _loadHistory();
    } catch (e) {
      if (mounted) setState(() { _error = 'Could not load equipment. $e'; _loading = false; });
    }
  }

  Future<void> _loadHistory() async {
    final id = _selected;
    if (id == null) { setState(() => _history = []); return; }
    setState(() { _historyLoading = true; _historyError = null; });
    try {
      final rows = List<dynamic>.from(await context.read<AuthProvider>().api.get('/equipment-history?deviceId=${Uri.encodeQueryComponent(id)}'))
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList()
        ..sort((a, b) => (b['createdAt']?.toString() ?? '').compareTo(a['createdAt']?.toString() ?? ''));
      if (mounted && id == _selected) setState(() { _history = rows; _historyLoading = false; });
    } catch (e) {
      if (mounted && id == _selected) setState(() { _history = []; _historyError = 'Could not load lifecycle events. $e'; _historyLoading = false; });
    }
  }

  void _select(String id) {
    if (id == _selected) return;
    setState(() { _selected = id; _rawOpen.clear(); });
    _loadHistory();
  }

  Map<String, dynamic>? get _device => _devices.where((d) => d['id']?.toString() == _selected).firstOrNull;

  bool _connected(Map<String, dynamic> d) => d['connectionStatus']?.toString().toLowerCase() == 'connected';

  Widget _equipmentList() {
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 14, 10, 10),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        const Padding(padding: EdgeInsets.fromLTRB(8, 0, 8, 10), child: Text('EQUIPMENT', style: TextStyle(fontSize: 11, letterSpacing: 1.1, fontWeight: FontWeight.w600, color: DpColors.muted))),
        if (_devices.isEmpty)
          const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: DpEmpty(message: 'No equipment is registered in this scope.', icon: Icons.sensors_off_outlined))
        else
          for (final d in _devices)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Material(
                color: d['id']?.toString() == _selected ? const Color(0xFFF0F7F6) : Colors.transparent,
                borderRadius: BorderRadius.circular(10),
                child: InkWell(
                  key: ValueKey('history-device-${d['id']}'),
                  borderRadius: BorderRadius.circular(10),
                  onTap: () => _select(d['id'].toString()),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                    child: Row(children: [
                      Container(
                        width: 30,
                        height: 30,
                        decoration: BoxDecoration(color: d['id']?.toString() == _selected ? DpColors.teal : DpColors.amberSoft, borderRadius: BorderRadius.circular(8)),
                        child: Icon(Icons.sensors, size: 16, color: d['id']?.toString() == _selected ? Colors.white : const Color(0xFFD97706)),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(d['name']?.toString() ?? '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: DpColors.text)),
                          DpMono(d['slaveAddress']?.toString() ?? '—'),
                        ]),
                      ),
                    ]),
                  ),
                ),
              ),
            ),
      ]),
    );
  }

  Widget _identity(Map<String, dynamic> d) {
    final connected = _connected(d);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 18),
      decoration: BoxDecoration(color: DpColors.navy, borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        Container(width: 42, height: 42, decoration: BoxDecoration(color: const Color(0xFF2A2416), borderRadius: BorderRadius.circular(10)), child: const Icon(Icons.sensors, color: Color(0xFFF59E0B), size: 20)),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d['name']?.toString() ?? '—', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Colors.white)),
            const SizedBox(height: 2),
            Text('${d['slaveAddress'] ?? '—'} · ${d['dataAddress'] ?? '—'} · ${d['registerCount'] ?? '—'} regs',
                maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontFamily: 'monospace', fontFamilyFallback: ['Courier New'], fontSize: 12.5, color: Color(0xFFCBD5E1))),
          ]),
        ),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(color: connected ? const Color(0xFF12352A) : const Color(0xFF3A2E12), borderRadius: BorderRadius.circular(999)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Container(width: 5, height: 5, decoration: BoxDecoration(color: connected ? const Color(0xFF4ADE80) : const Color(0xFFFBBF24), shape: BoxShape.circle)),
            const SizedBox(width: 6),
            Text(connected ? 'Connected' : 'Not connected', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: connected ? const Color(0xFF86EFAC) : const Color(0xFFFCD34D))),
          ]),
        ),
      ]),
    );
  }

  /// Only these recorded, non-sensitive fields are ever shown as raw data.
  static const _safeRawFields = ['id', 'eventType', 'manufacturerName', 'serialNumber', 'fromSocietyId', 'toSocietyId', 'fromTowerId', 'toTowerId', 'performedByUserId', 'notes', 'createdAt'];

  Widget _event(Map<String, dynamic> h, bool last) {
    final id = h['id']?.toString() ?? '';
    final open = _rawOpen.contains(id);
    String place(Object? id) => id == null ? '—' : (_names[id.toString()] ?? dpShortId(id));
    final scope = [
      if (h['fromSocietyId'] != null || h['toSocietyId'] != null) h['fromSocietyId'] == null ? 'Society: ${place(h['toSocietyId'])}' : 'Society: ${place(h['fromSocietyId'])} → ${place(h['toSocietyId'])}',
      if (h['fromTowerId'] != null || h['toTowerId'] != null) h['fromTowerId'] == null ? 'Tower: ${place(h['toTowerId'])}' : 'Tower: ${place(h['fromTowerId'])} → ${place(h['toTowerId'])}',
    ].join(' · ');
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SizedBox(
          width: 34,
          child: Column(children: [
            Container(width: 30, height: 30, decoration: const BoxDecoration(color: DpColors.tealSoft, shape: BoxShape.circle), child: const Icon(Icons.check, size: 15, color: DpColors.teal)),
            if (!last) Expanded(child: Container(width: 1, color: DpColors.border)),
          ]),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Padding(
            padding: EdgeInsets.only(bottom: last ? 0 : 18, top: 4),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                Text(dpTitleCase(h['eventType']?.toString().toLowerCase()), style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: DpColors.text)),
                if (h['manufacturerName'] != null) DpChip(h['manufacturerName'].toString()),
              ]),
              const SizedBox(height: 4),
              if (h['notes'] != null && h['notes'].toString().isNotEmpty) Text(h['notes'].toString(), style: const TextStyle(fontSize: 13, color: Color(0xFF374151))),
              if (scope.isNotEmpty) Text(scope, style: const TextStyle(fontSize: 12, color: DpColors.muted)),
              const SizedBox(height: 4),
              Text(dpTimestamp(h['createdAt']), style: const TextStyle(fontSize: 12, color: DpColors.muted)),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: () => setState(() => open ? _rawOpen.remove(id) : _rawOpen.add(id)),
                style: OutlinedButton.styleFrom(minimumSize: const Size(0, 30), padding: const EdgeInsets.symmetric(horizontal: 12), side: const BorderSide(color: DpColors.border), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)), foregroundColor: DpColors.text, textStyle: const TextStyle(fontSize: 12)),
                child: Text(open ? 'Hide raw event' : 'Show raw event'),
              ),
              if (open)
                Container(
                  margin: const EdgeInsets.only(top: 8),
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: const Color(0xFFF8FAFC), borderRadius: BorderRadius.circular(8), border: Border.all(color: DpColors.border)),
                  child: SelectableText(
                    [for (final k in _safeRawFields) if (h[k] != null) '$k: ${h[k]}'].join('\n'),
                    style: const TextStyle(fontFamily: 'monospace', fontFamilyFallback: ['Courier New'], fontSize: 12, height: 1.5),
                  ),
                ),
            ]),
          ),
        ),
      ]),
    );
  }

  Widget _timeline() {
    Widget body;
    if (_historyLoading) {
      body = const Padding(padding: EdgeInsets.symmetric(vertical: 30), child: Center(child: CircularProgressIndicator(strokeWidth: 2.5)));
    } else if (_historyError != null) {
      body = DpError(message: _historyError!, onRetry: _loadHistory);
    } else if (_history.isEmpty) {
      body = const Padding(padding: EdgeInsets.symmetric(vertical: 24), child: DpEmpty(message: 'No lifecycle events are recorded for this equipment.', icon: Icons.history_toggle_off));
    } else {
      body = Column(children: [for (var i = 0; i < _history.length; i++) _event(_history[i], i == _history.length - 1)]);
    }
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Timeline', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: DpColors.text)),
        const SizedBox(height: 16),
        body,
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final device = _device;
    final detail = device == null
        ? Container(
            padding: const EdgeInsets.symmetric(vertical: 40),
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
            child: const DpEmpty(message: 'Select equipment to see its lifecycle history.'),
          )
        : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [_identity(device), const SizedBox(height: 14), _timeline()]);
    return DpPage(
      eyebrow: 'Water & Equipment',
      title: 'Lifecycle History',
      subtitle: 'Every state change for a piece of equipment, newest first',
      actions: [DpRefreshButton(onPressed: _loading ? null : _load)],
      children: [
        if (_loading)
          const DpLoading()
        else if (_error != null)
          DpError(message: _error!, onRetry: _load)
        else
          LayoutBuilder(builder: (context, c) {
            if (c.maxWidth < 820) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [_equipmentList(), const SizedBox(height: 14), detail]);
            return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: (c.maxWidth * 0.36).clamp(280.0, 380.0), child: _equipmentList()),
              const SizedBox(width: 18),
              Expanded(child: detail),
            ]);
          }),
      ],
    );
  }
}
