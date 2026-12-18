import 'package:flutter/material.dart';
import 'login_theme.dart';

class RoleSelector extends StatelessWidget {
  final LoginPortalRole selectedRole;
  final ValueChanged<LoginPortalRole> onRoleSelected;

  const RoleSelector({
    super.key,
    required this.selectedRole,
    required this.onRoleSelected,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(5),
      decoration: BoxDecoration(
        color: LoginPalette.surfaceMuted,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: LoginPalette.borderLight),
      ),
      child: Row(
        children: LoginRoleConfig.all.map((config) {
          final isActive = config.role == selectedRole;
          return Expanded(
            child: _RolePill(
              config: config,
              isActive: isActive,
              onTap: () => onRoleSelected(config.role),
            ),
          );
        }).toList(),
      ),
    );
  }
}

class _RolePill extends StatefulWidget {
  final LoginRoleConfig config;
  final bool isActive;
  final VoidCallback onTap;

  const _RolePill({
    required this.config,
    required this.isActive,
    required this.onTap,
  });

  @override
  State<_RolePill> createState() => _RolePillState();
}

class _RolePillState extends State<_RolePill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final active = widget.isActive;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutCubic,
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 11),
          decoration: BoxDecoration(
            color: active
                ? LoginPalette.tealPrimary
                : _hovered
                    ? Colors.white.withValues(alpha: 0.75)
                    : Colors.transparent,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(
              color: active
                  ? LoginPalette.tealPrimary
                  : Colors.transparent,
            ),
            boxShadow: active
                ? [
                    BoxShadow(
                      color: LoginPalette.tealPrimary.withValues(alpha: 0.28),
                      blurRadius: 10,
                      offset: const Offset(0, 3),
                    ),
                  ]
                : null,
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                widget.config.icon,
                size: 16,
                color: active ? Colors.white : LoginPalette.textMuted,
              ),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  widget.config.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: LoginTypography.body(
                    13,
                    weight: active ? FontWeight.w600 : FontWeight.w500,
                    color: active ? Colors.white : LoginPalette.textDark,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
