import 'package:flutter/material.dart';
import 'business_dashboard_kit.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/widgets/business_lifecycle_actions.dart' show BusinessMoreMenu;

class BuildingIllustration extends StatelessWidget {
  final int variant;
  final bool isBuilder;
  final double width;
  final double height;

  const BuildingIllustration({
    super.key,
    required this.variant,
    this.isBuilder = false,
    this.width = 88,
    this.height = 72,
  });

  @override
  Widget build(BuildContext context) {
    final bg = isBuilder ? const Color(0xFFFEF6E6) : const Color(0xFFEBF4FF);
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: isBuilder ? const Color(0xFFFDE68A) : const Color(0xFFBFDBFE),
        ),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(7),
        child: CustomPaint(
          painter: _BuildingPainter(
            variant: variant % 3,
            isBuilder: isBuilder,
          ),
        ),
      ),
    );
  }
}

class _BuildingPainter extends CustomPainter {
  final int variant;
  final bool isBuilder;

  _BuildingPainter({required this.variant, required this.isBuilder});

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;

    // Ground & subtle shadow
    final groundPaint = Paint()..color = const Color(0xFFCBD5E1);
    canvas.drawRect(Rect.fromLTWH(4, h - 8, w - 8, 2), groundPaint);

    final primary = isBuilder ? const Color(0xFF1D4ED8) : const Color(0xFF087F83);
    final secondary = isBuilder ? const Color(0xFF3B82F6) : const Color(0xFF0EA5E9);
    final outline = Paint()
      ..color = const Color(0xFF0B2535)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    final windowPaint = Paint()..color = const Color(0xFFE0F2FE);

    if (variant == 0) {
      // Twin-tower modern complex
      final r1 = Rect.fromLTWH(w * 0.18, h * 0.22, w * 0.32, h * 0.67);
      final r2 = Rect.fromLTWH(w * 0.52, h * 0.34, w * 0.30, h * 0.55);
      canvas.drawRect(r1, Paint()..color = primary);
      canvas.drawRect(r1, outline);
      canvas.drawRect(r2, Paint()..color = secondary);
      canvas.drawRect(r2, outline);
      _drawWindows(canvas, r1, 2, 4, windowPaint);
      _drawWindows(canvas, r2, 2, 3, windowPaint);
    } else if (variant == 1) {
      // Stepped corporate tower
      final base = Rect.fromLTWH(w * 0.20, h * 0.38, w * 0.60, h * 0.51);
      final top = Rect.fromLTWH(w * 0.32, h * 0.16, w * 0.36, h * 0.22);
      canvas.drawRect(base, Paint()..color = primary);
      canvas.drawRect(base, outline);
      canvas.drawRect(top, Paint()..color = secondary);
      canvas.drawRect(top, outline);
      _drawWindows(canvas, base, 4, 3, windowPaint);
      _drawWindows(canvas, top, 2, 1, windowPaint);
    } else {
      // Wide modern residential/commercial block
      final main = Rect.fromLTWH(w * 0.16, h * 0.28, w * 0.68, h * 0.61);
      canvas.drawRect(main, Paint()..color = secondary);
      canvas.drawRect(main, outline);
      canvas.drawRect(
        Rect.fromLTWH(w * 0.42, h * 0.68, w * 0.16, h * 0.21),
        Paint()..color = const Color(0xFF0B2535),
      );
      _drawWindows(canvas, Rect.fromLTWH(w * 0.18, h * 0.32, w * 0.64, h * 0.34), 4, 2, windowPaint);
    }

