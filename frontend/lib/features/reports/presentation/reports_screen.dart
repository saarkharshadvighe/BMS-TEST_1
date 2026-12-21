import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/directory_page_kit.dart';

/// Workspace Reports (redesign PDF page 10).
///
/// Directory counts come from the same scoped endpoints as the directories
/// themselves (/organisations, /societies, /towers, /devices, /users) so the
/// numbers always agree; /hierarchy/reports/summary supplies distributors.
/// A failed source shows "—" (unavailable), never a false zero.
class ReportsScreen extends StatefulWidget {
  final ValueChanged<String>? onNavigate;
  /// False for Organisation/Builder workspaces: network-wide Distributor
  /// totals are not shown outside the Distributor workspace.
  final bool distributorScope;
  const ReportsScreen({super.key, this.onNavigate, this.distributorScope = true});
  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  Map<String, dynamic>? _summary;
  List<dynamic>? _orgs, _builders, _societies, _towers, _devices, _users;
  bool _loading = true;
  bool _share = false;

  @override
  void initState() { super.initState(); _load(); }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    final api = context.read<AuthProvider>().api;
    Future<List<dynamic>?> list(String path) async { try { return List<dynamic>.from(await api.get(path)); } catch (_) { return null; } }
    Future<Map<String, dynamic>?> summary() async { try { return Map<String, dynamic>.from(await api.get('/hierarchy/reports/summary') as Map); } catch (_) { return null; } }
    final results = await Future.wait<Object?>([summary(), list('/organisations'), list('/builders'), list('/societies'), list('/towers'), list('/devices'), list('/users?excludeResidents=true')]);
    if (!mounted) return;
    setState(() {
      _summary = results[0] as Map<String, dynamic>?;
      _orgs = results[1] as List<dynamic>?;
      _builders = results[2] as List<dynamic>?;
      _societies = results[3] as List<dynamic>?;
      _towers = results[4] as List<dynamic>?;
      _devices = results[5] as List<dynamic>?;
      _users = results[6] as List<dynamic>?;
      _loading = false;
    });
  }

  int? _num(Object? v) => v is num ? v.toInt() : null;

  Widget _metric(String label, int? value, IconData icon, {String? link, String? tab}) {
    final nav = tab != null && widget.onNavigate != null;
    return Container(
      constraints: const BoxConstraints(minHeight: 124),
      padding: const EdgeInsets.fromLTRB(16, 14, 14, 14),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(label, style: const TextStyle(fontSize: 13, color: Color(0xFF4B5563)))),
          Container(width: 28, height: 28, decoration: BoxDecoration(color: DpColors.tealSoft, borderRadius: BorderRadius.circular(8)), child: Icon(icon, size: 15, color: DpColors.teal)),
        ]),
        const SizedBox(height: 14),
        Text(value == null ? '—' : '$value', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: DpColors.text)),
        const SizedBox(height: 6),
        if (value == null)
          const Text('Unavailable', style: TextStyle(fontSize: 12, color: DpColors.red))
        else if (nav && link != null)
          InkWell(
            key: ValueKey('report-link-$tab'),
            onTap: () => widget.onNavigate!(tab),
            child: Text('$link →', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: DpColors.teal)),
          )
        else
          const Text('Across the network', style: TextStyle(fontSize: 12, color: DpColors.muted)),
      ]),
    );
  }

  Widget _grid(List<Widget> cards) => LayoutBuilder(builder: (context, c) {
        final perRow = c.maxWidth >= 860 ? 4 : 2;
        final w = (c.maxWidth - 12 * (perRow - 1)) / perRow;
        return Wrap(spacing: 12, runSpacing: 12, children: [for (final card in cards) SizedBox(width: w, child: card)]);
      });

  Widget _deviceConfiguration() {
    final devices = _devices;
    final total = devices?.length;
    final configured = devices?.where((d) => d is Map && d['configStatus'] == 'Configured').length;
    final unconfigured = total == null || configured == null ? null : total - configured;
    String share(int? part) => total == null || total == 0 || part == null ? '—' : '${(part * 100 / total).round()}%';
    final String headline;
    if (total == null) {
      headline = 'Device data is unavailable right now.';
    } else if (total == 0) {
      headline = 'No devices are registered in this network yet.';
    } else if (configured == 0) {
      headline = 'None of the $total registered devices are configured yet.';
    } else {
      headline = '$configured of $total registered devices are configured.';
    }
    Widget legend(Color color, String label, int? value) => Row(mainAxisSize: MainAxisSize.min, children: [
          Container(width: 8, height: 8, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2))),
          const SizedBox(width: 6),
          Text('$label ${_share ? share(value) : (value?.toString() ?? '—')}', style: const TextStyle(fontSize: 12.5, color: Color(0xFFE2E8F0))),
        ]);
    Widget toggle(String label, bool selected) => GestureDetector(
          key: ValueKey('report-toggle-$label'),
          onTap: () => setState(() => _share = label == 'Share'),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: selected ? BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(7)) : null,
            child: Text(label, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: selected ? DpColors.text : const Color(0xFFCBD5E1))),
          ),
        );
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(color: DpColors.navy, borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        SizedBox(
          width: 108,
          height: 108,
          child: CustomPaint(
            painter: _DonutPainter(fraction: total == null || total == 0 ? null : (configured ?? 0) / total),
            child: Center(
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Text(total == null ? '—' : (_share ? share(configured) : '${configured ?? 0}/$total'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Colors.white)),
                const Text('configured', style: TextStyle(fontSize: 11.5, color: Color(0xFFCBD5E1))),
              ]),
            ),
          ),
        ),
        const SizedBox(width: 26),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Device configuration', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: Colors.white)),
            const SizedBox(height: 6),
            Text(headline, style: const TextStyle(fontSize: 13, color: Color(0xFFCBD5E1))),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(3),
              decoration: BoxDecoration(color: const Color(0xFF1E293B), borderRadius: BorderRadius.circular(9)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [toggle('Count', !_share), toggle('Share', _share)]),
            ),
            const SizedBox(height: 12),
            Wrap(spacing: 18, runSpacing: 6, children: [legend(const Color(0xFF2DD4BF), 'Configured', configured), legend(DpColors.amber, 'Unconfigured', unconfigured)]),
          ]),
        ),
      ]),
    );
  }

  ({int? enabled, int? total}) _health() {
    final sources = [_orgs, _builders, _societies, _towers, _devices];
    if (sources.any((s) => s == null)) return (enabled: null, total: null);
    var enabled = 0, total = 0;
    for (final list in sources) {
      for (final e in list!) {
        if (e is! Map) continue;
        total++;
        if (e['isEnabled'] != false) enabled++;
      }
    }
    return (enabled: enabled, total: total);
  }

  Widget _entityHealth() {
    final h = _health();
    final total = h.total;
    final enabled = h.enabled;
    final disabled = total == null || enabled == null ? null : total - enabled;
    return Container(
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14), border: Border.all(color: DpColors.border)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Entity health', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: DpColors.text)),
        const SizedBox(height: 14),
        if (total == null)
          const Text('Entity data is unavailable right now.', style: TextStyle(fontSize: 13, color: DpColors.red))
        else if (total == 0)
          const Text('No entities exist in this network yet.', style: TextStyle(fontSize: 13, color: DpColors.muted))
        else ...[
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('${(enabled! * 100 / total).round()}%', style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: DpColors.text)),
            const SizedBox(width: 8),
            Flexible(child: Padding(padding: const EdgeInsets.only(bottom: 6), child: Text('of $total entities enabled', style: const TextStyle(fontSize: 13, color: DpColors.muted)))),
          ]),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: SizedBox(height: 9, child: Stack(children: [Container(color: const Color(0xFFE5E7EB)), FractionallySizedBox(widthFactor: enabled / total, child: Container(color: DpColors.teal))])),
          ),
        ],
        const SizedBox(height: 12),
        Wrap(spacing: 16, children: [
          Row(mainAxisSize: MainAxisSize.min, children: [Container(width: 8, height: 8, decoration: BoxDecoration(color: DpColors.teal, borderRadius: BorderRadius.circular(2))), const SizedBox(width: 6), Text('Enabled ${enabled ?? '—'}', style: const TextStyle(fontSize: 12.5))]),
          Row(mainAxisSize: MainAxisSize.min, children: [Container(width: 8, height: 8, decoration: BoxDecoration(color: const Color(0xFFD1D5DB), borderRadius: BorderRadius.circular(2))), const SizedBox(width: 6), Text('Disabled ${disabled ?? '—'}', style: const TextStyle(fontSize: 12.5))]),
        ]),
        if (widget.onNavigate != null) ...[
          const SizedBox(height: 14),
          InkWell(
            key: const ValueKey('report-link-activity'),
            onTap: () => widget.onNavigate!('activity'),
            child: const Text('See recent activity →', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: DpColors.teal)),
          ),
        ],
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final h = _health();
    return DpPage(
      eyebrow: 'Activity & Reports',
      title: 'Workspace Reports',
      subtitle: widget.distributorScope
          ? 'A live snapshot of everything in your distributor network'
          : 'A live snapshot of everything in your workspace',
      actions: [DpRefreshButton(onPressed: _loading ? null : _load)],
      children: [
        if (_loading)
          const DpLoading()
        else ...[
          _grid([
            if (widget.distributorScope)
              _metric('Distributors', _num(_summary?['distributors']), Icons.hub_outlined),
            _metric('Organisations', _orgs?.length, Icons.corporate_fare_outlined),
            _metric('Societies', _societies?.length, Icons.apartment_outlined, link: 'Open societies', tab: 'societies'),
            _metric('Towers', _towers?.length, Icons.domain_outlined),
            _metric('Devices', _devices?.length, Icons.sensors, link: 'Open devices', tab: 'devices'),
            // Same scoped list as the Users & Role Assignments directory it links to.
            _metric('Users', _users?.length, Icons.people_outline, link: 'Open users', tab: 'users'),
            _metric('Enabled entities', h.enabled, Icons.check),
            _metric('Disabled entities', h.total == null || h.enabled == null ? null : h.total! - h.enabled!, Icons.highlight_off),
          ]),
          const SizedBox(height: 18),
          LayoutBuilder(builder: (context, c) {
            if (c.maxWidth < 860) return Column(children: [_deviceConfiguration(), const SizedBox(height: 12), _entityHealth()]);
            return IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Expanded(flex: 3, child: _deviceConfiguration()), const SizedBox(width: 12), Expanded(flex: 2, child: _entityHealth())]));
          }),
        ],
      ],
    );
  }
}

class _DonutPainter extends CustomPainter {
  final double? fraction; // null = no data
  _DonutPainter({required this.fraction});
  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 12.0;
    final rect = Offset.zero & size;
    final arc = rect.deflate(stroke / 2);
    final track = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..color = fraction == null ? const Color(0xFF334155) : const Color(0xFFF59E0B);
    canvas.drawArc(arc, 0, math.pi * 2, false, track);
    final f = fraction;
    if (f != null && f > 0) {
      final fill = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..strokeCap = StrokeCap.butt
        ..color = const Color(0xFF2DD4BF);
      canvas.drawArc(arc, -math.pi / 2, math.pi * 2 * f.clamp(0.0, 1.0), false, fill);
    }
  }

  @override
  bool shouldRepaint(covariant _DonutPainter old) => old.fraction != fraction;
}
