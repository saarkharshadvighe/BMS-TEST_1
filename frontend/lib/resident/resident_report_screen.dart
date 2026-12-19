import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../core/api_client.dart';
import '../providers/auth_provider.dart';
import 'resident_theme.dart';
import 'water/water_snapshot.dart';

const reportCategories = <(String, IconData)>[
  ('No water', Icons.format_color_reset_outlined),
  ('Low pressure', Icons.speed_outlined),
  ('Leakage', Icons.water_damage_outlined),
  ('Dirty water', Icons.opacity_outlined),
  ('Pump noise', Icons.graphic_eq),
  ('Something else', Icons.more_horiz),
];

const reportLocations = ['My flat', 'Common area'];

/// The sensor hint for [category], built only from fields present in [s].
/// Null (card hidden) when there is nothing relevant to say. [towerName] is
/// the resident's own tower from the membership.
String? sensorHint(String category, WaterSnapshot? s, {String? towerName}) {
  if (s == null || s.isLive == false) return null;
  final tower = residentTowerLabel(towerName, s) ?? 'Your tower';
  const suffix = 'We add this reading to your report.';
  switch (category) {
    case 'No water':
      if (s.towerTankPercent == null) return null;
      final pct = formatPercent(s.towerTankPercent!);
      return s.towerTankPercent! >= 25
          ? '$tower tank is $pct% full right now, so water is reaching the tower. The problem may be in your flat line or valve. $suffix'
          : '$tower tank is only $pct% full right now, so other flats may be affected too. $suffix';
    case 'Low pressure':
      if (s.pressureBar == null) return null;
      final bar = s.pressureBar!.toStringAsFixed(1);
      return switch (s.pressureStatus) {
        'low' => '$tower pressure reads $bar bar right now. That is low for the whole tower, so others may notice it too. $suffix',
        'high' => '$tower pressure reads $bar bar right now. That is high for the tower. $suffix',
        _ when s.pressureStatus != 'normal' => '$tower pressure reads $bar bar right now. $suffix',
        _ => '$tower pressure reads $bar bar right now. That is normal for the tower, so the issue may be on your floor line. $suffix',
      };
    case 'Leakage':
      final used = s.flatUsageTodayLitres;
      final vs = s.flatUsageVsUsualPercent;
      if (used == null) return null;
      final compare = vs == null || vs == 0 ? '' : ', ${vs.abs()}% ${vs < 0 ? 'less' : 'more'} than usual';
      final note = (vs ?? 0) > 0 ? ' Higher use than usual can point to a leak.' : '';
      return 'Your flat used ${formatLitres(used)} L today$compare.$note $suffix';
    case 'Dirty water':
      if (s.towerTankPercent == null && s.sumpPercent == null) return null;
      final parts = [
        if (s.towerTankPercent != null) '$tower tank is at ${formatPercent(s.towerTankPercent!)}%',
        if (s.sumpPercent != null) 'the sump is at ${formatPercent(s.sumpPercent!)}%',
      ].join(' and ');
      return 'Water quality is not measured by sensors. Right now $parts. $suffix';
    case 'Pump noise':
      final pumps = s.pumps;
      if (pumps == null || pumps.isEmpty || pumps.every((p) => p.status == null)) return null;
      final running = pumps.where((p) => p.status == PumpStatus.running).toList();
      if (running.isEmpty) return 'No society pump is running right now. Tell us when you hear the noise. $suffix';
      final p = running.first;
      final mins = p.runningMinutes == null ? '' : ' for ${p.runningMinutes} min';
      return '${p.name ?? 'A pump'} has been running$mins. Noise while it runs helps your society find it. $suffix';
    default:
      if (s.towerTankPercent == null && s.pressureBar == null) return null;
      final parts = [
        if (s.towerTankPercent != null) 'tank ${formatPercent(s.towerTankPercent!)}%',
        if (s.pressureBar != null) 'pressure ${s.pressureBar!.toStringAsFixed(1)} bar',
      ].join(', ');
      return '$tower right now: $parts. $suffix';
  }
}