    // Small landscaping trees
    final treePaint = Paint()..color = const Color(0xFF10B981);
    canvas.drawCircle(Offset(w * 0.10, h - 13), 4.5, treePaint);
    canvas.drawCircle(Offset(w * 0.90, h - 13), 4.5, treePaint);
  }

  void _drawWindows(Canvas canvas, Rect rect, int cols, int rows, Paint paint) {
    final cw = rect.width / (cols * 2 + 1);
    final ch = rect.height / (rows * 2 + 1);
    for (int r = 0; r < rows; r++) {
      for (int c = 0; c < cols; c++) {
        canvas.drawRect(
          Rect.fromLTWH(
            rect.left + cw * (1 + c * 2),
            rect.top + ch * (1 + r * 2),
            cw,
            ch,
          ),
          paint,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _BuildingPainter oldDelegate) =>
      oldDelegate.variant != variant || oldDelegate.isBuilder != isBuilder;
}

class BusinessPortfolioCard extends StatelessWidget {
  final String name;
  final String entityType;
  final String? parentName;
  final bool isEnabled;
  final bool isBuilder;
  final bool isChildEntity;
  final int variant;
  final int childCount;
  final int societiesCount;
  final int equipmentCount;
  final List<Map<String, dynamic>> childrenList;
  final String? adminStatus;
  final String? adminName;
  final String? adminEmail;
  final String? inviteeEmail;
  final String? sentAt;
  final VoidCallback? onResend;
  final VoidCallback onOpenWorkspace;
  final VoidCallback? onEdit;
  final VoidCallback? onInvite;
  final ValueChanged<Map<String, dynamic>>? onOpenChild;
  /// Administrator badge, invitee line and invite/resend controls. Only the
  /// Distributor invites administrators, and Sub-organisations / Sub-builders
  /// have no login, so callers turn this off for those cards and workspaces.
  final bool showAdministrator;
  /// Disable / Enable and Remove in the ⋮ menu (null hides the menu).
  final VoidCallback? onToggleEnabled;
  final VoidCallback? onRemove;

  const BusinessPortfolioCard({
    super.key,
    required this.name,
    required this.entityType,
    required this.isEnabled,
    required this.onOpenWorkspace,
    this.parentName,
    this.adminStatus,
    this.adminName,
    this.adminEmail,
    this.inviteeEmail,
    this.sentAt,
    this.onResend,
    this.isBuilder = false,
    this.isChildEntity = false,
    this.variant = 0,
    this.childCount = 0,
    this.societiesCount = 0,
    this.equipmentCount = 0,
    this.childrenList = const [],
    this.onEdit,
    this.onInvite,
    this.onOpenChild,
    this.showAdministrator = true,
    this.onToggleEnabled,
    this.onRemove,
  });

  (String, Color, Color) _statusPill() {
    switch (adminStatus) {
      case 'active':
        return ('Active', BmsColors.successBg, BmsColors.successText);
      case 'invited':
        final dt = sentAt != null ? DateTime.tryParse(sentAt!) : null;
        final days = dt != null ? DateTime.now().difference(dt).inDays : 0;
        final label = days <= 0 ? 'Invited · today' : 'Invited · $days days ago';
        return (label, BmsColors.warningBg, BmsColors.warningText);
      case 'expired':
        return ('Invitation expired', BmsColors.warningBg, BmsColors.warningText);
      case 'not_sent':
        return ('Invitation not sent', BmsColors.errorBg, BmsColors.errorText);
      case 'replacement_pending':
        return ('Replacement pending', const Color(0xFFDBEAFE), BmsColors.primaryBlue);
      case 'disabled':
        return ('Disabled', BmsColors.tableHeaderBg, BmsColors.secondaryText);
      case 'none':
      default:
        return ('No administrator', BmsColors.tableHeaderBg, BmsColors.secondaryText);
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = isChildEntity
        ? BmsColors.purpleAccent
        : (isBuilder ? const Color(0xFFD97706) : BmsColors.primaryBlue);

    return Container(
      decoration: BoxDecoration(
        color: BmsColors.cardBg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: BmsColors.border),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A000000),
            blurRadius: 4,
            offset: Offset(0, 1),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            height: 3.5,
            decoration: BoxDecoration(
              color: accent,
              borderRadius: const BorderRadius.vertical(top: Radius.circular(7)),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    BuildingIllustration(
                      variant: variant,
                      isBuilder: isBuilder,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: BmsColors.primaryText,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                    horizontal: 7, vertical: 2),
                                decoration: BoxDecoration(
                                  color: accent.withValues(alpha: 0.12),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  entityType,
                                  style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: FontWeight.w600,
                                    color: accent,
                                  ),
                                ),
                              ),
                              if (showAdministrator)
                                BmsStatusBadge(
                                  label: _statusPill().$1,
                                  bg: _statusPill().$2,
                                  fg: _statusPill().$3,
                                ),
                              if (!isEnabled && !(showAdministrator && _statusPill().$1 == 'Disabled'))
                                const BmsStatusBadge(
                                  key: ValueKey('business-disabled-badge'),
                                  label: 'Disabled',
                                  bg: BmsColors.errorBg,
                                  fg: BmsColors.errorText,
                                ),
                            ],
                          ),
                          if (!showAdministrator) ...[
                          ] else if (adminStatus == 'active' &&
                              (adminName != null || adminEmail != null)) ...[
                            const SizedBox(height: 4),
                            Text(
                              [adminName, adminEmail]
                                  .where((v) => v != null && v.isNotEmpty)
                                  .join(' · '),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 11,
                                color: BmsColors.secondaryText,
                              ),
                            ),
                          ] else if ((adminStatus == 'invited' ||
                                  adminStatus == 'expired' ||
                                  adminStatus == 'not_sent') &&
                              inviteeEmail != null &&
                              inviteeEmail!.isNotEmpty) ...[
                            const SizedBox(height: 4),
                            Text(
                              inviteeEmail!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 11,
                                color: BmsColors.secondaryText,
                              ),
                            ),
                          ],
                          if (parentName != null && parentName!.isNotEmpty) ...[
                            const SizedBox(height: 4),
                            Text(
                              'Parent: $parentName',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 11,
                                color: BmsColors.secondaryText,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    // Sub-level businesses cannot have children of their own.
                    if (!isChildEntity)
                      _CardMetric(
                        label: isBuilder ? 'Sub-builders' : 'Sub-orgs',
                        value: '$childCount',
                      ),
                    _CardMetric(label: 'Societies', value: '$societiesCount'),
                    _CardMetric(label: 'Equipment', value: '$equipmentCount'),
                  ],
                ),
                if (!isChildEntity) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Text(
                        'Capacity: $childCount / 5',
                        style: const TextStyle(
                            fontSize: 11, color: BmsColors.secondaryText),
                      ),
                      const SizedBox(width: 8),
                      Expanded(child: BmsCapacityBar(used: childCount, max: 5)),
                    ],
                  ),
                ],
                if (!isChildEntity && childrenList.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: BmsColors.purpleBg.withValues(alpha: 0.55),
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(color: const Color(0xFFD8CCF0)),
                    ),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: childrenList.take(3).map((c) {
                        return InkWell(
                          onTap: onOpenChild != null ? () => onOpenChild!(c) : null,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 7, vertical: 3),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(4),
                              border: Border.all(color: const Color(0xFFD8CCF0)),
                            ),
                            child: Text(
                              c['name']?.toString() ?? '',
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w500,
                                color: BmsColors.purpleAccent,
                              ),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                ],
                const SizedBox(height: 10),
                Row(
                  children: [
                    if (showAdministrator && (adminStatus == 'not_sent' || adminStatus == 'expired')) ...[
                      Expanded(
                        child: SizedBox(
                          height: 32,
                          child: OutlinedButton(
                            onPressed: onResend,
                            child: const Text('Resend', style: TextStyle(fontSize: 12)),
                          ),
                        ),
                      ),
                    ] else if (showAdministrator && adminStatus == 'none' && onInvite != null) ...[
                      Expanded(
                        child: SizedBox(
                          height: 32,
                          child: OutlinedButton(
                            onPressed: onInvite,
                            child: const Text('Invite administrator',
                                style: TextStyle(fontSize: 12)),
                          ),
                        ),
                      ),
                    ] else ...[
                      Expanded(
                        child: SizedBox(
                          height: 32,
                          child: FilledButton(
                            onPressed: onOpenWorkspace,
                            style: FilledButton.styleFrom(
                              backgroundColor: BmsColors.primaryBlue,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(5),
                              ),
                            ),
                            child: const Text('Open Workspace',
                                style: TextStyle(fontSize: 12)),
                          ),
                        ),
                      ),
                    ],
                    if (onEdit != null) ...[
                      const SizedBox(width: 6),
                      IconButton(
                        icon: const Icon(Icons.edit_outlined, size: 18),
                        tooltip: 'Edit',
                        onPressed: onEdit,
                      ),
                    ],
                    if (onToggleEnabled != null && onRemove != null)
                      BusinessMoreMenu(isEnabled: isEnabled, onToggleEnabled: onToggleEnabled!, onRemove: onRemove!),
                    if (showAdministrator && onInvite != null) ...[
                      IconButton(
                        icon: const Icon(Icons.person_add_outlined, size: 18),
                        tooltip: 'Invite Administrator',
                        onPressed: onInvite,
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CardMetric extends StatelessWidget {
  final String label;
  final String value;
  const _CardMetric({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(value,
              style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: BmsColors.primaryText)),
          Text(label,
              style: const TextStyle(
                  fontSize: 10.5, color: BmsColors.secondaryText)),
        ],
      ),
    );
  }
}
