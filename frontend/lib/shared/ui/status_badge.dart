import 'package:flutter/material.dart';

class StatusBadge extends StatelessWidget {
  final String label;
  final Color color;

  const StatusBadge({super.key, required this.label, required this.color});

  factory StatusBadge.enabled(bool isEnabled) {
    return StatusBadge(
      label: isEnabled ? 'Enabled' : 'Disabled',
      color: isEnabled ? const Color(0xFF0D9488) : Colors.grey,
    );
  }

  factory StatusBadge.connection(String status) {
    final isConnected = status.toLowerCase() == 'connected';
    return StatusBadge(
      label: status,
      color: isConnected ? Colors.green : Colors.orange.shade700,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