/// Report an issue (light). Sends to the existing complaint API with
/// category, location and the current water readings (`sensorSnapshot`).
/// Pops `true` after a successful send.
class ResidentReportScreen extends StatefulWidget {
  const ResidentReportScreen({
    super.key,
    required this.societyName,
    required this.accent,
    required this.snapshot,
    required this.isDemo,
    this.imagePicker,
    this.latestReading,
    this.towerName,
  });

  /// The resident's own tower (membership), used in the sensor hint.
  final String? towerName;

  final String societyName;
  final Color accent;
  final WaterSnapshot? snapshot;
  final bool isDemo;
  final ImagePicker? imagePicker;
  final WaterSnapshot? Function()? latestReading;

  @override
  State<ResidentReportScreen> createState() => _ResidentReportScreenState();
}

class _ResidentReportScreenState extends State<ResidentReportScreen> {
  String? _category;
  String _location = reportLocations.first;
  final _details = TextEditingController();
  XFile? _photo;
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    _details.dispose();
    super.dispose();
  }

  Future<void> _pickPhoto() async {
    try {
      final picked = await (widget.imagePicker ?? ImagePicker()).pickImage(source: ImageSource.gallery, maxWidth: 1600, imageQuality: 80);
      if (picked != null && mounted) setState(() => _photo = picked);
    } catch (_) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Could not open your photos.')));
    }
  }

  Future<void> _send() async {
    if (_category == null) {
      setState(() => _error = 'Choose what is wrong.');
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
    });
    final details = _details.text.trim();
    final snapshot = widget.latestReading == null ? widget.snapshot : widget.latestReading!();
    try {
      await context.read<AuthProvider>().api.post('/complaints', {
        'category': _category,
        // The complaint API requires a description; "Tell us more" is optional.
        'description': details.isEmpty ? '$_category ($_location)' : details,
        'priority': 'Normal',
        'location': _location,
        if (snapshot != null && snapshot.toJson().isNotEmpty)
          'sensorSnapshot': {
            ...snapshot.toJson(),
            if (widget.isDemo) 'source': 'demo' else if (snapshot.isLive == true) 'source': 'live',
          },
      });
      if (mounted) Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not send your report. Try again.');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = widget.accent;
    final hint = _category == null ? null : sensorHint(_category!, widget.snapshot, towerName: widget.towerName);
    return Scaffold(
      backgroundColor: RColors.pageBg,
      appBar: AppBar(
        backgroundColor: RColors.pageBg,
        surfaceTintColor: Colors.transparent,
        foregroundColor: RColors.ink,
        elevation: 0,
        leading: IconButton(tooltip: 'Back', icon: const Icon(Icons.arrow_back), onPressed: () => Navigator.of(context).pop(false)),
        title: Text('Report an issue', style: RType.style(18, FontWeight.w700, RColors.ink)),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(RSpace.side, 8, RSpace.side, 32),
          children: [
            Text("What's wrong?", style: RType.style(18, FontWeight.w700, RColors.ink)),
            const SizedBox(height: 12),
            LayoutBuilder(builder: (_, c) {
              final w = (c.maxWidth - 2 * 10) / 3;
              return Wrap(spacing: 10, runSpacing: 10, children: [
                for (final (label, icon) in reportCategories)
                  SizedBox(
                    width: w,
                    height: 72,
                    child: _CategoryTile(
                      label: label,
                      icon: icon,
                      selected: _category == label,
                      accent: accent,
                      onTap: () => setState(() {
                        _category = label;
                        _error = null;
                      }),
                    ),
                  ),
              ]);
            }),
            const SizedBox(height: 20),
            Text('Where?', style: RType.style(18, FontWeight.w700, RColors.ink)),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: SegmentedButton<String>(
                key: const Key('report-location'),
                showSelectedIcon: false,
                style: ButtonStyle(
                  minimumSize: const WidgetStatePropertyAll(Size(0, 48)),
                  backgroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? accent : Colors.white),
                  foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : RColors.ink),
                ),
                segments: [for (final l in reportLocations) ButtonSegment(value: l, label: Text(l))],
                selected: {_location},
                onSelectionChanged: (v) => setState(() => _location = v.first),
              ),
            ),
            const SizedBox(height: 20),
            Text('Tell us more (optional)', style: RType.style(18, FontWeight.w700, RColors.ink)),
            const SizedBox(height: 12),
            TextField(
              key: const Key('report-details'),
              controller: _details,
              minLines: 3,
              maxLines: 6,
              maxLength: 500,
              decoration: InputDecoration(
                hintText: 'For example: since this morning, only in the kitchen',
                filled: true,
                fillColor: Colors.white,
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              ),
            ),
            const SizedBox(height: 8),
            _PhotoButton(photo: _photo, accent: accent, onPick: _pickPhoto, onRemove: () => setState(() => _photo = null)),
            if (hint != null) ...[
              const SizedBox(height: RSpace.gap),
              Container(
                key: const Key('report-sensor-hint'),
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(color: RColors.iotDark, borderRadius: BorderRadius.circular(RSpace.cardRadius)),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Icon(Icons.sensors, color: RColors.flow, size: 22),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(hint, style: RType.style(14, FontWeight.w500, Colors.white, height: 1.4)),
                      if (widget.isDemo) ...[
                        const SizedBox(height: 6),
                        Text('Demo readings', style: RType.style(12, FontWeight.w500, RColors.darkMuted)),
                      ],
                    ]),
                  ),
                ]),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: 12),
              Text(_error!, key: const Key('report-error'), style: RType.style(14, FontWeight.w600, RColors.alert)),
            ],
            const SizedBox(height: 20),
            SizedBox(
              height: 56,
              child: FilledButton(
                key: const Key('report-send'),
                style: FilledButton.styleFrom(backgroundColor: accent, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18))),
                onPressed: _sending ? null : _send,
                child: Text(_sending ? 'Sending…' : 'Send to ${widget.societyName}',
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: RType.style(16, FontWeight.w700, Colors.white)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CategoryTile extends StatelessWidget {
  const _CategoryTile({required this.label, required this.icon, required this.selected, required this.accent, required this.onTap});

  final String label;
  final IconData icon;
  final bool selected;
  final Color accent;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        selected: selected,
        label: label,
        onTap: onTap,
        excludeSemantics: true,
        child: Material(
          color: selected ? accent : Colors.white,
          borderRadius: BorderRadius.circular(16),
          child: InkWell(
            key: Key('report-category-$label'),
            borderRadius: BorderRadius.circular(16),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
              child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(icon, size: 22, color: selected ? Colors.white : accent),
                const SizedBox(height: 4),
                Text(label,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: RType.style(12, FontWeight.w600, selected ? Colors.white : RColors.ink)),
              ]),
            ),
          ),
        ),
      );
}

class _PhotoButton extends StatelessWidget {
  const _PhotoButton({required this.photo, required this.accent, required this.onPick, required this.onRemove});

  final XFile? photo;
  final Color accent;
  final VoidCallback onPick;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    if (photo != null) {
      return Container(
        padding: const EdgeInsets.fromLTRB(14, 4, 4, 4),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
        child: Row(children: [
          Icon(Icons.image_outlined, color: accent),
          const SizedBox(width: 10),
          Expanded(
            child: Text('Photo selected locally. It will not be sent.',
                style: RType.style(13, FontWeight.w500, RColors.ink)),
          ),
          IconButton(tooltip: 'Remove photo', icon: const Icon(Icons.close), onPressed: onRemove),
        ]),
      );
    }
    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: const Key('report-add-photo'),
        borderRadius: BorderRadius.circular(14),
        onTap: onPick,
        child: CustomPaint(
          painter: _DashedBorder(color: RColors.muted),
          child: Container(
            height: 52,
            alignment: Alignment.center,
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.add_a_photo_outlined, color: accent, size: 20),
              const SizedBox(width: 8),
              Text('Add a photo', style: RType.style(14, FontWeight.w600, RColors.ink)),
            ]),
          ),
        ),
      ),
    );
  }
}

class _DashedBorder extends CustomPainter {
  _DashedBorder({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    final path = Path()..addRRect(RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(14)));
    for (final metric in path.computeMetrics()) {
      var d = 0.0;
      while (d < metric.length) {
        canvas.drawPath(metric.extractPath(d, d + 6), paint);
        d += 10;
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBorder old) => old.color != color;
}
